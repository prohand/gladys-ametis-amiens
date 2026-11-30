import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AmetisClient, activeAlerts } from '../src/ametis.js';
import { decodeFeedMessage } from '../src/gtfsRealtime.js';
import { normalizeConfig } from '../src/config.js';
import { ALERTS, NOW, at, buildGtfsZip, createFakeFetch, encodeFeed } from './helpers/fixtures.js';

const config = normalizeConfig({ stops: '1045, 128' });

async function withDataDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ametis-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('a snapshot holds the followed stops, their departures and the active alerts', async () => {
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const snapshot = await client.snapshot(config);
  assert.deepEqual(
    snapshot.stops.map((s) => s.name),
    ['Gare du Nord quai A', 'Hôtel de Ville'],
  );
  assert.equal(snapshot.departures.get('1045')[0].tripId, 'T1');
  assert.equal(snapshot.departures.get('128')[0].expectedAt / 1000, at('08:12'));
  assert.equal(snapshot.timezone, 'Europe/Paris');
  assert.equal(snapshot.realtimeAvailable, true);
  assert.equal(snapshot.timetableAvailable, true);
  assert.equal(snapshot.realtimeTrips, 3);
  assert.deepEqual(snapshot.unknownStops, []);
  // The finished alert is left out.
  assert.deepEqual(
    snapshot.alerts.map((a) => [a.id, a.lines, a.effect]),
    [['A1', ['N1'], 'detour']],
  );
});

test('stops are found by stop code too, unknown codes are reported', async () => {
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const snapshot = await client.snapshot(normalizeConfig({ stops: 'A77, 999' }));
  assert.deepEqual(
    snapshot.stops.map((s) => s.id),
    ['77'],
  );
  assert.deepEqual(snapshot.unknownStops, ['999']);
});

test('the timetable is downloaded once a day and cached under the data directory', async (t) => {
  const dataDir = await withDataDir(t);
  let now = NOW;
  const fetch = createFakeFetch();
  const client = new AmetisClient({ fetch, dataDir, now: () => now });
  await client.snapshot(config);
  await client.snapshot(config);
  assert.equal(fetch.calls.filter((c) => c === 'timetable').length, 1);
  assert.ok((await stat(join(dataDir, 'ametis-gtfs.zip'))).size > 0, 'cached');

  now += 25 * 3600 * 1000;
  await client.snapshot(config);
  assert.equal(fetch.calls.filter((c) => c === 'timetable').length, 2, 'refreshed after a day');
});

test('a restart reads the cached timetable instead of downloading it', async (t) => {
  const dataDir = await withDataDir(t);
  await writeFile(join(dataDir, 'ametis-gtfs.zip'), buildGtfsZip());
  const fetch = createFakeFetch({ timetable: 500 });
  const client = new AmetisClient({ fetch, dataDir, now: () => Date.now() });
  const snapshot = await client.snapshot(config);
  assert.equal(fetch.calls.includes('timetable'), false);
  assert.equal(snapshot.stops[0].name, 'Gare du Nord quai A');
});

test('a failed download keeps a stale cached timetable', async (t) => {
  const dataDir = await withDataDir(t);
  const file = join(dataDir, 'ametis-gtfs.zip');
  await writeFile(file, buildGtfsZip());
  const old = new Date(NOW - 5 * 24 * 3600 * 1000);
  await utimes(file, old, old);
  const fetch = createFakeFetch({ timetable: 503 });
  const client = new AmetisClient({ fetch, dataDir, now: () => NOW });
  const snapshot = await client.snapshot(config);
  assert.ok(fetch.calls.includes('timetable'), 'a download was tried');
  assert.equal(snapshot.timetableAvailable, true);
  assert.equal(snapshot.departures.get('1045')[0].tripId, 'T1');
});

test('a broken archive never replaces a good timetable', async () => {
  let broken = false;
  let now = NOW;
  const fetch = createFakeFetch({
    timetable: () => (broken ? Buffer.from('<html>oops</html>') : buildGtfsZip()),
  });
  const client = new AmetisClient({ fetch, dataDir: null, now: () => now });
  await client.snapshot(config);
  broken = true;
  now += 25 * 3600 * 1000;
  const snapshot = await client.snapshot(config);
  assert.equal(snapshot.stops[0].name, 'Gare du Nord quai A');
});

test('without timetable, the real-time departures still come through', async () => {
  const client = new AmetisClient({
    fetch: createFakeFetch({ timetable: 500 }),
    dataDir: null,
    now: () => NOW,
  });
  const snapshot = await client.snapshot(normalizeConfig({ stops: '1045' }));
  assert.equal(snapshot.timetableAvailable, false);
  assert.deepEqual(snapshot.stops, [{ id: '1045', code: '1045', name: '1045' }]);
  assert.deepEqual(
    snapshot.departures.get('1045').map((d) => d.tripId),
    ['T1', 'T9'],
  );
});

test('without real time, the timetable still comes through; the alerts are optional', async () => {
  const client = new AmetisClient({
    fetch: createFakeFetch({
      tripUpdates: 502,
      alerts: () => {
        throw new Error('ECONNRESET');
      },
    }),
    dataDir: null,
    now: () => NOW,
  });
  const snapshot = await client.snapshot(config);
  assert.equal(snapshot.realtimeAvailable, false);
  assert.equal(snapshot.departures.get('1045')[0].realtime, false);
  assert.deepEqual(snapshot.alerts, []);
});

test('nothing reachable at all is an error', async () => {
  const client = new AmetisClient({
    fetch: createFakeFetch({ timetable: 500, tripUpdates: 500 }),
    dataDir: null,
    now: () => NOW,
  });
  await assert.rejects(client.snapshot(config), /Ametis data unreachable/);
});

test('active alerts: periods, network-wide alerts and line names', () => {
  const feed = decodeFeedMessage(
    encodeFeed({
      entities: [
        ...ALERTS,
        { id: 'NET', alert: { title: 'Grève' } },
        { id: 'FUTURE', alert: { activePeriods: [{ start: at('21:00') }], title: 'Plus tard' } },
      ],
    }),
  );
  const timetable = { routes: new Map([['N1', { shortName: 'N1' }]]) };
  assert.deepEqual(
    activeAlerts(feed, NOW, timetable).map((a) => [a.id, a.lines, a.title]),
    [
      ['A1', ['N1'], 'Déviation rue des Trois Cailloux'],
      ['NET', [], 'Grève'],
    ],
  );
});

test('findStops searches names without accents nor case, and lists the lines served', async () => {
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const [result] = await client.findStops('hotel de VILLE');
  assert.equal(result.stop.id, '128');
  assert.deepEqual(result.lines, ['N1']);
  assert.deepEqual(result.destinations, ['ETOUVIE']);
  const [gare] = await client.findStops('1045');
  assert.deepEqual(gare.lines, ['N1', '5B']);
  assert.deepEqual(await client.findStops('nowhere'), []);
  assert.deepEqual(await client.findStops('  '), []);
});

test('summary counts the timetable and the real-time data', async () => {
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  assert.deepEqual(await client.summary(), { stops: 4, lines: 2, trips: 3, alerts: 1 });
});
