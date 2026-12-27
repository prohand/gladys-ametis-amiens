// -----------------------------------------------------------------------------
// Texts shown by the code (action messages, widget content, scene outputs),
// in the four languages of the manifest. Gladys picks the user's language in a
// multi-language object; where the SDK hands a language over (widgets, the
// `language` field of a scene action), `translate` formats it directly.
// -----------------------------------------------------------------------------

import { dateFormatter } from './dateFormatter.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

const MESSAGES = {
  minutes: { en: '{n} min', fr: '{n} min', de: '{n} Min.', es: '{n} min' },
  now: { en: 'Now', fr: 'À quai', de: 'Jetzt', es: 'Ahora' },
  canceled: { en: 'Cancelled', fr: 'Supprimé', de: 'Entfällt', es: 'Cancelado' },
  on_time: { en: 'On time', fr: "À l'heure", de: 'Pünktlich', es: 'Puntual' },
  late: {
    en: '{n} min late',
    fr: '{n} min de retard',
    de: '{n} Min. Verspätung',
    es: '{n} min de retraso',
  },
  early: {
    en: '{n} min early',
    fr: '{n} min d’avance',
    de: '{n} Min. zu früh',
    es: '{n} min de adelanto',
  },
  realtime: { en: 'Real time', fr: 'Temps réel', de: 'Echtzeit', es: 'Tiempo real' },
  scheduled: { en: 'Timetable', fr: 'Théorique', de: 'Fahrplan', es: 'Teórico' },
  scheduled_at: {
    en: 'Scheduled at {time}',
    fr: 'Prévu à {time}',
    de: 'Planmäßig um {time}',
    es: 'Previsto a las {time}',
  },
  next_departures: {
    en: 'Next departures',
    fr: 'Prochains passages',
    de: 'Nächste Abfahrten',
    es: 'Próximas salidas',
  },
  next_bus: { en: 'Next bus', fr: 'Prochain bus', de: 'Nächster Bus', es: 'Próximo bus' },
  alerts: {
    en: 'Traffic alerts',
    fr: 'Alertes trafic',
    de: 'Verkehrsmeldungen',
    es: 'Alertas de tráfico',
  },
  no_alert: { en: 'None', fr: 'Aucune', de: 'Keine', es: 'Ninguna' },
  updated: { en: 'Updated', fr: 'Mis à jour', de: 'Aktualisiert', es: 'Actualizado' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  refreshed: {
    en: 'Departures refreshed.',
    fr: 'Passages actualisés.',
    de: 'Abfahrten aktualisiert.',
    es: 'Salidas actualizadas.',
  },
  no_departure: {
    en: 'No departure in the next 24 hours.',
    fr: 'Aucun passage dans les prochaines 24 heures.',
    de: 'Keine Abfahrt in den nächsten 24 Stunden.',
    es: 'Ninguna salida en las próximas 24 horas.',
  },
  no_stop: {
    en: 'Enter the codes of the stops to follow in the integration configuration.',
    fr: "Saisissez les codes des arrêts à suivre dans la configuration de l'intégration.",
    de: 'Geben Sie die Codes der zu verfolgenden Haltestellen in der Konfiguration ein.',
    es: 'Introduzca los códigos de las paradas a seguir en la configuración de la integración.',
  },
  waiting: {
    en: 'Waiting for the first data from Ametis…',
    fr: 'En attente des premières données Ametis…',
    de: 'Warten auf die ersten Ametis-Daten…',
    es: 'Esperando los primeros datos de Ametis…',
  },
  departure_summary: {
    en: 'Line {line} to {destination} in {minutes} min ({time})',
    fr: 'Ligne {line} vers {destination} dans {minutes} min ({time})',
    de: 'Linie {line} nach {destination} in {minutes} Min. ({time})',
    es: 'Línea {line} hacia {destination} en {minutes} min ({time})',
  },
  stop_not_followed: {
    en: 'This device is not a followed Ametis stop.',
    fr: "Cet appareil n'est pas un arrêt Ametis suivi.",
    de: 'Dieses Gerät ist keine verfolgte Ametis-Haltestelle.',
    es: 'Este dispositivo no es una parada Ametis seguida.',
  },
  connection_ok: {
    en: 'Ametis open data reached: {stops} stops and {lines} lines in the timetable, {trips} trips in real time, {alerts} active alert(s).',
    fr: 'Données ouvertes Ametis joignables : {stops} arrêts et {lines} lignes au théorique, {trips} courses en temps réel, {alerts} alerte(s) en cours.',
    de: 'Ametis Open Data erreichbar: {stops} Haltestellen und {lines} Linien im Fahrplan, {trips} Fahrten in Echtzeit, {alerts} aktive Meldung(en).',
    es: 'Datos abiertos de Ametis accesibles: {stops} paradas y {lines} líneas en el horario, {trips} viajes en tiempo real, {alerts} alerta(s) activa(s).',
  },
  find_none: {
    en: 'No stop matches "{query}".',
    fr: 'Aucun arrêt ne correspond à « {query} ».',
    de: 'Keine Haltestelle passt zu „{query}“.',
    es: 'Ninguna parada coincide con «{query}».',
  },
  find_result: {
    en: 'Stops found (code: name, lines → destinations): {list}. Copy the codes into the "Stops" field.',
    fr: 'Arrêts trouvés (code : nom, lignes → destinations) : {list}. Copiez les codes dans le champ « Arrêts ».',
    de: 'Gefundene Haltestellen (Code: Name, Linien → Ziele): {list}. Kopieren Sie die Codes in das Feld „Haltestellen“.',
    es: 'Paradas encontradas (código: nombre, líneas → destinos): {list}. Copie los códigos en el campo «Paradas».',
  },
  find_more: {
    en: '(+{n} more, refine the search)',
    fr: '(+{n} autres, précisez la recherche)',
    de: '(+{n} weitere, Suche verfeinern)',
    es: '(+{n} más, precise la búsqueda)',
  },
  unknown_stops: {
    en: 'Unknown stop code(s): {codes}. Use the "Find a stop" action.',
    fr: "Code(s) d'arrêt inconnu(s) : {codes}. Utilisez l'action « Trouver un arrêt ».",
    de: 'Unbekannte(r) Haltestellencode(s): {codes}. Nutzen Sie die Aktion „Haltestelle suchen“.',
    es: 'Código(s) de parada desconocido(s): {codes}. Use la acción «Buscar una parada».',
  },
  unreachable: {
    en: 'Ametis data unreachable, check the integration logs.',
    fr: "Données Ametis injoignables, consultez les logs de l'intégration.",
    de: 'Ametis-Daten nicht erreichbar, prüfen Sie die Protokolle der Integration.',
    es: 'Datos de Ametis inaccesibles, consulte los registros de la integración.',
  },
};

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** A message in the four languages: `{ en, fr, de, es }`. */
export function localize(key, vars = {}) {
  const message = MESSAGES[key];
  if (!message) throw new Error(`Unknown message: ${key}`);
  return Object.fromEntries(LANGUAGES.map((lang) => [lang, fill(message[lang], vars)]));
}

/** A message in one language (English when the language is not supported). */
export function translate(language, key, vars = {}) {
  const message = MESSAGES[key];
  if (!message) throw new Error(`Unknown message: ${key}`);
  const lang = LANGUAGES.includes(language) ? language : 'en';
  return fill(message[lang], vars);
}

/** Pick a supported language from a Gladys language code ('fr', 'fr-FR'…). */
export function pickLanguage(language) {
  const short = String(language ?? '')
    .slice(0, 2)
    .toLowerCase();
  return LANGUAGES.includes(short) ? short : 'en';
}

/** `HH:MM` of an instant in the network time zone. */
export function formatClock(epochMs, timeZone = 'Europe/Paris') {
  return dateFormatter('fr-FR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}
