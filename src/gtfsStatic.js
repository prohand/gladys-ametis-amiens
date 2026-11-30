// -----------------------------------------------------------------------------
// GTFS (static timetable) reader.
//
// Reads the archive the Ametis network publishes on transport.data.gouv.fr:
// stops, lines (routes), trips, service calendars, and the stop times of the
// stops the user follows only — `stop_times.txt` holds 300,000 rows for the
// whole network, a home automation box needs a few thousand of them.
//
// GTFS times are counted from "noon minus 12 h" of the service day, in the
// network time zone, and run past 24:00 for the trips that end after
// midnight: `serviceDayStart` and `scheduledDepartures` handle both.
// -----------------------------------------------------------------------------

import { listZipEntries, readZipText } from './zip.js';

export const DEFAULT_TIMEZONE = 'Europe/Paris';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Split one CSV line (RFC 4180: quoted fields, doubled quotes).
 */
function splitCsvLine(line) {
  if (!line.includes('"')) return line.split(',');
  const values = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

/**
 * Call `onRow(get)` for every data row of a CSV text; `get(column)` reads a
 * column by its header name ('' when absent). Walks the text line by line
 * instead of splitting it whole: `stop_times.txt` is 13 MB.
 */
export function forEachCsvRow(text, onRow) {
  if (!text) return;
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0; // UTF-8 BOM
  let header;
  let values = [];
  const get = (column) => {
    const index = header.get(column);
    return index === undefined ? '' : (values[index] ?? '').trim();
  };
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    const line = text.slice(start, end).replace(/\r$/, '');
    start = end + 1;
    if (line === '') continue;
    if (!header) {
      header = new Map(splitCsvLine(line).map((name, index) => [name.trim(), index]));
      continue;
    }
    values = splitCsvLine(line);
    onRow(get);
  }
}

/** Parse a GTFS time (`HH:MM:SS`, hours may exceed 24) into seconds. */
export function parseGtfsTime(value) {
  const match = /^(\d+):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

const formatters = new Map();
function partsFormatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        weekday: 'long',
      }),
    );
  }
  return formatters.get(timeZone);
}

/**
 * Calendar fields of an instant in a time zone.
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number, weekday: string }}
 */
export function zonedParts(epochMs, timeZone = DEFAULT_TIMEZONE) {
  const parts = {};
  for (const { type, value } of partsFormatter(timeZone).formatToParts(new Date(epochMs))) {
    parts[type] = value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday.toLowerCase(),
  };
}

