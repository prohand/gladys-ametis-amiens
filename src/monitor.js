// -----------------------------------------------------------------------------
// Refresh loop.
//
// One timer, at the user's interval, reads the Ametis feeds ONCE for every
// followed stop (rather than one request per device and per Gladys poll),
// then:
//   - re-publishes the devices when the followed stops changed;
//   - publishes the states that changed (publishChangedStates);
//   - fires the scene triggers: a bus approaching, delayed, cancelled, a new
//     traffic alert — one event per transition, never one per refresh;
//   - nudges the dashboard widget.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { buildDiscoveredDevices, buildStates } from './devices/index.js';
import { stopIds } from './devices/stop.js';
import { delayMinutes, departureKey, minutesUntil, runningDepartures } from './departures.js';
import { formatClock, localize } from './i18n.js';

const logger = createLogger({ name: 'monitor' });

// Keys of the manifest `scene_triggers`: forever, scenes store them.
export const SCENE_TRIGGERS = {
  DEPARTURE_SOON: 'departure_soon',
  DEPARTURE_DELAYED: 'departure_delayed',
  DEPARTURE_CANCELLED: 'departure_cancelled',
  TRAFFIC_ALERT: 'traffic_alert',
};

// The core admits 300 events per minute per integration: stay far below.
const MAX_EVENTS_PER_REFRESH = 60;
// A stable value is re-sent once that old, so Gladys keeps it recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

export class Monitor {
  /**
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
   * @param {import('./ametis.js').AmetisClient} client
   * @param {{ onRefreshed?: () => void }} [hooks]
   */
  constructor(gladys, client, { onRefreshed } = {}) {
    this.gladys = gladys;
    this.client = client;
    this.onRefreshed = onRefreshed ?? (() => {});
    this.config = null;
    this.snapshot = null;
    this.timer = null;
    this.running = null;
    this.publishedSignature = null;
    this.connected = null;
    this.fired = {
      [SCENE_TRIGGERS.DEPARTURE_SOON]: new Set(),
      [SCENE_TRIGGERS.DEPARTURE_DELAYED]: new Set(),
      [SCENE_TRIGGERS.DEPARTURE_CANCELLED]: new Set(),
    };
    // null until the first read: the alerts already active when the
    // integration starts are not news, they fire no event.
    this.knownAlerts = null;
  }

  setConfig(config) {
    this.config = config;
  }

