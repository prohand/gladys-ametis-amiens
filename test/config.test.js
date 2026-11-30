import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseList, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  const config = normalizeConfig();
  for (const [key, value] of Object.entries(DEFAULT_CONFIG)) {
    assert.equal(config[key], value, key);
  }
  assert.deepEqual(config.stopCodes, []);
  assert.deepEqual(config.lineFilter, []);
});

test('normalizeConfig parses the stop codes and the line filter', () => {
  const config = normalizeConfig({ stops: ' 1045, 128;1045 ', lines: 'N1,5B' });
  assert.deepEqual(config.stopCodes, ['1045', '128']);
  assert.deepEqual(config.lineFilter, ['N1', '5B']);
});

test('normalizeConfig coerces numeric strings coming from a form', () => {
  const config = normalizeConfig({ alert_minutes: '7', refresh_interval: '120' });
  assert.equal(config.alert_minutes, 7);
  assert.equal(config.refresh_interval, 120);
});

test('normalizeConfig keeps the numbers in their range, and falls back on garbage', () => {
  const config = normalizeConfig({
    refresh_interval: 5,
    delay_threshold: 999,
    alert_minutes: 'abc',
  });
  assert.equal(config.refresh_interval, 30);
  assert.equal(config.delay_threshold, 60);
  assert.equal(config.alert_minutes, DEFAULT_CONFIG.alert_minutes);
});

test('parseList splits on commas, semicolons and spaces', () => {
  assert.deepEqual(parseList('a, b;c  d,,'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(parseList(undefined), []);
});
