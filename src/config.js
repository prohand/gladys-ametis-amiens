// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys, from the `config_schema` of
// `gladys-assistant-integration.json`. This module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or with numbers typed as strings.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (test/manifest.test.js checks it).
export const DEFAULT_CONFIG = {
  // Stop codes to follow, comma separated ("1045, 1046"). No default: the
  // user picks them, helped by the "Find a stop" action.
  stops: '',
  // Lines to keep (short names, comma separated); empty = every line.
  lines: '',
  // A `departure_soon` scene event fires when a bus is this close (minutes).
  alert_minutes: 5,
  // A `departure_delayed` scene event fires from this delay on (minutes).
  delay_threshold: 5,
  // Seconds between two reads of the real-time feeds.
  refresh_interval: 60,
};

const LIMITS = {
  alert_minutes: [1, 60],
  delay_threshold: [1, 60],
  refresh_interval: [30, 600],
};

/** Split a comma (or semicolon, or space) separated list, without duplicates. */
export function parseList(value) {
  const items = String(value ?? '')
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(items)];
}

function boundedNumber(key, raw) {
  const [min, max] = LIMITS[key];
  const value = Number(raw ?? DEFAULT_CONFIG[key]);
  if (!Number.isFinite(value)) return DEFAULT_CONFIG[key];
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    stops: String(raw.stops ?? DEFAULT_CONFIG.stops),
    lines: String(raw.lines ?? DEFAULT_CONFIG.lines),
    alert_minutes: boundedNumber('alert_minutes', raw.alert_minutes),
    delay_threshold: boundedNumber('delay_threshold', raw.delay_threshold),
    refresh_interval: boundedNumber('refresh_interval', raw.refresh_interval),
    // Parsed once here, read everywhere.
    stopCodes: parseList(raw.stops),
    lineFilter: parseList(raw.lines),
  };
}