/** Epoch of a wall-clock time in a time zone (the container runs in UTC). */
export function zonedTimeToEpoch(year, month, day, hour, minute, second, timeZone) {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetAt = (epochMs) => {
    const p = zonedParts(epochMs, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - epochMs;
  };
  // Two passes: the offset at the guess may differ from the offset at the
  // answer when a DST change lies between them.
  const guess = asUtc - offsetAt(asUtc);
  return asUtc - offsetAt(guess);
}

/** `YYYYMMDD` of an instant in a time zone. */
export function serviceDateOf(epochMs, timeZone = DEFAULT_TIMEZONE) {
  const p = zonedParts(epochMs, timeZone);
  return `${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}`;
}

/** Origin of the GTFS times of a service day: noon minus 12 h, local time. */
export function serviceDayStart(serviceDate, timeZone = DEFAULT_TIMEZONE) {
  const year = Number(serviceDate.slice(0, 4));
  const month = Number(serviceDate.slice(4, 6));
  const day = Number(serviceDate.slice(6, 8));
  return zonedTimeToEpoch(year, month, day, 12, 0, 0, timeZone) - 12 * HOUR_MS;
}

/**
 * Whether a service (calendar + calendar_dates exceptions) runs on a date.
 */
export function isServiceActive(timetable, serviceId, serviceDate) {
  const exception = timetable.calendarDates.get(serviceId)?.get(serviceDate);
  if (exception === 1) return true;
  if (exception === 2) return false;
  const calendar = timetable.calendar.get(serviceId);
  if (!calendar || serviceDate < calendar.start || serviceDate > calendar.end) return false;
  const year = Number(serviceDate.slice(0, 4));
  const month = Number(serviceDate.slice(4, 6));
  const day = Number(serviceDate.slice(6, 8));
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return calendar.days.has(weekday);
}

/**
 * Read a GTFS archive.
 * @param {Buffer} zip the GTFS archive
 * @param {{ stopIds?: Iterable<string> }} [options] the stops whose stop times
 *   are kept (none by default: stops, lines and trips only)
 */
export function parseGtfs(zip, { stopIds = [] } = {}) {
  const entries = listZipEntries(zip);
  const read = (name) => readZipText(zip, name, entries);
  const wanted = new Set(stopIds);

  let timezone = DEFAULT_TIMEZONE;
  forEachCsvRow(read('agency.txt'), (get) => {
    timezone = get('agency_timezone') || timezone;
  });

  const stops = new Map();
  forEachCsvRow(read('stops.txt'), (get) => {
    const id = get('stop_id');
    // location_type 1 is a station grouping platforms: nobody boards there.
    if (!id || get('location_type') === '1') return;
    stops.set(id, {
      id,
      code: get('stop_code') || id,
      name: get('stop_name') || id,
      latitude: Number(get('stop_lat')),
      longitude: Number(get('stop_lon')),
    });
  });

  const routes = new Map();
  forEachCsvRow(read('routes.txt'), (get) => {
    const id = get('route_id');
    routes.set(id, {
      id,
      shortName: get('route_short_name') || id,
      longName: get('route_long_name'),
      color: get('route_color'),
      textColor: get('route_text_color'),
      sortOrder: Number(get('route_sort_order') || 0),
    });
  });

  const trips = new Map();
  forEachCsvRow(read('trips.txt'), (get) => {
    trips.set(get('trip_id'), {
      routeId: get('route_id'),
      serviceId: get('service_id'),
      headsign: get('trip_headsign'),
      directionId: get('direction_id') === '' ? undefined : Number(get('direction_id')),
    });
  });

  const calendar = new Map();
  forEachCsvRow(read('calendar.txt'), (get) => {
    calendar.set(get('service_id'), {
      days: new Set(WEEKDAYS.filter((day) => get(day) === '1')),
      start: get('start_date'),
      end: get('end_date'),
    });
  });

  const calendarDates = new Map();
  forEachCsvRow(read('calendar_dates.txt'), (get) => {
    const serviceId = get('service_id');
    if (!calendarDates.has(serviceId)) calendarDates.set(serviceId, new Map());
    calendarDates.get(serviceId).set(get('date'), Number(get('exception_type')));
  });

  // Stop times of the followed stops, plus the last stop of every trip: a bus
  // reaching its terminus takes nobody on board, it is not a departure.
  const stopTimes = new Map();
  const lastSequence = new Map();
  if (wanted.size > 0) {
    forEachCsvRow(read('stop_times.txt'), (get) => {
      const tripId = get('trip_id');
      const sequence = Number(get('stop_sequence'));
      if (!(lastSequence.get(tripId) >= sequence)) lastSequence.set(tripId, sequence);
      const stopId = get('stop_id');
      if (!wanted.has(stopId) || get('pickup_type') === '1') return;
      const departure = parseGtfsTime(get('departure_time') || get('arrival_time'));
      if (departure === undefined) return;
      if (!stopTimes.has(stopId)) stopTimes.set(stopId, []);
      stopTimes.get(stopId).push({ tripId, departure, sequence });
    });
    for (const [stopId, list] of stopTimes) {
      stopTimes.set(
        stopId,
        list.filter((row) => row.sequence < lastSequence.get(row.tripId)),
      );
    }
  }

  return { timezone, stops, routes, trips, calendar, calendarDates, stopTimes };
}

/**
 * Scheduled departures of a stop between two instants (epoch ms).
 * @returns {{ tripId: string, scheduledAt: number, sequence: number, serviceDate: string }[]}
 */
export function scheduledDepartures(timetable, stopId, fromMs, toMs) {
  const rows = timetable.stopTimes.get(stopId);
  if (!rows?.length) return [];
  // A trip of yesterday's service can still run after midnight (25:10:00).
  const serviceDates = new Set();
  for (let t = fromMs - 30 * HOUR_MS; t <= toMs; t += 6 * HOUR_MS) {
    serviceDates.add(serviceDateOf(t, timetable.timezone));
  }
  serviceDates.add(serviceDateOf(toMs, timetable.timezone));

  const departures = [];
  for (const serviceDate of serviceDates) {
    const origin = serviceDayStart(serviceDate, timetable.timezone);
    if (origin > toMs || origin + 2 * DAY_MS < fromMs) continue;
    const active = new Map();
    for (const row of rows) {
      const scheduledAt = origin + row.departure * 1000;
      if (scheduledAt < fromMs || scheduledAt > toMs) continue;
      const trip = timetable.trips.get(row.tripId);
      if (!trip) continue;
      if (!active.has(trip.serviceId)) {
        active.set(trip.serviceId, isServiceActive(timetable, trip.serviceId, serviceDate));
      }
      if (active.get(trip.serviceId)) {
        departures.push({ tripId: row.tripId, scheduledAt, sequence: row.sequence, serviceDate });
      }
    }
  }
  return departures.sort((a, b) => a.scheduledAt - b.scheduledAt);
}

/**
 * Lines serving each stop, from the stop times of a parsed timetable.
 * @returns {Map<string, Set<string>>} stop id → route ids
 */
export function routesByStop(timetable) {
  const result = new Map();
  for (const [stopId, rows] of timetable.stopTimes) {
    const routeIds = new Set();
    for (const row of rows) {
      const trip = timetable.trips.get(row.tripId);
      if (trip) routeIds.add(trip.routeId);
    }
    result.set(stopId, routeIds);
  }
  return result;
}

/**
 * Destinations served from each stop (trip headsigns), most frequent first.
 * @returns {Map<string, string[]>}
 */
export function destinationsByStop(timetable) {
  const result = new Map();
  for (const [stopId, rows] of timetable.stopTimes) {
    const counts = new Map();
    for (const row of rows) {
      const headsign = timetable.trips.get(row.tripId)?.headsign;
      if (headsign) counts.set(headsign, (counts.get(headsign) ?? 0) + 1);
    }
    result.set(
      stopId,
      [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([headsign]) => headsign),
    );
  }
  return result;
}

/** Fold a stop name for a search: lower case, no accents, single spaces. */
export function foldText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
