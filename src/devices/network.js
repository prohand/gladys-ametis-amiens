// -----------------------------------------------------------------------------
// Device type: NETWORK
// The Ametis network itself: how many traffic alerts are active, and the
// title of the latest one. Its state drives the standard "device state"
// scene trigger (e.g. "alerts > 0"); each NEW alert also fires the
// `traffic_alert` scene trigger, with its text and lines (src/monitor.js).
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';
import { NO_VALUE_TEXT } from './stop.js';

export const NETWORK_DEVICE_TYPE = 'network';

// The network's identifier on transport.data.gouv.fr (dataset "ametis").
const NETWORK_PLATFORM_ID = 'ametis';

export const NETWORK_FEATURES = {
  ALERTS: 'alerts',
  LATEST_ALERT: 'latest_alert',
};

export function networkIds(gladys) {
  return gladys.externalIds(NETWORK_DEVICE_TYPE, NETWORK_PLATFORM_ID);
}

export function buildNetworkDevice(gladys) {
  const ids = networkIds(gladys);
  return {
    name: 'Ametis network',
    external_id: ids.device,
    should_poll: false,
    features: [
      {
        name: 'Active traffic alerts',
        external_id: ids.feature(NETWORK_FEATURES.ALERTS),
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        min: 0,
        max: 100,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Latest traffic alert',
        external_id: ids.feature(NETWORK_FEATURES.LATEST_ALERT),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
    ],
  };
}

/** One line of text for an alert: "N1, N2: title". */
export function alertText(alert) {
  const title = alert.title || alert.description || alert.id;
  return alert.lines.length ? `${alert.lines.join(', ')} : ${title}` : title;
}

export function networkStates(gladys, alerts) {
  const ids = networkIds(gladys);
  const latest = alerts.at(-1);
  return [
    { device_feature_external_id: ids.feature(NETWORK_FEATURES.ALERTS), state: alerts.length },
    {
      device_feature_external_id: ids.feature(NETWORK_FEATURES.LATEST_ALERT),
      text: latest ? alertText(latest).slice(0, 1000) : NO_VALUE_TEXT,
    },
  ];
}
