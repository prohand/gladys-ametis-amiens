// -----------------------------------------------------------------------------
// Manifest actions: the buttons of the Configuration screen, registered by
// index.js with `gladys.onAction(key, ...)`. The resolved message (a
// multi-language object) is shown under the button, a thrown error too.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { localize } from './i18n.js';

const logger = createLogger({ name: 'actions' });

// The message is shown under a button: keep it readable.
const MAX_RESULTS = 12;

export const ACTIONS = {
  // Search a stop by name (accents and case ignored) or by code, to fill the
  // "Stops" field without knowing the GTFS codes.
  async find_stop(gladys, { fields, client }) {
    const query = String(fields.query ?? '').trim();
    logger.info(`Action find_stop <- "${query}"`);
    const results = await client.findStops(query);
    if (results.length === 0) {
      return localize('find_none', { query });
    }
    const list = results
      .slice(0, MAX_RESULTS)
      .map(({ stop, lines, destinations }) => {
        const served = lines.length
          ? ` (${lines.join(', ')}${destinations.length ? ` → ${destinations.join(' / ')}` : ''})`
          : '';
        return `${stop.code}: ${stop.name}${served}`;
      })
      .join(' ; ');
    const message = localize('find_result', { list });
    if (results.length > MAX_RESULTS) {
      const more = localize('find_more', { n: results.length - MAX_RESULTS });
      for (const lang of Object.keys(message)) message[lang] += ` ${more[lang]}`;
    }
    return message;
  },

  // Reach the timetable and the real-time feeds, and say what they hold.
  async test_connection(gladys, { client }) {
    logger.info('Action test_connection');
    return localize('connection_ok', await client.summary());
  },
};
