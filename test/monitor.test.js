import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { AmetisClient } from '../src/ametis.js';
import { Monitor, SCENE_TRIGGERS } from '../src/monitor.js';
import { normalizeConfig } from '../src/config.js';
import { stopIds } from '../src/devices/stop.js';
import {
  ALERTS,
  NOW,
  TRIP_UPDATES,
  buildGtfsZip,
  createFakeFetch,
  encodeFeed,
} from './helpers/fixtures.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const triggerOf = (key) => manifest.scene_triggers.find((t) => t.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function setup({ config = { stops: '1045' }, sources, now = NOW } = {}) {
  const clock = { now };
  const fetch = createFakeFetch(sources);
  const gladys = createFakeGladys();
  const client = new AmetisClient({ fetch, dataDir: null, now: () => clock.now });
  let refreshed = 0;
  const monitor = new Monitor(gladys, client, { onRefreshed: () => (refreshed += 1) });
  monitor.setConfig(normalizeConfig(config));
  return { gladys, monitor, fetch, clock, refreshed: () => refreshed };
}

const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((e) => e.key === key);

test('a refresh publishes the devices, the states and the connection status', async () => {
  const { gladys, monitor, refreshed } = setup();
  await monitor.refresh();
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((d) => d.name),
    ['Ametis network', 'Ametis Gare du Nord quai A (1045)'],
  );
  assert.equal(gladys.fake.lastState(stopIds(gladys, '1045').feature('next_departure')), 8);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(refreshed(), 1, 'the widget is nudged');

  // Nothing changed: the devices are not published again, nor the states.
  const statesBefore = gladys.fake.states.length;
  const requestsBefore = gladys.fake.requests.filter((r) => r.path.includes('discover')).length;
  await monitor.refresh();
  assert.equal(gladys.fake.states.length, statesBefore);
  assert.equal(
    gladys.fake.requests.filter((r) => r.path.includes('discover')).length,
    requestsBefore,
  );
});

test('a bus within the notice fires departure_soon once, with declared data only', async () => {
  const { gladys, monitor, clock } = setup({ config: { stops: '1045', alert_minutes: 10 } });
  await monitor.refresh();
  // 08:03 (T1, 8 min) is within 10 min; T3 is cancelled; T9 at 08:08 is 13 min away.
  let soon = eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_SOON);
  assert.equal(soon.length, 1);
  assert.deepEqual(soon[0].data, {
    device: stopIds(gladys, '1045').device,
    stop_name: 'Gare du Nord quai A',
    line: 'N1',
    destination: 'ETOUVIE',
    departure_time: '08:03',
    minutes: 8,
    delay_minutes: 3,
  });

  clock.now += 60_000;
  await monitor.refresh();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_SOON).length, 1, 'not again for T1');

  clock.now += 3 * 60_000; // 07:59: T9 is now 9 min away
  await monitor.refresh();
  soon = eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_SOON);
  assert.equal(soon.length, 2);
  assert.equal(soon[1].data.departure_time, '08:08');

  const declared = triggerOf(SCENE_TRIGGERS.DEPARTURE_SOON);
  const keys = [...keysOf(declared.fields), ...keysOf(declared.variables)];
  for (const key of Object.keys(soon[0].data)) {
    assert.ok(keys.includes(key), `data.${key} is not declared, the core would drop it`);
  }
  const lineOptions = declared.fields.find((f) => f.key === 'line').options.map((o) => o.value);
  assert.ok(lineOptions.includes(soon[0].data.line), 'the line is one of the filter options');
});

test('a delay over the threshold fires departure_delayed; a cancellation departure_cancelled', async () => {
  const { gladys, monitor } = setup({ config: { stops: '1045', delay_threshold: 3 } });
  await monitor.refresh();
  const delayed = eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_DELAYED);
  assert.equal(delayed.length, 1);
  assert.equal(delayed[0].data.delay_minutes, 3);
  assert.equal(delayed[0].data.scheduled_time, '08:00');
  const cancelled = eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_CANCELLED);
  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0].data.line, '5B');
  assert.equal(cancelled[0].data.destination, 'LAENNEC');
  assert.equal(cancelled[0].data.scheduled_time, '08:05');

  await monitor.refresh();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_DELAYED).length, 1, 'once per run');
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.DEPARTURE_CANCELLED).length, 1, 'once per run');

  for (const key of [SCENE_TRIGGERS.DEPARTURE_DELAYED, SCENE_TRIGGERS.DEPARTURE_CANCELLED]) {
    const declared = triggerOf(key);
    const keys = [...keysOf(declared.fields), ...keysOf(declared.variables)];
    for (const dataKey of Object.keys(eventsOf(gladys, key)[0].data)) {
      assert.ok(keys.includes(dataKey), `${key}: data.${dataKey} is not declared`);
    }
  }
});

