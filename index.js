// -----------------------------------------------------------------------------
// Entry point of the Ametis Amiens integration for Gladys.
//
// SDK wiring only: the handlers are registered before connect(), the work
// lives in src/ (open data client, refresh loop, devices, scenes, widget).
// The SDK reads GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN and
// GLADYS_INTEGRATION_SELECTOR from the environment the supervisor provides.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './src/config.js';
import { AmetisClient } from './src/ametis.js';
import { Monitor } from './src/monitor.js';
import { ACTIONS } from './src/actions.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();
const client = new AmetisClient({ dataDir: process.env.DATA_DIR ?? '/data' });
const monitor = new Monitor(gladys, client, { onRefreshed: () => refreshWidgets(gladys) });

let config = normalizeConfig();

// --- Discovery: Gladys asks for the list of devices --------------------------
gladys.onScanRequest(async () => {
  logger.info('onScanRequest -> refreshing the followed stops');
  monitor.resetPublication();
  await monitor.refresh({ fireEvents: false });
});

// A device created (or updated) by the user: Gladys dropped the states sent
// before it existed, the SDK forgot them, re-send them now.
gladys.onDeviceCreated(() => monitor.refresh({ fireEvents: false }).catch(() => {}));

// --- Manifest actions: buttons in the Configuration screen -------------------
for (const [key, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(key, (fields) => handler(gladys, { fields, client, monitor, config }));
}

// --- Scene actions -----------------------------------------------------------
for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(key, (fields) => handler(gladys, { fields, monitor, config }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [key, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, monitor, config }));
  gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
    widget.action(gladys, { actionKey, params, settings, monitor, config }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  logger.info('onConfigUpdated -> new configuration received');
  config = normalizeConfig(newConfig);
  // New stops, lines or interval: restart the loop, it re-publishes the
  // devices when the followed stops changed.
  await monitor.start(config);
});

// --- Connection lifecycle ----------------------------------------------------
gladys.on('connected', async () => {
  try {
    config = normalizeConfig(await gladys.getConfig());
    // A reconnection resynchronizes Gladys: publish everything again.
    monitor.resetPublication();
    await monitor.start(config);
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
  }
});

gladys.on('disconnected', () => monitor.stop());

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  monitor.stop();
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the Ametis Amiens integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
