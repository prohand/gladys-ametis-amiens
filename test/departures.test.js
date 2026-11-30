import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFeedMessage } from '../src/gtfsRealtime.js';
import { parseGtfs } from '../src/gtfsStatic.js';
import {
  buildDepartures,
  delayMinutes,
  departureKey,
  indexTripUpdates,
  minutesUntil,
  runningDepartures,
} from '../src/departures.js';
import { NOW, TRIP_UPDATES, at, buildGtfsZip, encodeFeed } from './helpers/fixtures.js';

const timetable = parseGtfs(buildGtfsZip(), { stopIds: ['1045', '128'] });
const updates = (entities) => indexTripUpdates(decodeFeedMessage(encodeFeed({ entities })));

const summary = (departures) =>
  departures.map((d) => ({
    trip: d.tripId,
    line: d.line,
    at: d.expectedAt / 1000,
    delay: d.delay,
    realtime: d.realtime,
    canceled: d.canceled,
  }));

test('the timetable is corrected by the real-time feed', () => {
  const departures = buildDepartures({
    stopId: '1045',
    timetable,
    tripUpdates: updates(TRIP_UPDATES),
    now: NOW,
    limit: 5,
  });
  assert.deepEqual(summary(departures), [
    { trip: 'T1', line: 'N1', at: at('08:03'), delay: 180, realtime: true, canceled: false },
    { trip: 'T3', line: '5B', at: at('08:05'), delay: 0, realtime: false, canceled: true },
    { trip: 'T9', line: 'N1', at: at('08:08'), delay: 0, realtime: true, canceled: false },
    { trip: 'T2', line: 'N1', at: at('08:15'), delay: 0, realtime: false, canceled: false },
    {
      trip: 'T4',
      line: 'N1',
      at: at('00:30', '2026-12-01'),
      delay: 0,
      realtime: false,
      canceled: false,
    },
  ]);
  assert.equal(departures[0].destination, 'ETOUVIE');
  assert.equal(departures[0].color, '2880C0');
});

test('without real time, the timetable alone is used', () => {
  const departures = buildDepartures({ stopId: '1045', timetable, now: NOW, limit: 2 });
  assert.deepEqual(
    departures.map((d) => [d.tripId, d.realtime]),
    [
      ['T1', false],
      ['T3', false],
    ],
  );
});

test('without timetable, the real-time departures are still listed', () => {
  const departures = buildDepartures({
    stopId: '1045',
    tripUpdates: updates(TRIP_UPDATES),
    now: NOW,
  });
  assert.deepEqual(
    departures.map((d) => [d.tripId, d.line, d.expectedAt / 1000, d.scheduledAt / 1000]),
    [
      ['T1', 'N1', at('08:03'), at('08:00')],
      ['T9', 'N1', at('08:08'), at('08:08')],
    ],
  );
  // 900 is the last stop of both trips: a terminus is not a departure.
  assert.deepEqual(
    buildDepartures({ stopId: '900', tripUpdates: updates(TRIP_UPDATES), now: NOW }),
    [],
  );
});

test('a skipped stop is a cancelled departure, the trip still runs elsewhere', () => {
  const departures = buildDepartures({
    stopId: '128',
    timetable,
    tripUpdates: updates([
      {
        id: 'T1',
        tripUpdate: {
          trip: { tripId: 'T1' },
          stopTimeUpdates: [{ stopId: '128', scheduleRelationship: 1 }],
        },
      },
    ]),
    now: NOW,
    limit: 2,
  });
  assert.deepEqual(
    departures.map((d) => [d.tripId, d.canceled]),
    [
      ['T1', true],
      ['T2', false],
    ],
  );
});

test('a delay without a time, or a trip-level delay, shifts the scheduled time', () => {
  const departures = buildDepartures({
    stopId: '1045',
    timetable,
    tripUpdates: updates([
      {
        id: 'T1',
        tripUpdate: {
          trip: { tripId: 'T1' },
          stopTimeUpdates: [{ stopId: '1045', departure: { delay: -60 } }],
        },
      },
      { id: 'T2', tripUpdate: { trip: { tripId: 'T2' }, delay: 240 } },
    ]),
    now: NOW,
    lines: ['n1'],
  });
  const byTrip = Object.fromEntries(departures.map((d) => [d.tripId, d]));
  assert.equal(byTrip.T1.expectedAt / 1000, at('07:59'));
  assert.equal(delayMinutes(byTrip.T1), -1);
  assert.equal(byTrip.T2.expectedAt / 1000, at('08:19'));
  assert.equal(byTrip.T3, undefined, 'line 5B is filtered out');
});

test('a bus scheduled before now but late enough is still listed; a gone bus is not', () => {
  const later = Date.parse('2026-11-30T08:04:00+01:00');
  const departures = buildDepartures({
    stopId: '1045',
    timetable,
    tripUpdates: updates(TRIP_UPDATES),
    now: later,
    limit: 2,
  });
  assert.deepEqual(
    departures.map((d) => d.tripId),
    ['T3', 'T9'],
    'T1 left at 08:03, T3 (cancelled) is still listed at 08:05',
  );
  const lateNow = Date.parse('2026-11-30T08:02:50+01:00');
  const [first] = buildDepartures({
    stopId: '1045',
    timetable,
    tripUpdates: updates(TRIP_UPDATES),
    now: lateNow,
  });
  assert.equal(first.tripId, 'T1', 'scheduled 08:00, expected 08:03: still to come');
});

test('the helpers count minutes, skip cancellations and key a run', () => {
  const departures = buildDepartures({
    stopId: '1045',
    timetable,
    tripUpdates: updates(TRIP_UPDATES),
    now: NOW,
  });
  assert.equal(minutesUntil(departures[0], NOW), 8);
  assert.equal(minutesUntil({ expectedAt: NOW - 10_000 }, NOW), 0);
  assert.ok(runningDepartures(departures).every((d) => !d.canceled));
  assert.equal(departureKey('1045', departures[0]), `1045|T1|${at('08:00') * 1000}`);
});