test('the alerts active at startup are not news; a new alert fires once per line', async () => {
  let alerts = ALERTS;
  const { gladys, monitor } = setup({
    sources: { alerts: () => encodeFeed({ entities: alerts }) },
  });
  await monitor.refresh();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.TRAFFIC_ALERT).length, 0);

  alerts = [
    ...ALERTS,
    {
      id: 'A2',
      alert: {
        routeIds: ['N1', '5B'],
        effect: 1,
        title: 'Grève',
        description: 'Service très perturbé',
      },
    },
    { id: 'A3', alert: { title: 'Neige sur tout le réseau' } },
  ];
  await monitor.refresh();
  const events = eventsOf(gladys, SCENE_TRIGGERS.TRAFFIC_ALERT);
  assert.deepEqual(
    events.map((e) => [e.data.line, e.data.title, e.data.lines, e.data.effect]),
    [
      ['N1', 'Grève', 'N1, 5B', 'no_service'],
      ['5B', 'Grève', 'N1, 5B', 'no_service'],
      [null, 'Neige sur tout le réseau', '', 'unknown'],
    ],
  );
  await monitor.refresh();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.TRAFFIC_ALERT).length, 3, 'not again');

  const declared = triggerOf(SCENE_TRIGGERS.TRAFFIC_ALERT);
  const keys = [...keysOf(declared.fields), ...keysOf(declared.variables)];
  for (const key of Object.keys(events[0].data)) {
    assert.ok(keys.includes(key), `data.${key} is not declared`);
  }
});

test('a refresh asked by an action fires no event; the next timed one does', async () => {
  const { gladys, monitor } = setup({ config: { stops: '1045', alert_minutes: 10 } });
  await monitor.refresh({ fireEvents: false });
  assert.equal(gladys.fake.sceneEvents.length, 0);
  await monitor.refresh();
  assert.ok(gladys.fake.sceneEvents.length > 0);
});

test('a failed refresh reports the disconnection, the next success clears it', async () => {
  let down = true;
  const zip = buildGtfsZip();
  const { gladys, monitor } = setup({
    sources: {
      timetable: () => (down ? 500 : zip),
      tripUpdates: () => (down ? 500 : encodeFeed({ entities: TRIP_UPDATES })),
    },
  });

  await assert.rejects(monitor.refresh(), /unreachable/);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.ok(gladys.fake.connectionStatus.message.fr);

  down = false;
  await monitor.refresh();
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('unknown stop codes are reported in the connection status', async () => {
  const { gladys, monitor } = setup({ config: { stops: '1045, 4242' } });
  await monitor.refresh();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.match(gladys.fake.connectionStatus.message.en, /4242/);
});

test('start runs a refresh at once, then at the configured interval', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, monitor, fetch } = setup();
  await monitor.start(normalizeConfig({ stops: '1045', refresh_interval: 120 }));
  const reads = () => fetch.calls.filter((c) => c === 'tripUpdates').length;
  assert.equal(reads(), 1);
  t.mock.timers.tick(120_000);
  await monitor.running;
  assert.equal(reads(), 2);
  monitor.stop();
  t.mock.timers.tick(240_000);
  assert.equal(reads(), 2, 'stopped');
  assert.ok(gladys.fake.discoveredDevices.length > 0);
});

test('concurrent refreshes share one read of the feeds', async () => {
  const { monitor, fetch } = setup();
  await Promise.all([monitor.refresh(), monitor.refresh(), monitor.refresh()]);
  assert.equal(fetch.calls.filter((c) => c === 'tripUpdates').length, 1);
});

test('the followed stops changing re-publishes the devices', async () => {
  const { gladys, monitor } = setup();
  await monitor.refresh();
  monitor.setConfig(normalizeConfig({ stops: '1045, 128' }));
  await monitor.refresh();
  assert.equal(gladys.fake.discoveredDevices.length, 3);
  assert.equal(monitor.stopOf(stopIds(gladys, '128').device).stop.name, 'Hôtel de Ville');
  assert.equal(monitor.stopOf('ext:unknown'), undefined);
});

test('a refresh before the configuration arrives is refused, not crashed', async () => {
  const monitor = new Monitor(
    createFakeGladys(),
    new AmetisClient({ fetch: createFakeFetch(), dataDir: null }),
  );
  await assert.rejects(monitor.refresh(), /not configured yet/);
});
