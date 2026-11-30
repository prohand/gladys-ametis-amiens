// -----------------------------------------------------------------------------
// Next departures of a stop: the timetable corrected by the real-time feed.
//
// Every scheduled departure of the stop is looked up in the GTFS-RT trip
// updates: an updated time replaces the scheduled one (a delay, or an early
// bus), a cancelled trip or a skipped stop marks the departure cancelled.
// Real-time departures the timetable does not know (an added trip, or a
// timetable that could not be downloaded) are added as they are.
// -----------------------------------------------------------------------------

import { STOP_SCHEDULE, TRIP_SCHEDULE } from './gtfsRealtime.js';
import { scheduledDepartures } from './gtfsStatic.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// A bus scheduled two hours ago can still be on its way, very late.
const LOOKBACK_MS = 2 * HOUR_MS;
// A real-time time further than this from the scheduled one belongs to
// another day's run of the same trip id.
const MATCH_WINDOW_MS = 3 * HOUR_MS;
// A bus at the stop right now still counts as a departure ("0 min").
const GRACE_MS = 30 * 1000;

/**
 * Index the trip updates of a decoded GTFS-RT feed by trip id.
 * @param {ReturnType<import('./gtfsRealtime.js').decodeFeedMessage>} feed
 * @returns {Map<string, object>}
 */
export function indexTripUpdates(feed) {
  const index = new Map();
  for (const entity of feed?.entities ?? []) {
    const tripUpdate = entity.tripUpdate;
    if (entity.isDeleted || !tripUpdate?.trip?.tripId) continue;
    index.set(tripUpdate.trip.tripId, tripUpdate);
  }
  return index;
}

function stopUpdateOf(tripUpdate, stopId, sequence) {
  return tripUpdate.stopTimeUpdates.find(
    (update) =>
      update.stopId === stopId || (update.stopId === undefined && update.stopSequence === sequence),
  );
}

// A trip's last update is its terminus when the feed lists the whole trip.
function isTerminus(tripUpdate, update) {
  const updates = tripUpdate.stopTimeUpdates;
  return updates.length > 1 && updates[updates.length - 1] === update;
}

function describeTrip(timetable, tripId, tripUpdate) {
  const trip = timetable?.trips.get(tripId);
  const routeId = trip?.routeId ?? tripUpdate?.trip.routeId ?? '';
  const route = timetable?.routes.get(routeId);
  return {
    tripId,
    routeId,
    line: route?.shortName ?? routeId,
    color: route?.color ?? '',
    destination: trip?.headsign ?? '',
    directionId: trip?.directionId ?? tripUpdate?.trip.directionId,
  };
}

/**
 * Next departures of one stop.
 * @param {object} options
 * @param {string} options.stopId GTFS stop id
 * @param {ReturnType<import('./gtfsStatic.js').parseGtfs>} [options.timetable]
 * @param {Map<string, object>} [options.tripUpdates] from indexTripUpdates
 * @param {number} options.now epoch ms
 * @param {number} [options.horizonMs] how far ahead to look
 * @param {string[]} [options.lines] line short names (or route ids) to keep, all when empty
 * @param {number} [options.limit]
 * @returns {Departure[]}
 *
 * @typedef {{ tripId: string, routeId: string, line: string, color: string,
 *   destination: string, directionId?: number, scheduledAt: number,
 *   expectedAt: number, delay: number, realtime: boolean, canceled: boolean }} Departure
 */
