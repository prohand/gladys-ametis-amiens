// -----------------------------------------------------------------------------
// Device type: STOP
// One device per followed stop (a stop is one platform, so one direction):
// minutes until the next bus, its line and destination, its delay, the bus
// after it, and a short list of the next departures. Read-only sensors,
// refreshed by the monitor (src/monitor.js) at the user's interval.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { delayMinutes, minutesUntil, runningDepartures } from '../departures.js';

export const STOP_DEVICE_TYPE = 'stop';

// Feature keys are forever: Gladys keys the history and the scenes on them.
export const STOP_FEATURES = {
  NEXT_DEPARTURE: 'next_departure',
  NEXT_LINE: 'next_line',
  NEXT_DELAY: 'next_delay',
  FOLLOWING_DEPARTURE: 'following_departure',
  DEPARTURES: 'departures',
};

// The longest wait a minute feature shows: the timetable horizon.
const MAX_MINUTES = 24 * 60;

// Text shown when there is nothing to show (language-neutral on purpose: a
// device state has a single text, whatever the user's language).
export const NO_VALUE_TEXT = '—';

/** External ids of a stop device; the platform id is the GTFS stop id. */
export function stopIds(gladys, stopId) {
  return gladys.externalIds(STOP_DEVICE_TYPE, stopId);
}

function minutesFeature(name, externalId, min, max) {
  return {
    name,
    external_id: externalId,
    category: DEVICE_FEATURE_CATEGORIES.DURATION,
    type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
    unit: DEVICE_FEATURE_UNITS.MINUTES,
    min,
    max,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  };
}

function textFeature(name, externalId) {
  return {
    name,
    external_id: externalId,
    category: DEVICE_FEATURE_CATEGORIES.TEXT,
    type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
    min: 0,
    max: 0,
    read_only: true,
    has_feedback: false,
    keep_history: false,
  };
}

/**
 * Discovery payload of a stop.
 * @param {{ id: string, code: string, name: string }} stop
 */
export function buildStopDevice(gladys, stop) {
  const ids = stopIds(gladys, stop.id);
  const label = stop.name === stop.code ? stop.code : `${stop.name} (${stop.code})`;
  return {
    name: `Ametis ${label}`,
    external_id: ids.device,
    // Kept up to date by the monitor's own timer: no Gladys polling.
    should_poll: false,
    params: [{ name: 'stop_code', value: stop.code }],
    features: [
      minutesFeature('Next departure', ids.feature(STOP_FEATURES.NEXT_DEPARTURE), 0, MAX_MINUTES),
      textFeature('Next line', ids.feature(STOP_FEATURES.NEXT_LINE)),
      minutesFeature(
        'Delay of the next departure',
        ids.feature(STOP_FEATURES.NEXT_DELAY),
        -60,
        180,
      ),
      minutesFeature(
        'Following departure',
        ids.feature(STOP_FEATURES.FOLLOWING_DEPARTURE),
        0,
        MAX_MINUTES,
      ),
      textFeature('Next departures', ids.feature(STOP_FEATURES.DEPARTURES)),
    ],
  };
}

/** "N1 → ETOUVIE" */
export function lineLabel(departure) {
  return departure.destination ? `${departure.line} → ${departure.destination}` : departure.line;
}

/**
 * States of a stop device, in the `publishStates` format. A minute feature
 * keeps its last value when no bus runs in the next 24 hours: its text
 * features say so.
 */
export function stopStates(gladys, stop, departures, now) {
  const ids = stopIds(gladys, stop.id);
  const running = runningDepartures(departures);
  const [next, following] = running;
  const states = [
    {
      device_feature_external_id: ids.feature(STOP_FEATURES.NEXT_LINE),
      text: next ? lineLabel(next) : NO_VALUE_TEXT,
    },
    {
      device_feature_external_id: ids.feature(STOP_FEATURES.DEPARTURES),
      text: running.length
        ? running
            .slice(0, 3)
            .map((d) => `${lineLabel(d)} ${minutesUntil(d, now)} min`)
            .join(' · ')
        : NO_VALUE_TEXT,
    },
  ];
  if (next) {
    states.push(
      {
        device_feature_external_id: ids.feature(STOP_FEATURES.NEXT_DEPARTURE),
        state: Math.min(MAX_MINUTES, minutesUntil(next, now)),
      },
      {
        device_feature_external_id: ids.feature(STOP_FEATURES.NEXT_DELAY),
        state: Math.max(-60, Math.min(180, delayMinutes(next))),
      },
    );
  }
  if (following) {
    states.push({
      device_feature_external_id: ids.feature(STOP_FEATURES.FOLLOWING_DEPARTURE),
      state: Math.min(MAX_MINUTES, minutesUntil(following, now)),
    });
  }
  return states;
}
