// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by index.js with
// `gladys.onSceneAction(key, ...)`. The scene TRIGGERS are fired by the
// refresh loop (src/monitor.js).
//
// `fields` arrive resolved and validated by the core; a handler resolves the
// declared `outputs` (scalars). An action never fires a scene event: a scene
// bound to that event would loop through the integration.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { delayMinutes, minutesUntil, runningDepartures } from './departures.js';
import { formatClock, pickLanguage, translate } from './i18n.js';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  // Read the Ametis feeds now, without waiting for the next refresh.
  async refresh(gladys, { monitor }) {
    logger.info('Scene action refresh');
    const snapshot = await monitor.refresh({ fireEvents: false });
    return { departures: monitor.runningCount(), alerts: snapshot.alerts.length };
  },

  // The next bus at a stop (optionally on one line), ready for a message or
  // a text-to-speech announcement.
  async next_departure(gladys, { fields, monitor }) {
    logger.info(`Scene action next_departure <- ${fields.device}`);
    const snapshot = await monitor.freshSnapshot();
    const followed = monitor.stopOf(fields.device);
    const language = pickLanguage(fields.language);
    if (!followed) {
      throw new Error(translate('en', 'stop_not_followed'));
    }
    const wanted = fields.line ? String(fields.line).toLowerCase() : null;
    const next = runningDepartures(followed.departures).find(
      (departure) => !wanted || departure.line.toLowerCase() === wanted,
    );
    if (!next) {
      return {
        found: false,
        line: '',
        destination: '',
        minutes: -1,
        delay_minutes: 0,
        departure_time: '',
        realtime: false,
        summary: translate(language, 'no_departure'),
      };
    }
    const minutes = minutesUntil(next, snapshot.updatedAt);
    const time = formatClock(next.expectedAt, snapshot.timezone);
    return {
      found: true,
      line: next.line,
      destination: next.destination,
      minutes,
      delay_minutes: delayMinutes(next),
      departure_time: time,
      realtime: next.realtime,
      summary: translate(language, 'departure_summary', {
        line: next.line,
        destination: next.destination,
        minutes,
        time,
      }),
    };
  },
};
