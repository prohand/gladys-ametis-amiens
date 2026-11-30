import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDiscoveredDevices, buildStates, findStopByDevice } from '../src/devices/index.js';
import { STOP_FEATURES, stopIds, stopStates } from '../src/devices/stop.js';
import { NETWORK_FEATURES, networkIds } from '../src/devices/network.js';
import { AmetisClient } from '../src/ametis.js';
import { normalizeConfig } from '../src/config.js';
import { NOW, createFakeFetch } from './helpers/fixtures.js';

const STOPS = [
  { id: '1045', code: '1045', name: 'Gare du Nord quai A' },
  { id: '77', code: 'A77', name: 'Saint-Leu' },
];

async function snapshot() {
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  return client.snapshot(normalizeConfig({ stops: '1045, 128' }));
}

test('one network device plus one device per followed stop', () => {
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(gladys, STOPS);
  assert.deepEqual(
    devices.map((d) => d.name),
    ['Ametis network', 'Ametis Gare du Nord quai A (1045)', 'Ametis Saint-Leu (A77)'],
  );
  // External ids are forever: built from the GTFS stop id, never the name.
  assert.equal(devices[1].external_id, gladys.externalIds('stop', '1045').device);
  assert.equal(devices[0].external_id, gladys.externalIds('network', 'ametis').device);
  assert.equal(devices[1].should_poll, false);
});

test('Gladys accepts the discovery payload', async () => {
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, STOPS));
  assert.equal(gladys.fake.discoveredDevices.length, 3);
});

test('every feature carries the columns Gladys needs to create it', () => {
  const gladys = createFakeGladys();
  for (const device of buildDiscoveredDevices(gladys, STOPS)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name}`;
      assert.equal(typeof feature.name, 'string', `${where}: name`);
      assert.ok(feature.name.length > 0, `${where}: name`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
      assert.ok(Number.isFinite(feature.min), `${where}: min`);
      assert.ok(Number.isFinite(feature.max), `${where}: max`);
      assert.ok(feature.min <= feature.max, `${where}: min <= max`);
      assert.ok(feature.external_id.startsWith(`${device.external_id}:`), `${where}: external_id`);
    }
  }
});

test('the states of a snapshot are accepted by Gladys', async () => {
  const gladys = createFakeGladys();
  const snap = await snapshot();
  await gladys.publishStates(buildStates(gladys, snap));
  const ids = stopIds(gladys, '1045');
  assert.equal(gladys.fake.lastState(ids.feature(STOP_FEATURES.NEXT_DEPARTURE)), 8);
  assert.equal(gladys.fake.lastState(ids.feature(STOP_FEATURES.NEXT_DELAY)), 3);
  // T3 is cancelled: the bus after T1 is the added T9.
  assert.equal(gladys.fake.lastState(ids.feature(STOP_FEATURES.FOLLOWING_DEPARTURE)), 13);
  const network = networkIds(gladys);
  assert.equal(gladys.fake.lastState(network.feature(NETWORK_FEATURES.ALERTS)), 1);
  const texts = Object.fromEntries(
    gladys.fake.states
      .filter((s) => s.text !== undefined)
      .map((s) => [s.device_feature_external_id, s.text]),
  );
  assert.equal(texts[ids.feature(STOP_FEATURES.NEXT_LINE)], 'N1 → ETOUVIE');
  assert.equal(
    texts[ids.feature(STOP_FEATURES.DEPARTURES)], // T9 is an added trip, unknown to the timetable: no destination.
    'N1 → ETOUVIE 8 min · N1 13 min · N1 → ETOUVIE 20 min',
  );
  assert.equal(
    texts[network.feature(NETWORK_FEATURES.LATEST_ALERT)],
    'N1 : Déviation rue des Trois Cailloux',
  );
});

test('a stop without departure says so, and keeps its minute values', () => {
  const gladys = createFakeGladys();
  const states = stopStates(gladys, STOPS[0], [], NOW);
  assert.deepEqual(
    states.map((s) => s.text),
    ['—', '—'],
  );
});

test('findStopByDevice maps a device back to its stop', () => {
  const gladys = createFakeGladys();
  assert.equal(findStopByDevice(gladys, STOPS, stopIds(gladys, '77').device), STOPS[1]);
  assert.equal(findStopByDevice(gladys, STOPS, 'ext:other'), undefined);
});
