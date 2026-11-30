import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFeedMessage, pickTranslation } from '../src/gtfsRealtime.js';
import { listZipEntries, readZipText } from '../src/zip.js';
import {
  foldText,
  forEachCsvRow,
  isServiceActive,
  parseGtfs,
  parseGtfsTime,
  scheduledDepartures,
  serviceDayStart,
} from '../src/gtfsStatic.js';
import {
  ALERTS,
  NOW,
  TRIP_UPDATES,
  at,
  buildGtfsZip,
  buildZip,
  encodeFeed,
} from './helpers/fixtures.js';

test('decodes the trip updates of a GTFS-RT feed, negative delays included', () => {
  const feed = decodeFeedMessage(
    encodeFeed({
      entities: [
        ...TRIP_UPDATES,
        {
          id: 'early',
          tripUpdate: {
            trip: { tripId: 'E' },
            stopTimeUpdates: [
              { stopId: '1', stopSequence: 4, departure: { delay: -90, time: at('08:00') } },
            ],
          },
        },
      ],
    }),
  );
  assert.equal(feed.header.version, '2.0');
  assert.equal(feed.header.timestamp, NOW / 1000);
  assert.equal(feed.entities.length, 4);
  const [t1, t3, , early] = feed.entities;
  assert.equal(t1.tripUpdate.trip.tripId, 'T1');
  assert.equal(t1.tripUpdate.trip.routeId, 'N1');
  assert.equal(t1.tripUpdate.stopTimeUpdates[0].stopId, '1045');
  assert.deepEqual(t1.tripUpdate.stopTimeUpdates[0].departure, { delay: 180, time: at('08:03') });
  assert.equal(t3.tripUpdate.trip.scheduleRelationship, 3);
  assert.equal(early.tripUpdate.stopTimeUpdates[0].departure.delay, -90);
  assert.equal(early.tripUpdate.stopTimeUpdates[0].stopSequence, 4);
});

test('decodes the service alerts with their periods, lines and texts', () => {
  const feed = decodeFeedMessage(encodeFeed({ entities: ALERTS }));
  const alert = feed.entities[0].alert;
  assert.deepEqual(alert.activePeriods, [{ start: at('06:00'), end: at('20:00') }]);
  assert.equal(alert.informedEntities[0].routeId, 'N1');
  assert.equal(alert.effect, 4);
  assert.equal(pickTranslation(alert.headerText), 'Déviation rue des Trois Cailloux');
});

test('an empty feed decodes, a truncated one is refused', () => {
  assert.deepEqual(decodeFeedMessage(encodeFeed()).entities, []);
  const bytes = encodeFeed({ entities: TRIP_UPDATES });
  assert.throws(() => decodeFeedMessage(bytes.subarray(0, bytes.length - 5)), /Truncated/);
});

test('pickTranslation prefers the language asked, then French, then the first', () => {
  const texts = [
    { text: 'Hello', language: 'en' },
    { text: 'Bonjour', language: 'fr' },
  ];
  assert.equal(pickTranslation(texts, 'en'), 'Hello');
  assert.equal(pickTranslation(texts, 'de'), 'Bonjour');
  assert.equal(pickTranslation([{ text: 'Hola' }], 'de'), 'Hola');
  assert.equal(pickTranslation([], 'fr'), '');
});

test('reads ZIP entries, at the root or in a folder', () => {
  for (const folder of ['', 'gtfs/']) {
    const zip = buildZip({ 'a.txt': 'alpha', 'b.txt': 'é'.repeat(1000) }, { folder });
    assert.deepEqual([...listZipEntries(zip).keys()], ['a.txt', 'b.txt']);
    assert.equal(readZipText(zip, 'a.txt'), 'alpha');
    assert.equal(readZipText(zip, 'b.txt'), 'é'.repeat(1000));
    assert.equal(readZipText(zip, 'missing.txt'), undefined);
  }
  assert.throws(() => listZipEntries(Buffer.from('not a zip at all, sorry')), /Not a ZIP/);
});

