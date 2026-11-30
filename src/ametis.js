// -----------------------------------------------------------------------------
// Ametis open data client.
//
// The Amiens Métropole network publishes, under the Licence Ouverte 2.0 on
// transport.data.gouv.fr (dataset "ametis"):
//   - the timetable, as a GTFS archive (updated every few weeks);
//   - the real-time trip updates and service alerts, as GTFS-Realtime feeds.
// No account, no API key. The timetable is downloaded once a day and cached
// under /data (the only writable volume) so a restart does not download it
// again; the real-time feeds are read at every refresh.
// -----------------------------------------------------------------------------

import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';
import { decodeFeedMessage, pickTranslation } from './gtfsRealtime.js';
import {
  destinationsByStop,
  foldText,
  parseGtfs,
  routesByStop,
  DEFAULT_TIMEZONE,
} from './gtfsStatic.js';
import { buildDepartures, indexTripUpdates } from './departures.js';

const logger = createLogger({ name: 'ametis' });

export const AMETIS_SOURCES = {
  // "GTFS - pour être utilisé avec le GTFS-RT": the stable data.gouv.fr link
  // redirects to the latest archive.
  timetable: 'https://www.data.gouv.fr/api/1/datasets/r/5bc8b7dc-0d4e-48e7-b2ec-eccfe3702c19',
  tripUpdates: 'https://proxy.transport.data.gouv.fr/resource/ametis-amiens-gtfs-rt-trip-update',
  alerts: 'https://proxy.transport.data.gouv.fr/resource/ametis-amiens-gtfs-rt-alerts',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_FILE = 'ametis-gtfs.zip';
const MAX_DEPARTURES = 10;

// GTFS-RT Alert.Effect, as the slugs exposed to the scenes.
const ALERT_EFFECTS = {
  1: 'no_service',
  2: 'reduced_service',
  3: 'significant_delays',
  4: 'detour',
  5: 'additional_service',
  6: 'modified_service',
  7: 'other',
  8: 'unknown',
  9: 'stop_moved',
  10: 'no_effect',
  11: 'accessibility_issue',
};

/**
 * Active alerts of a decoded alerts feed, with the line short names.
 */
export function activeAlerts(feed, now, timetable) {
  const alerts = [];
  for (const entity of feed?.entities ?? []) {
    const alert = entity.alert;
    if (entity.isDeleted || !alert) continue;
    const active =
      alert.activePeriods.length === 0 ||
      alert.activePeriods.some(
        ({ start, end }) => (start ?? 0) * 1000 <= now && (!end || end * 1000 >= now),
      );
    if (!active) continue;
    const routeIds = [
      ...new Set(alert.informedEntities.map((e) => e.routeId ?? e.trip?.routeId)),
    ].filter(Boolean);
    alerts.push({
      id: entity.id,
      title: pickTranslation(alert.headerText),
      description: pickTranslation(alert.descriptionText),
      routeIds,
      lines: routeIds.map((id) => timetable?.routes.get(id)?.shortName ?? id),
      stopIds: [...new Set(alert.informedEntities.map((e) => e.stopId).filter(Boolean))],
      effect: ALERT_EFFECTS[alert.effect] ?? 'unknown',
    });
  }
  return alerts;
}

export class AmetisClient {
  /**
   * @param {object} [options]
   * @param {typeof fetch} [options.fetch] injected in the tests (no network there)
   * @param {string|null} [options.dataDir] where the timetable is cached, null for none
   * @param {() => number} [options.now]
   * @param {number} [options.timeoutMs]
   */
  constructor({
    fetch = globalThis.fetch,
    dataDir = '/data',
    now = Date.now,
    timeoutMs = 30000,
  } = {}) {
    this.fetch = fetch;
    this.dataDir = dataDir;
    this.now = now;
    this.timeoutMs = timeoutMs;
    this.zip = null;
    this.zipFetchedAt = 0;
    this.base = null; // stops, lines, trips — no stop times
    this.timetable = null;
    this.timetableKey = '';
    this.alerts = [];
  }

  async download(url) {
    const response = await this.fetch(url, {
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: { 'user-agent': 'gladys-ametis-amiens' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} on ${new URL(url).hostname}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  get cachePath() {
    return this.dataDir ? join(this.dataDir, CACHE_FILE) : null;
  }

  async readCache({ maxAgeMs = Infinity } = {}) {
    if (!this.cachePath) return false;
    try {
      const { mtimeMs } = await stat(this.cachePath);
      if (this.now() - mtimeMs > maxAgeMs) return false;
      this.zip = await readFile(this.cachePath);
      this.zipFetchedAt = mtimeMs;
      this.base = null;
      return true;
    } catch {
      return false;
    }
  }

  /** The GTFS archive, downloaded at most once a day. */
  async getTimetableArchive({ force = false } = {}) {
    if (!force && this.zip && this.now() - this.zipFetchedAt < DAY_MS) return this.zip;
    if (!force && !this.zip && (await this.readCache({ maxAgeMs: DAY_MS }))) return this.zip;
    try {
      const zip = await this.download(AMETIS_SOURCES.timetable);
      parseGtfs(zip); // refuse a broken archive before replacing a good one
      this.zip = zip;
      this.zipFetchedAt = this.now();
      this.base = null;
      logger.info(`Timetable downloaded (${Math.round(zip.length / 1024)} KB)`);
      if (this.cachePath) {
        await writeFile(this.cachePath, zip).catch((err) =>
          logger.warn(`Timetable not cached: ${err.message}`),
        );
      }
    } catch (err) {
      // A stale timetable is better than none: keep it for another day.
      if (this.zip || (await this.readCache())) {
        logger.warn(`Timetable download failed, keeping the previous one: ${err.message}`);
        this.zipFetchedAt = this.now();
      } else {
        throw err;
      }
    }
    return this.zip;
  }

  /** Stops, lines and trips (no stop times). */
  async getBase() {
    const zip = await this.getTimetableArchive();
    if (!this.base || this.base.zip !== zip) {
      this.base = { zip, timetable: parseGtfs(zip) };
    }
    return this.base.timetable;
  }

  /** Map stop codes typed by the user to GTFS stop ids. */
  resolveStops(base, codes) {
    const byCode = new Map([...base.stops.values()].map((stop) => [stop.code, stop]));
    const stops = [];
    const unknown = [];
    for (const code of codes) {
      const stop = base.stops.get(code) ?? byCode.get(code);
      if (stop) stops.push(stop);
      else unknown.push(code);
    }
    return { stops, unknown };
  }

  /** The timetable with the stop times of the given stops. */
  async getTimetable(stopIds) {
    const zip = await this.getTimetableArchive();
    const key = `${this.zipFetchedAt}|${[...stopIds].sort().join(',')}`;
    if (!this.timetable || this.timetableKey !== key) {
      this.timetable = parseGtfs(zip, { stopIds });
      this.timetableKey = key;
    }
    return this.timetable;
  }

  /** Read both real-time feeds; the alerts are optional, the trips are not. */
  async fetchRealtime(timetable) {
    const [trips, alerts] = await Promise.allSettled([
      this.download(AMETIS_SOURCES.tripUpdates),
      this.download(AMETIS_SOURCES.alerts),
    ]);
    if (alerts.status === 'fulfilled') {
      try {
        this.alerts = activeAlerts(decodeFeedMessage(alerts.value), this.now(), timetable);
      } catch (err) {
        logger.warn(`Alerts feed unreadable: ${err.message}`);
      }
    } else {
      logger.warn(`Alerts feed unreachable: ${alerts.reason.message}`);
    }
    if (trips.status === 'rejected') throw trips.reason;
    const feed = decodeFeedMessage(trips.value);
    return { tripUpdates: indexTripUpdates(feed), feedTimestamp: feed.header.timestamp };
  }

  /**
   * Everything the integration shows, for the followed stops.
   * @param {ReturnType<import('./config.js').normalizeConfig>} config
   */
  async snapshot(config) {
    const now = this.now();
    let timetable = null;
    let stops;
    let unknownStops = [];
    let timetableError = null;
    try {
      const resolved = this.resolveStops(await this.getBase(), config.stopCodes);
      stops = resolved.stops;
      unknownStops = resolved.unknown;
      timetable = await this.getTimetable(stops.map((stop) => stop.id));
    } catch (err) {
      timetableError = err;
      logger.warn(`Timetable unavailable, real time only: ${err.message}`);
      timetable = this.timetable;
      stops = config.stopCodes.map(
        (code) => timetable?.stops.get(code) ?? { id: code, code, name: code },
      );
    }

    let realtime = { tripUpdates: new Map(), feedTimestamp: undefined };
    let realtimeError = null;
    try {
      realtime = await this.fetchRealtime(timetable);
    } catch (err) {
      realtimeError = err;
      logger.warn(`Real-time feed unavailable, timetable only: ${err.message}`);
    }
    if (timetableError && realtimeError) {
      throw new Error(`Ametis data unreachable: ${realtimeError.message}`);
    }

    const departures = new Map();
    for (const stop of stops) {
      departures.set(
        stop.id,
        buildDepartures({
          stopId: stop.id,
          timetable,
          tripUpdates: realtime.tripUpdates,
          now,
          lines: config.lineFilter,
          limit: MAX_DEPARTURES,
        }),
      );
    }
    return {
      updatedAt: now,
      timezone: timetable?.timezone ?? DEFAULT_TIMEZONE,
      stops,
      unknownStops,
      departures,
      alerts: this.alerts,
      realtimeTrips: realtime.tripUpdates.size,
      realtimeAvailable: !realtimeError,
      timetableAvailable: !timetableError,
    };
  }

  /**
   * Search stops by name or code, with the lines and destinations they serve.
   * @returns {Promise<{ stop: object, lines: string[], destinations: string[] }[]>}
   */
  async findStops(query) {
    const base = await this.getBase();
    const folded = foldText(query);
    if (!folded) return [];
    const words = folded.split(' ');
    const matches = [...base.stops.values()].filter((stop) => {
      if (stop.code === query.trim() || stop.id === query.trim()) return true;
      const name = foldText(stop.name);
      return words.every((word) => name.includes(word));
    });
    if (matches.length === 0) return [];
    const timetable = parseGtfs(this.zip, { stopIds: matches.map((stop) => stop.id) });
    const routes = routesByStop(timetable);
    const destinations = destinationsByStop(timetable);
    const lineOf = (routeId) => base.routes.get(routeId);
    return matches
      .map((stop) => ({
        stop,
        lines: [...(routes.get(stop.id) ?? [])]
          .map(lineOf)
          .filter(Boolean)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((route) => route.shortName),
        destinations: (destinations.get(stop.id) ?? []).slice(0, 3),
      }))
      .sort(
        (a, b) => a.stop.name.localeCompare(b.stop.name) || a.stop.code.localeCompare(b.stop.code),
      );
  }

  /** Counts for the connection test. */
  async summary() {
    const base = await this.getBase();
    const realtime = await this.fetchRealtime(base);
    return {
      stops: base.stops.size,
      lines: base.routes.size,
      trips: realtime.tripUpdates.size,
      alerts: this.alerts.length,
    };
  }
}
