// -----------------------------------------------------------------------------
// Test fixtures: a tiny Ametis-like GTFS archive and GTFS-Realtime feeds,
// built in memory (the tests never touch the network), plus a fake `fetch`
// serving them at the real Ametis URLs.
// -----------------------------------------------------------------------------

import { deflateRawSync } from 'node:zlib';
import { AMETIS_SOURCES } from '../../src/ametis.js';

// Monday 30 November 2026, 07:55 in Amiens (UTC+1).
export const NOW = Date.parse('2026-11-30T07:55:00+01:00');

/** Epoch seconds of a wall-clock time on the fixture day, in Amiens. */
export const at = (hhmm, day = '2026-11-30') => Date.parse(`${day}T${hhmm}:00+01:00`) / 1000;

// --- ZIP writer --------------------------------------------------------------

export function buildZip(files, { folder = '' } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const fullName = Buffer.from(folder + name, 'utf8');
    const data = deflateRawSync(Buffer.from(text, 'utf8'));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(text), 22);
    local.writeUInt16LE(fullName.length, 26);
    locals.push(local, fullName, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(text), 24);
    central.writeUInt16LE(fullName.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, fullName);
    offset += local.length + fullName.length + data.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// --- GTFS timetable ----------------------------------------------------------

export const GTFS_FILES = {
  'agency.txt':
    'agency_id,agency_name,agency_url,agency_timezone\nKEOL,KEOLIS AMIENS,https://www.ametis.fr,Europe/Paris\n',
  'stops.txt': [
    'stop_id,stop_code,stop_name,stop_lat,stop_lon,wheelchair_boarding',
    '1045,1045,Gare du Nord quai A,49.890537,2.306668,0',
    '128,128,Hôtel de Ville,49.894,2.296,0',
    '900,900,Etouvie,49.91,2.25,0',
    '77,A77,"Saint-Leu, Quai",49.9,2.3,0',
  ].join('\r\n'),
  'routes.txt': [
    'route_id,agency_id,route_short_name,route_long_name,route_type,route_color,route_text_color,route_sort_order',
    'N1,KEOL,N1,Nemo 1 Bleu,3,2880C0,FFFFFF,6',
    '5B,KEOL,5B,LIGNE 5B,3,E87FB0,FFFFFF,52',
  ].join('\n'),
  'trips.txt': [
    'route_id,service_id,trip_id,trip_headsign,trip_short_name,direction_id',
    'N1,WEEK,T1,ETOUVIE,,0',
    'N1,WEEK,T2,ETOUVIE,,0',
    '5B,WEEK,T3,LAENNEC,,1',
    'N1,WEEK,T4,ETOUVIE,,0',
    'N1,SUNDAY,T5,ETOUVIE,,0',
    'N1,WEEK,T6,ETOUVIE,,0',
  ].join('\n'),
  'calendar.txt': [
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
    'WEEK,1,1,1,1,1,1,0,20260101,20271231',
    'SUNDAY,0,0,0,0,0,0,1,20260101,20271231',
  ].join('\n'),
  // The 1st of December is a holiday in this fixture: no WEEK service.
  'calendar_dates.txt': 'service_id,date,exception_type\nWEEK,20261201,2\n',
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type',
    'T1,08:00:00,08:00:00,1045,1,0,0',
    'T1,08:10:00,08:10:00,128,2,0,0',
    'T1,08:20:00,08:20:00,900,3,0,0',
    'T2,08:15:00,08:15:00,1045,1,0,0',
    'T2,08:25:00,08:25:00,128,2,0,0',
    'T2,08:35:00,08:35:00,900,3,0,0',
    'T3,08:05:00,08:05:00,1045,1,0,0',
    'T3,08:30:00,08:30:00,900,2,0,0',
    // After midnight, on Monday's service: Tuesday 00:30.
    'T4,24:30:00,24:30:00,1045,1,0,0',
    'T4,24:40:00,24:40:00,900,2,0,0',
    'T5,08:02:00,08:02:00,1045,1,0,0',
    'T5,08:12:00,08:12:00,900,2,0,0',
    // Ends at 1045: a terminus, never a departure there.
    'T6,07:40:00,07:40:00,128,1,0,0',
    'T6,07:58:00,07:58:00,1045,2,0,0',
  ].join('\n'),
};

export const buildGtfsZip = (options) => buildZip(GTFS_FILES, options);

// --- GTFS-Realtime encoder ---------------------------------------------------

