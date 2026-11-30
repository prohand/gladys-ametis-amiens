import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { ACTIONS } from '../src/actions.js';
import { AmetisClient } from '../src/ametis.js';
import { NOW, createFakeFetch } from './helpers/fixtures.js';

function setup(sources) {
  const gladys = createFakeGladys();
  const client = new AmetisClient({
    fetch: createFakeFetch(sources),
    dataDir: null,
    now: () => NOW,
  });
  for (const [key, handler] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) => handler(gladys, { fields, client }));
  }
  return gladys;
}

test('find_stop lists the matching stops with their codes, lines and destinations', async () => {
  const gladys = setup();
  const ack = await gladys.fake.action('find_stop', { query: 'gare' });
  assert.equal(ack.success, true);
  for (const lang of ['en', 'fr', 'de', 'es']) {
    assert.match(
      ack.data.message[lang],
      /1045: Gare du Nord quai A \(N1, 5B → ETOUVIE \/ LAENNEC\)/,
    );
  }
});

test('find_stop says when nothing matches', async () => {
  const gladys = setup();
  const ack = await gladys.fake.action('find_stop', { query: 'Paris' });
  assert.equal(ack.data.message.fr, 'Aucun arrêt ne correspond à « Paris ».');
});

test('find_stop caps a long list and invites to refine', async () => {
  const gladys = setup();
  const client = new AmetisClient({ fetch: createFakeFetch(), dataDir: null, now: () => NOW });
  const many = Array.from({ length: 15 }, (_, i) => ({
    stop: { code: String(i), name: `Arrêt ${i}` },
    lines: [],
    destinations: [],
  }));
  client.findStops = async () => many;
  const message = await ACTIONS.find_stop(gladys, { fields: { query: 'x' }, client });
  assert.match(message.en, /\+3 more/);
  assert.match(message.fr, /\+3 autres/);
});

test('test_connection reports what the Ametis data holds', async () => {
  const gladys = setup();
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /4 arrêts et 2 lignes/);
  assert.match(ack.data.message.en, /3 trips in real time, 1 active alert/);
});

test('test_connection fails visibly when the data is unreachable', async () => {
  const gladys = setup({ timetable: 503 });
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /HTTP 503/);
});