export function buildDepartures({
  stopId,
  timetable,
  tripUpdates = new Map(),
  now,
  horizonMs = 24 * HOUR_MS,
  lines = [],
  limit = 10,
}) {
  const departures = [];
  const matched = new Set();

  const scheduled = timetable
    ? scheduledDepartures(timetable, stopId, now - LOOKBACK_MS, now + horizonMs)
    : [];
  for (const { tripId, scheduledAt, sequence } of scheduled) {
    const departure = {
      ...describeTrip(timetable, tripId),
      scheduledAt,
      expectedAt: scheduledAt,
      delay: 0,
      realtime: false,
      canceled: false,
    };
    const tripUpdate = tripUpdates.get(tripId);
    // Trip ids repeat from one day to the next: only the run closest to now
    // can be the one the real-time feed describes.
    if (tripUpdate && Math.abs(scheduledAt - now) < 12 * HOUR_MS) {
      const update = stopUpdateOf(tripUpdate, stopId, sequence);
      const event = update?.departure ?? update?.arrival;
      if (tripUpdate.trip.scheduleRelationship === TRIP_SCHEDULE.CANCELED) {
        departure.canceled = true;
        matched.add(tripId);
      } else if (update?.scheduleRelationship === STOP_SCHEDULE.SKIPPED) {
        departure.canceled = true;
        matched.add(tripId);
      } else if (event?.time && Math.abs(event.time * 1000 - scheduledAt) < MATCH_WINDOW_MS) {
        departure.expectedAt = event.time * 1000;
        departure.delay = Math.round((departure.expectedAt - scheduledAt) / 1000);
        departure.realtime = true;
        matched.add(tripId);
      } else if (
        event?.delay !== undefined &&
        update?.scheduleRelationship !== STOP_SCHEDULE.NO_DATA
      ) {
        departure.delay = event.delay;
        departure.expectedAt = scheduledAt + event.delay * 1000;
        departure.realtime = true;
        matched.add(tripId);
      } else if (!update && tripUpdate.delay !== undefined) {
        departure.delay = tripUpdate.delay;
        departure.expectedAt = scheduledAt + tripUpdate.delay * 1000;
        departure.realtime = true;
        matched.add(tripId);
      }
    }
    departures.push(departure);
  }

  // Real-time departures at this stop the timetable did not provide.
  for (const [tripId, tripUpdate] of tripUpdates) {
    if (matched.has(tripId) || tripUpdate.trip.scheduleRelationship === TRIP_SCHEDULE.CANCELED) {
      continue;
    }
    const update = stopUpdateOf(tripUpdate, stopId);
    const event = update?.departure ?? update?.arrival;
    if (!event?.time || update.scheduleRelationship === STOP_SCHEDULE.SKIPPED) continue;
    if (isTerminus(tripUpdate, update)) continue;
    const expectedAt = event.time * 1000;
    // Already listed from the timetable, outside the matching window.
    if (
      departures.some(
        (d) => d.tripId === tripId && Math.abs(d.scheduledAt - expectedAt) < 12 * HOUR_MS,
      )
    ) {
      continue;
    }
    const delay = event.delay ?? 0;
    departures.push({
      ...describeTrip(timetable, tripId, tripUpdate),
      scheduledAt: expectedAt - delay * 1000,
      expectedAt,
      delay,
      realtime: true,
      canceled: false,
    });
  }

  const wantedLines = new Set(lines.map((line) => line.toLowerCase()));
  return departures
    .filter((d) => d.expectedAt >= now - GRACE_MS && d.expectedAt <= now + horizonMs)
    .filter(
      (d) =>
        wantedLines.size === 0 ||
        wantedLines.has(d.line.toLowerCase()) ||
        wantedLines.has(d.routeId.toLowerCase()),
    )
    .sort((a, b) => a.expectedAt - b.expectedAt || a.line.localeCompare(b.line))
    .slice(0, limit);
}

/** Whole minutes until a departure (0 when the bus is at the stop). */
export function minutesUntil(departure, now) {
  return Math.max(0, Math.floor((departure.expectedAt - now) / MINUTE_MS));
}

/** Delay of a departure in whole minutes (negative when early). */
export function delayMinutes(departure) {
  return Math.round(departure.delay / 60);
}

/** The departures a passenger can still take: not cancelled. */
export function runningDepartures(departures) {
  return departures.filter((d) => !d.canceled);
}

/** Stable key of one run of a trip at one stop, for the scene events. */
export function departureKey(stopId, departure) {
  return `${stopId}|${departure.tripId}|${departure.scheduledAt}`;
}