function varint(value) {
  let v = BigInt.asUintN(64, BigInt(value));
  const bytes = [];
  do {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (v > 0n);
  return Buffer.from(bytes);
}

const key = (field, wire) => varint((field << 3) | wire);
const vField = (field, value) =>
  value === undefined ? Buffer.alloc(0) : Buffer.concat([key(field, 0), varint(value)]);
const bField = (field, bytes) =>
  bytes === undefined
    ? Buffer.alloc(0)
    : Buffer.concat([key(field, 2), varint(bytes.length), bytes]);
const sField = (field, text) =>
  text === undefined ? Buffer.alloc(0) : bField(field, Buffer.from(text, 'utf8'));

const tripDescriptor = (t) =>
  Buffer.concat([
    sField(1, t.tripId),
    vField(4, t.scheduleRelationship),
    sField(5, t.routeId),
    vField(6, t.directionId),
  ]);
const stopTimeEvent = (e) =>
  e ? Buffer.concat([vField(1, e.delay), vField(2, e.time)]) : undefined;
const stopTimeUpdate = (u) =>
  Buffer.concat([
    vField(1, u.stopSequence),
    bField(2, stopTimeEvent(u.arrival)),
    bField(3, stopTimeEvent(u.departure)),
    sField(4, u.stopId),
    vField(5, u.scheduleRelationship),
  ]);
const translated = (text) =>
  text === undefined ? undefined : bField(1, Buffer.concat([sField(1, text), sField(2, 'fr')]));

function entity(e) {
  const parts = [sField(1, e.id), vField(2, e.isDeleted ? 1 : undefined)];
  if (e.tripUpdate) {
    const tu = e.tripUpdate;
    parts.push(
      bField(
        3,
        Buffer.concat([
          bField(1, tripDescriptor(tu.trip)),
          ...(tu.stopTimeUpdates ?? []).map((u) => bField(2, stopTimeUpdate(u))),
          vField(5, tu.delay),
        ]),
      ),
    );
  }
  if (e.alert) {
    const a = e.alert;
    parts.push(
      bField(
        5,
        Buffer.concat([
          ...(a.activePeriods ?? []).map((p) =>
            bField(1, Buffer.concat([vField(1, p.start), vField(2, p.end)])),
          ),
          ...(a.routeIds ?? []).map((routeId) => bField(5, sField(2, routeId))),
          ...(a.stopIds ?? []).map((stopId) => bField(5, sField(5, stopId))),
          vField(7, a.effect),
          bField(10, translated(a.title)),
          bField(11, translated(a.description)),
        ]),
      ),
    );
  }
  return Buffer.concat(parts);
}

/** Encode a GTFS-RT FeedMessage from plain objects. */
export function encodeFeed({ timestamp = NOW / 1000, entities = [] } = {}) {
  const header = Buffer.concat([sField(1, '2.0'), vField(2, 0), vField(3, timestamp)]);
  return Buffer.concat([bField(1, header), ...entities.map((e) => bField(2, entity(e)))]);
}

// The default real-time picture at NOW: T1 runs 3 minutes late at 1045, T3
// is cancelled, an added trip T9 (unknown to the timetable) serves 1045.
export const TRIP_UPDATES = [
  {
    id: 'T1',
    tripUpdate: {
      trip: { tripId: 'T1', routeId: 'N1', directionId: 0 },
      stopTimeUpdates: [
        { stopId: '1045', departure: { delay: 180, time: at('08:03') } },
        { stopId: '128', departure: { delay: 120, time: at('08:12') } },
        { stopId: '900', arrival: { delay: 60, time: at('08:21') } },
      ],
    },
  },
  { id: 'T3', tripUpdate: { trip: { tripId: 'T3', routeId: '5B', scheduleRelationship: 3 } } },
  {
    id: 'T9',
    tripUpdate: {
      trip: { tripId: 'T9', routeId: 'N1', scheduleRelationship: 1 },
      stopTimeUpdates: [
        { stopId: '1045', departure: { time: at('08:08') } },
        { stopId: '900', arrival: { time: at('08:28') } },
      ],
    },
  },
];

export const ALERTS = [
  {
    id: 'A1',
    alert: {
      activePeriods: [{ start: at('06:00'), end: at('20:00') }],
      routeIds: ['N1'],
      effect: 4,
      title: 'Déviation rue des Trois Cailloux',
      description: 'Arrêt Hôtel de Ville non desservi.',
    },
  },
  {
    id: 'A-OLD',
    alert: { activePeriods: [{ start: at('06:00'), end: at('07:00') }], title: 'Terminée' },
  },
];

/**
 * A fake `fetch` serving the fixtures at the Ametis URLs. Each source is a
 * Buffer, or a function returning one (or throwing), or a number (HTTP status).
 */
export function createFakeFetch(sources = {}) {
  const served = {
    timetable: buildGtfsZip(),
    tripUpdates: encodeFeed({ entities: TRIP_UPDATES }),
    alerts: encodeFeed({ entities: ALERTS }),
    ...sources,
  };
  const calls = [];
  const fakeFetch = async (url) => {
    const name = Object.keys(AMETIS_SOURCES).find((k) => AMETIS_SOURCES[k] === url);
    calls.push(name ?? url);
    let body = served[name];
    if (typeof body === 'function') body = body();
    if (body === undefined) throw new Error(`Unexpected URL ${url}`);
    if (typeof body === 'number') {
      return { ok: false, status: body, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    };
  };
  fakeFetch.calls = calls;
  fakeFetch.served = served;
  return fakeFetch;
}
