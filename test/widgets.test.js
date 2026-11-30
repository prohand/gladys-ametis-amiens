import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { AmetisClient } from '../src/ametis.js';
import { Monitor } from '../src/monitor.js';
import { NEXT_DEPARTURES_WIDGET, WIDGETS, refreshWidgets } from '../src/widgets.js';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { stopIds } from '../src/devices/stop.js';
import { NOW, createFakeFetch } from './helpers/fixtures.js';

const widget = WIDGETS[NEXT_DEPARTURES_WIDGET];

async function setup(rawConfig = { stops: '1045, 128' }, { refresh = true } = {}) {
  const gladys = createFakeGladys();
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const monitor = new Monitor(gladys, client);
  const config = normalizeConfig(rawConfig);
  monitor.setConfig(config);
  if (refresh) await monitor.refresh();
  const get = (settings = {}, language = 'fr') =>
    widget.get(gladys, { settings, language, units: 'metric', monitor, config });
  return { gladys, monitor, config, get };
}

test('the content for every followed stop is rendered exactly as sent', async () => {
  const { get } = await setup();
  for (const language of ['en', 'fr', 'de', 'es']) {
    const content = await get({}, language);
    assert.deepEqual(validateWidgetContent(content), [], language);
  }
  const content = await get();
  const list = content.components.find((c) => c.type === 'card-list');
  assert.equal(list.items.length, 7, '5 departures at 1045, 2 at 128');
  assert.equal(list.items[0].title, 'N1 → ETOUVIE');
  assert.equal(list.items[0].subtitle, 'Gare du Nord quai A · 08:03 · 3 min de retard');
  assert.deepEqual(list.items[0].badge, { text: '8 min', color: 'success' });
  const cancelled = list.items.find((item) => item.badge.color === 'danger');
  assert.equal(cancelled.badge.text, 'Supprimé');
  const tile = content.components.find((c) => c.type === 'value');
  assert.equal(tile.value, 8);
});

test('one stop chosen in the settings: a live tile bound to its device', async () => {
  const { gladys, get } = await setup();
  const content = await get({ stop: stopIds(gladys, '128').device }, 'en');
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].text, 'Hôtel de Ville');
  const tile = content.components.find((c) => c.type === 'value');
  const features = buildDiscoveredDevices(gladys, [{ id: '128', code: '128', name: 'x' }]).flatMap(
    (d) => d.features.map((f) => f.external_id),
  );
  assert.ok(features.includes(tile.device_feature), 'the tile references a published feature');
  const list = content.components.find((c) => c.type === 'card-list');
  assert.equal(list.items[0].subtitle, '08:12 · 2 min late');
});

test('empty states are valid contents too', async () => {
  const noStop = await setup({ stops: '' }, { refresh: false });
  assert.deepEqual(validateWidgetContent(await noStop.get()), []);
  const waiting = await setup({ stops: '1045' }, { refresh: false });
  const content = await waiting.get();
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.fr, /En attente/);
});

test('the refresh button is handled and answers a short toast', async () => {
  const { gladys, monitor, config, get } = await setup();
  const buttons = (await get()).components.filter((c) => c.type === 'button' && c.action);
  assert.equal(buttons.length, 1);
  const message = await widget.action(gladys, {
    actionKey: buttons[0].action.key,
    params: buttons[0].action.params ?? {},
    settings: {},
    monitor,
    config,
  });
  assert.ok(message.en.length <= 200);
  assert.equal(message.fr, 'Passages actualisés.');
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { gladys, monitor, config } = await setup();
  await assert.rejects(
    widget.action(gladys, { actionKey: 'unknown', params: {}, settings: {}, monitor, config }),
    /Unknown widget action/,
  );
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});
