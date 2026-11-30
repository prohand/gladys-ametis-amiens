import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { AmetisClient } from '../src/ametis.js';
import { Monitor } from '../src/monitor.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { normalizeConfig } from '../src/config.js';
import { stopIds } from '../src/devices/stop.js';
import { NOW, createFakeFetch } from './helpers/fixtures.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declaredOutputs = (key) =>
  manifest.scene_actions.find((a) => a.key === key).outputs.map((o) => o.key);

function setup() {
  const gladys = createFakeGladys();
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const monitor = new Monitor(gladys, client);
  monitor.setConfig(normalizeConfig({ stops: '1045, 128', alert_minutes: 60 }));
  return { gladys, monitor };
}

test('refresh reads the feeds and returns the declared outputs, without firing events', async () => {
  const { gladys, monitor } = setup();
  const outputs = await SCENE_ACTIONS.refresh(gladys, { fields: {}, monitor });
  assert.deepEqual(outputs, { departures: 6, alerts: 1 });
  assert.equal(gladys.fake.sceneEvents.length, 0, 'an action never fires a scene event');
  for (const key of Object.keys(outputs)) {
    assert.ok(declaredOutputs('refresh').includes(key), `output "${key}" is not declared`);
  }
});

test('next_departure returns the next bus with a sentence in the language asked', async () => {
  const { gladys, monitor } = setup();
  const device = stopIds(gladys, '1045').device;
  const outputs = await SCENE_ACTIONS.next_departure(gladys, {
    fields: { device, language: 'fr' },
    monitor,
  });
  assert.deepEqual(outputs, {
    found: true,
    line: 'N1',
    destination: 'ETOUVIE',
    minutes: 8,
    delay_minutes: 3,
    departure_time: '08:03',
    realtime: true,
    summary: 'Ligne N1 vers ETOUVIE dans 8 min (08:03)',
  });
  assert.equal(gladys.fake.sceneEvents.length, 0);
  for (const key of Object.keys(outputs)) {
    assert.ok(declaredOutputs('next_departure').includes(key), `output "${key}" is not declared`);
  }
  const english = await SCENE_ACTIONS.next_departure(gladys, {
    fields: { device, language: 'en' },
    monitor,
  });
  assert.equal(english.summary, 'Line N1 to ETOUVIE in 8 min (08:03)');
});

test('next_departure filters on a line, and says when there is none', async () => {
  const { gladys, monitor } = setup();
  const device = stopIds(gladys, '1045').device;
  // 5B: its only run (T3) is cancelled.
  const outputs = await SCENE_ACTIONS.next_departure(gladys, {
    fields: { device, line: '5B', language: 'de' },
    monitor,
  });
  assert.equal(outputs.found, false);
  assert.equal(outputs.minutes, -1);
  assert.equal(outputs.summary, 'Keine Abfahrt in den nächsten 24 Stunden.');
});

test('next_departure fails on a device that is not a followed stop', async () => {
  const { gladys, monitor } = setup();
  await assert.rejects(
    SCENE_ACTIONS.next_departure(gladys, {
      fields: { device: 'ext:test-integration:network:ametis' },
      monitor,
    }),
    /not a followed Ametis stop/,
  );
});

test('the scene actions answer through the SDK like the core would ask', async () => {
  const { gladys, monitor } = setup();
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(gladys, { fields, monitor }));
  }
  const ack = await gladys.fake.sceneAction('next_departure', {
    device: stopIds(gladys, '128').device,
    language: 'es',
  });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.summary, 'Línea N1 hacia ETOUVIE en 17 min (08:12)');
});
