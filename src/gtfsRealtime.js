// -----------------------------------------------------------------------------
// Minimal GTFS-Realtime decoder.
//
// The Ametis real-time feeds (trip updates, service alerts) are Protocol
// Buffers messages following the public GTFS-Realtime schema
// (https://gtfs.org/realtime/reference/). The SDK must stay the only runtime
// dependency, so this module decodes the wire format itself and keeps only the
// fields the integration reads. Unknown fields are skipped, as protobuf
// requires, so a producer adding fields never breaks the decoder.
// -----------------------------------------------------------------------------

const WIRE = { VARINT: 0, I64: 1, LEN: 2, I32: 5 };

const TWO_POW_63 = 1n << 63n;
const TWO_POW_64 = 1n << 64n;

const textDecoder = new TextDecoder();

/**
 * Iterate over the fields of one protobuf message.
 * Yields `{ field, wire, value }`: `value` is a BigInt for a varint, a
 * Uint8Array for a length-delimited field, a DataView offset for fixed ones.
 */
function* readFields(bytes) {
  let pos = 0;
  const readVarint = () => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (pos >= bytes.length) {
        throw new Error('Truncated GTFS-RT message');
      }
      const byte = bytes[pos];
      pos += 1;
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {
        return result;
      }
      shift += 7n;
      if (shift > 70n) {
        throw new Error('Malformed varint in GTFS-RT message');
      }
    }
  };
  while (pos < bytes.length) {
    const key = Number(readVarint());
    const field = key >>> 3;
    const wire = key & 0x7;
    if (wire === WIRE.VARINT) {
      yield { field, wire, value: readVarint() };
    } else if (wire === WIRE.LEN) {
      const length = Number(readVarint());
      if (pos + length > bytes.length) {
        throw new Error('Truncated GTFS-RT message');
      }
      yield { field, wire, value: bytes.subarray(pos, pos + length) };
      pos += length;
    } else if (wire === WIRE.I64) {
      yield { field, wire, value: bytes.subarray(pos, pos + 8) };
      pos += 8;
    } else if (wire === WIRE.I32) {
      yield { field, wire, value: bytes.subarray(pos, pos + 4) };
      pos += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wire}`);
    }
  }
}

// Signed int32/int64 fields are two's complement varints (10 bytes when
// negative): a Number would lose the low bits, hence the BigInt detour.
const toSigned = (value) => Number(value >= TWO_POW_63 ? value - TWO_POW_64 : value);
const toUnsigned = (value) => Number(value);
const toText = (value) => textDecoder.decode(value);

function decodeTripDescriptor(bytes) {
  const trip = {};
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) trip.tripId = toText(value);
    else if (field === 2) trip.startTime = toText(value);
    else if (field === 3) trip.startDate = toText(value);
    else if (field === 4) trip.scheduleRelationship = toUnsigned(value);
    else if (field === 5) trip.routeId = toText(value);
    else if (field === 6) trip.directionId = toUnsigned(value);
  }
  return trip;
}

function decodeStopTimeEvent(bytes) {
  const event = {};
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) event.delay = toSigned(value);
    else if (field === 2) event.time = toSigned(value);
  }
  return event;
}

function decodeStopTimeUpdate(bytes) {
  const update = { scheduleRelationship: 0 };
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) update.stopSequence = toUnsigned(value);
    else if (field === 2) update.arrival = decodeStopTimeEvent(value);
    else if (field === 3) update.departure = decodeStopTimeEvent(value);
    else if (field === 4) update.stopId = toText(value);
    else if (field === 5) update.scheduleRelationship = toUnsigned(value);
  }
  return update;
}

function decodeTripUpdate(bytes) {
  const tripUpdate = { trip: {}, stopTimeUpdates: [] };
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) tripUpdate.trip = decodeTripDescriptor(value);
    else if (field === 2) tripUpdate.stopTimeUpdates.push(decodeStopTimeUpdate(value));
    else if (field === 4) tripUpdate.timestamp = toUnsigned(value);
    else if (field === 5) tripUpdate.delay = toSigned(value);
  }
  return tripUpdate;
}

function decodeTranslatedString(bytes) {
  const translations = [];
  for (const { field, value } of readFields(bytes)) {
    if (field !== 1) continue;
    const translation = {};
    for (const inner of readFields(value)) {
      if (inner.field === 1) translation.text = toText(inner.value);
      else if (inner.field === 2) translation.language = toText(inner.value);
    }
    translations.push(translation);
  }
  return translations;
}

function decodeTimeRange(bytes) {
  const range = {};
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) range.start = toUnsigned(value);
    else if (field === 2) range.end = toUnsigned(value);
  }
  return range;
}

function decodeEntitySelector(bytes) {
  const selector = {};
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) selector.agencyId = toText(value);
    else if (field === 2) selector.routeId = toText(value);
    else if (field === 4) selector.trip = decodeTripDescriptor(value);
    else if (field === 5) selector.stopId = toText(value);
  }
  return selector;
}

function decodeAlert(bytes) {
  const alert = { activePeriods: [], informedEntities: [], headerText: [], descriptionText: [] };
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) alert.activePeriods.push(decodeTimeRange(value));
    else if (field === 5) alert.informedEntities.push(decodeEntitySelector(value));
    else if (field === 6) alert.cause = toUnsigned(value);
    else if (field === 7) alert.effect = toUnsigned(value);
    else if (field === 10) alert.headerText = decodeTranslatedString(value);
    else if (field === 11) alert.descriptionText = decodeTranslatedString(value);
  }
  return alert;
}

function decodeEntity(bytes) {
  const entity = { isDeleted: false };
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) entity.id = toText(value);
    else if (field === 2) entity.isDeleted = value !== 0n;
    else if (field === 3) entity.tripUpdate = decodeTripUpdate(value);
    else if (field === 5) entity.alert = decodeAlert(value);
  }
  return entity;
}

function decodeHeader(bytes) {
  const header = {};
  for (const { field, value } of readFields(bytes)) {
    if (field === 1) header.version = toText(value);
    else if (field === 3) header.timestamp = toUnsigned(value);
  }
  return header;
}

/**
 * Decode a GTFS-Realtime FeedMessage.
 * @param {Uint8Array} bytes the raw protobuf payload
 * @returns {{ header: { version?: string, timestamp?: number }, entities: object[] }}
 */
export function decodeFeedMessage(bytes) {
  const feed = { header: {}, entities: [] };
  for (const { field, wire, value } of readFields(bytes)) {
    if (wire !== WIRE.LEN) continue;
    if (field === 1) feed.header = decodeHeader(value);
    else if (field === 2) feed.entities.push(decodeEntity(value));
  }
  return feed;
}

/** Trip schedule relationships the integration cares about. */
export const TRIP_SCHEDULE = { SCHEDULED: 0, ADDED: 1, CANCELED: 3 };

/** Stop time schedule relationships. */
export const STOP_SCHEDULE = { SCHEDULED: 0, SKIPPED: 1, NO_DATA: 2 };

/**
 * Pick the best translation of a GTFS-RT translated string: the requested
 * language, then French (the network's own language), then the first one.
 */
export function pickTranslation(translations, language = 'fr') {
  if (!translations?.length) return '';
  const byLanguage = (lang) => translations.find((t) => t.language?.toLowerCase() === lang);
  return (byLanguage(language) ?? byLanguage('fr') ?? translations[0]).text ?? '';
}
