// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`): the next departures, of one stop
// (the `stop` setting) or of every followed stop. Registered by index.js with
// `gladys.onWidgetGet` / `gladys.onWidgetAction`; the refresh loop nudges it
// after every read of the feeds (requestWidgetRefresh).
//
// The content uses the core vocabulary only (validateWidgetContent in the
// tests), localized with the `language` the core hands over.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { delayMinutes, minutesUntil, runningDepartures } from './departures.js';
import { STOP_FEATURES, stopIds } from './devices/stop.js';
import { alertText } from './devices/network.js';
import { formatClock, localize, pickLanguage, translate } from './i18n.js';

const logger = createLogger({ name: 'widgets' });

export const NEXT_DEPARTURES_WIDGET = 'next_departures';

const ACTIONS = { REFRESH: 'refresh' };

// The card-list budget of the core: 8 rows in `list` display.
const MAX_ROWS = 8;

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function badgeOf(departure, now, language, delayThreshold) {
  if (departure.canceled) {
    return { text: translate(language, 'canceled'), color: WIDGET_COLORS.DANGER };
  }
  const minutes = minutesUntil(departure, now);
  const text =
    minutes === 0 ? translate(language, 'now') : translate(language, 'minutes', { n: minutes });
  let color = WIDGET_COLORS.NEUTRAL;
  if (departure.realtime) {
    color =
      delayMinutes(departure) >= delayThreshold ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS;
  }
  return { text: truncate(text, 16), color };
}

function subtitleOf(departure, stopName, language, timezone) {
  const parts = [];
  if (stopName) parts.push(stopName);
  parts.push(formatClock(departure.expectedAt, timezone));
  if (departure.canceled) {
    parts.push(
      translate(language, 'scheduled_at', { time: formatClock(departure.scheduledAt, timezone) }),
    );
  } else if (!departure.realtime) {
    parts.push(translate(language, 'scheduled'));
  } else {
    const delay = delayMinutes(departure);
    if (delay > 0) parts.push(translate(language, 'late', { n: delay }));
    else if (delay < 0) parts.push(translate(language, 'early', { n: -delay }));
    else parts.push(translate(language, 'on_time'));
  }
  return parts.join(' · ');
}

/**
 * Widget content from the refresh loop's current snapshot.
 */
export function buildNextDeparturesContent(gladys, { snapshot, config, settings = {}, language }) {
  const lang = pickLanguage(language);
  if (!config.stopCodes.length) {
    return { ttl_seconds: 300, components: [{ type: 'text', text: localize('no_stop') }] };
  }
  if (!snapshot) {
    return { ttl_seconds: 30, components: [{ type: 'text', text: localize('waiting') }] };
  }
  const now = snapshot.updatedAt;
  const selected = settings.stop
    ? snapshot.stops.filter((stop) => stopIds(gladys, stop.id).device === settings.stop)
    : snapshot.stops;
  const single = selected.length === 1;

  const rows = selected
    .flatMap((stop) =>
      (snapshot.departures.get(stop.id) ?? []).map((departure) => ({ stop, departure })),
    )
    .sort((a, b) => a.departure.expectedAt - b.departure.expectedAt)
    .slice(0, MAX_ROWS);

  const components = [
    {
      type: 'text',
      variant: 'heading',
      text: truncate(single ? selected[0].name : translate(lang, 'next_departures'), 40),
    },
  ];

  // A single stop: the live tile follows the device state, no nudge needed.
  if (single) {
    components.push({
      type: 'value',
      label: translate(lang, 'next_bus'),
      icon: 'clock',
      device_feature: stopIds(gladys, selected[0].id).feature(STOP_FEATURES.NEXT_DEPARTURE),
    });
  } else {
    const next = runningDepartures(rows.map((row) => row.departure))[0];
    if (next) {
      components.push({
        type: 'value',
        label: translate(lang, 'next_bus'),
        icon: 'clock',
        value: minutesUntil(next, now),
        unit: 'min',
      });
    }
  }

  if (rows.length) {
    components.push({
      type: 'card-list',
      display: 'list',
      items: rows.map(({ stop, departure }) => ({
        title: truncate(
          departure.destination ? `${departure.line} → ${departure.destination}` : departure.line,
          60,
        ),
        subtitle: subtitleOf(departure, single ? null : stop.name, lang, snapshot.timezone),
        badge: badgeOf(departure, now, lang, config.delay_threshold),
      })),
    });
  } else {
    components.push({ type: 'text', text: translate(lang, 'no_departure') });
  }

  components.push({
    type: 'status',
    items: [
      {
        label: translate(lang, 'alerts'),
        icon: 'alert-triangle',
        value: snapshot.alerts.length
          ? truncate(alertText(snapshot.alerts.at(-1)), 40)
          : translate(lang, 'no_alert'),
        color: snapshot.alerts.length ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
      },
      {
        label: translate(lang, 'updated'),
        icon: snapshot.realtimeAvailable ? 'radio' : 'calendar',
        value: `${formatClock(now, snapshot.timezone)} · ${translate(
          lang,
          snapshot.realtimeAvailable ? 'realtime' : 'scheduled',
        )}`,
        color: snapshot.realtimeAvailable ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
      },
    ],
  });

  components.push({
    type: 'button',
    label: translate(lang, 'refresh'),
    icon: 'refresh-cw',
    style: 'secondary',
    action: { key: ACTIONS.REFRESH },
  });

  return { ttl_seconds: Math.max(30, config.refresh_interval), components };
}

export const WIDGETS = {
  [NEXT_DEPARTURES_WIDGET]: {
    async get(gladys, { settings, language, monitor, config }) {
      logger.debug(`onWidgetGet <- ${NEXT_DEPARTURES_WIDGET}`);
      return buildNextDeparturesContent(gladys, {
        snapshot: monitor.snapshot,
        config,
        settings,
        language,
      });
    },

    async action(gladys, { actionKey, monitor }) {
      logger.info(`onWidgetAction <- ${NEXT_DEPARTURES_WIDGET}.${actionKey}`);
      if (actionKey === ACTIONS.REFRESH) {
        await monitor.refresh({ fireEvents: false });
        return localize('refreshed');
      }
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/** Ask the core to re-pull every widget now (rate-limited core-side). */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