test('parses CSV rows with quotes, BOM and CRLF', () => {
  const rows = [];
  forEachCsvRow('﻿a,b\r\n1,"x, ""y"""\r\n\r\n2,z', (get) =>
    rows.push([get('a'), get('b'), get('c')]),
  );
  assert.deepEqual(rows, [
    ['1', 'x, "y"', ''],
    ['2', 'z', ''],
  ]);
});

test('parses GTFS times past midnight', () => {
  assert.equal(parseGtfsTime('08:05:30'), 8 * 3600 + 5 * 60 + 30);
  assert.equal(parseGtfsTime('24:30:00'), 24.5 * 3600);
  assert.equal(parseGtfsTime(''), undefined);
});

test('a service day starts at local noon minus 12 hours, DST included', () => {
  assert.equal(serviceDayStart('20261130'), Date.parse('2026-11-30T00:00:00+01:00'));
  assert.equal(serviceDayStart('20260701'), Date.parse('2026-07-01T00:00:00+02:00'));
  // DST day (29 March 2026): noon is UTC+2, so the origin is 23:00 the day before.
  assert.equal(
    serviceDayStart('20260329'),
    Date.parse('2026-03-29T12:00:00+02:00') - 12 * 3600 * 1000,
  );
});

test('reads the stops, lines, trips and the stop times of the followed stops only', () => {
  const timetable = parseGtfs(buildGtfsZip(), { stopIds: ['1045'] });
  assert.equal(timetable.timezone, 'Europe/Paris');
  assert.equal(timetable.stops.get('128').name, 'Hôtel de Ville');
  assert.equal(timetable.stops.get('77').name, 'Saint-Leu, Quai');
  assert.equal(timetable.stops.get('77').code, 'A77');
  assert.equal(timetable.routes.get('N1').color, '2880C0');
  assert.equal(timetable.trips.get('T3').headsign, 'LAENNEC');
  assert.deepEqual([...timetable.stopTimes.keys()], ['1045']);
  // T6 ends at 1045: its terminus is not a departure.
  assert.deepEqual(
    timetable.stopTimes.get('1045').map((row) => row.tripId),
    ['T1', 'T2', 'T3', 'T4', 'T5'],
  );
  assert.equal(parseGtfs(buildGtfsZip()).stopTimes.size, 0, 'no stop times unless asked');
});

test('a service runs on its weekdays, and calendar_dates exceptions win', () => {
  const timetable = parseGtfs(buildGtfsZip());
  assert.equal(isServiceActive(timetable, 'WEEK', '20261130'), true); // Monday
  assert.equal(isServiceActive(timetable, 'WEEK', '20261201'), false); // removed
  assert.equal(isServiceActive(timetable, 'WEEK', '20261206'), false); // Sunday
  assert.equal(isServiceActive(timetable, 'SUNDAY', '20261206'), true);
  assert.equal(isServiceActive(timetable, 'WEEK', '20251130'), false); // before start
  assert.equal(isServiceActive(timetable, 'UNKNOWN', '20261130'), false);
});

test('lists the scheduled departures of a stop, after-midnight runs included', () => {
  const timetable = parseGtfs(buildGtfsZip(), { stopIds: ['1045'] });
  const departures = scheduledDepartures(timetable, '1045', NOW, NOW + 24 * 3600 * 1000);
  assert.deepEqual(
    departures.map((d) => [d.tripId, d.scheduledAt / 1000]),
    [
      ['T1', at('08:00')],
      ['T3', at('08:05')],
      ['T2', at('08:15')],
      // Monday's 24:30 is Tuesday 00:30; Tuesday is a holiday (no WEEK runs).
      ['T4', at('00:30', '2026-12-01')],
    ],
  );
  assert.deepEqual(scheduledDepartures(timetable, 'unknown', NOW, NOW + 3600 * 1000), []);
});

test('folds stop names for the search', () => {
  assert.equal(foldText('  Hôtel-de-Ville  '), 'hotel de ville');
});