  /** Start (or restart, after a config change) the timer. */
  start(config) {
    this.stop();
    this.setConfig(config);
    this.timer = setInterval(() => {
      this.refresh().catch(() => {}); // already logged and reported
    }, config.refresh_interval * 1000);
    return this.refresh().catch(() => {});
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Read the feeds and publish everything. Concurrent calls share one read.
   * @param {{ fireEvents?: boolean }} [options] `false` when a scene action
   *   asked for it: an action never fires an event (a scene bound to it would
   *   loop). The next timed refresh fires what is due.
   */
  refresh({ fireEvents = true } = {}) {
    if (!this.config) {
      // Not connected yet: the configuration arrives with the connection.
      return Promise.reject(new Error('The integration is not configured yet'));
    }
    if (!this.running) {
      this.running = this.doRefresh({ fireEvents }).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  async doRefresh({ fireEvents }) {
    let snapshot;
    try {
      snapshot = await this.client.snapshot(this.config);
    } catch (err) {
      logger.error(`Refresh failed: ${err.message}`);
      await this.reportConnection(false);
      throw err;
    }
    this.snapshot = snapshot;
    await this.publishDevicesIfChanged(snapshot.stops);
    await this.gladys.publishChangedStates(buildStates(this.gladys, snapshot), {
      heartbeat: STATE_HEARTBEAT_MS,
    });
    if (fireEvents) {
      await this.fireSceneEvents(snapshot);
    }
    await this.reportConnection(true, snapshot);
    this.onRefreshed(snapshot);
    return snapshot;
  }

  /** Re-publish the devices when the followed stops (or their names) changed. */
  async publishDevicesIfChanged(stops) {
    const signature = stops.map((stop) => `${stop.id}=${stop.name}`).join('|');
    if (signature === this.publishedSignature) return;
    await this.gladys.publishDiscoveredDevices(buildDiscoveredDevices(this.gladys, stops));
    this.publishedSignature = signature;
  }

  /** Forget what was published, so the next refresh publishes it all again. */
  resetPublication() {
    this.publishedSignature = null;
    this.gladys.forgetPublishedStates();
  }

  async reportConnection(connected, snapshot) {
    const unknown = snapshot?.unknownStops ?? [];
    const key = `${connected}|${unknown.join(',')}`;
    if (key === this.connected) return;
    this.connected = key;
    let message;
    if (!connected) message = localize('unreachable');
    else if (unknown.length) message = localize('unknown_stops', { codes: unknown.join(', ') });
    await this.gladys.setConnectionStatus(connected, message).catch((err) => {
      logger.warn(`Connection status not reported: ${err.message}`);
    });
  }

  /** The scene events due since the previous refresh. */
  collectSceneEvents(snapshot) {
    const { alert_minutes: alertMinutes, delay_threshold: delayThreshold } = this.config;
    const now = snapshot.updatedAt;
    const events = [];
    const seen = new Set();

    for (const stop of snapshot.stops) {
      const device = stopIds(this.gladys, stop.id).device;
      for (const departure of snapshot.departures.get(stop.id) ?? []) {
        const key = departureKey(stop.id, departure);
        seen.add(key);
        const data = {
          device,
          stop_name: stop.name,
          line: departure.line,
          destination: departure.destination,
        };
        const departureTime = formatClock(departure.expectedAt, snapshot.timezone);
        const scheduledTime = formatClock(departure.scheduledAt, snapshot.timezone);
        const due = (trigger, condition, extra = {}) => {
          if (!condition || this.fired[trigger].has(key)) return;
          this.fired[trigger].add(key);
          events.push({ key: trigger, data: { ...data, ...extra } });
        };
        due(SCENE_TRIGGERS.DEPARTURE_CANCELLED, departure.canceled, {
          scheduled_time: scheduledTime,
        });
        if (departure.canceled) continue;
        due(
          SCENE_TRIGGERS.DEPARTURE_DELAYED,
          departure.realtime && delayMinutes(departure) >= delayThreshold,
          {
            delay_minutes: delayMinutes(departure),
            departure_time: departureTime,
            scheduled_time: scheduledTime,
          },
        );
        due(SCENE_TRIGGERS.DEPARTURE_SOON, minutesUntil(departure, now) <= alertMinutes, {
          minutes: minutesUntil(departure, now),
          departure_time: departureTime,
          delay_minutes: delayMinutes(departure),
        });
      }
    }
    // Keep the memory bounded: a departure gone from the list is done.
    for (const keys of Object.values(this.fired)) {
      for (const key of keys) if (!seen.has(key)) keys.delete(key);
    }

    const alertIds = new Set(snapshot.alerts.map((alert) => alert.id));
    if (this.knownAlerts !== null) {
      for (const alert of snapshot.alerts) {
        if (this.knownAlerts.has(alert.id)) continue;
        const data = {
          title: alert.title.slice(0, 1000),
          description: alert.description.slice(0, 1000),
          lines: alert.lines.join(', '),
          effect: alert.effect,
        };
        // One event per line, so a scene filtering on its line catches it;
        // a network-wide alert carries no line.
        const lines = alert.lines.length ? alert.lines : [null];
        for (const line of lines) {
          events.push({ key: SCENE_TRIGGERS.TRAFFIC_ALERT, data: { ...data, line } });
        }
      }
    }
    this.knownAlerts = alertIds;
    return events;
  }

  async fireSceneEvents(snapshot) {
    const events = this.collectSceneEvents(snapshot);
    if (events.length > MAX_EVENTS_PER_REFRESH) {
      logger.warn(
        `${events.length} scene events due, only the first ${MAX_EVENTS_PER_REFRESH} sent`,
      );
    }
    for (const { key, data } of events.slice(0, MAX_EVENTS_PER_REFRESH)) {
      try {
        await this.gladys.publishSceneEvent(key, data);
      } catch (err) {
        logger.warn(`Scene event ${key} refused: ${err.message}`);
      }
    }
  }

  /** The followed stop behind a device, with its departures. */
  stopOf(deviceExternalId) {
    const stop = this.snapshot?.stops.find(
      (candidate) => stopIds(this.gladys, candidate.id).device === deviceExternalId,
    );
    if (!stop) return undefined;
    return { stop, departures: this.snapshot.departures.get(stop.id) ?? [] };
  }

  /** The current snapshot, read again when older than the refresh interval. */
  async freshSnapshot() {
    const maxAge = this.config.refresh_interval * 1000;
    if (!this.snapshot || this.client.now() - this.snapshot.updatedAt > maxAge) {
      await this.refresh({ fireEvents: false });
    }
    return this.snapshot;
  }

  /** Number of departures still running across the followed stops. */
  runningCount() {
    if (!this.snapshot) return 0;
    return [...this.snapshot.departures.values()].reduce(
      (sum, list) => sum + runningDepartures(list).length,
      0,
    );
  }
}
