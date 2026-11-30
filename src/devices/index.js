// -----------------------------------------------------------------------------
// Device registry: the Ametis network device, plus one device per followed
// stop. The followed stops come from the configuration, resolved against the
// timetable by the client (src/ametis.js) into `{ id, code, name }` stops.
// -----------------------------------------------------------------------------

import { buildNetworkDevice, networkStates } from './network.js';
import { buildStopDevice, stopIds, stopStates } from './stop.js';

/**
 * Discovery payload: the network first, then the followed stops.
 * @param {{ id: string, code: string, name: string }[]} stops
 */
export function buildDiscoveredDevices(gladys, stops) {
  return [buildNetworkDevice(gladys), ...stops.map((stop) => buildStopDevice(gladys, stop))];
}

/** Every state of a snapshot (src/ametis.js), in the `publishStates` format. */
export function buildStates(gladys, snapshot) {
  return [
    ...networkStates(gladys, snapshot.alerts),
    ...snapshot.stops.flatMap((stop) =>
      stopStates(gladys, stop, snapshot.departures.get(stop.id) ?? [], snapshot.updatedAt),
    ),
  ];
}

/** The followed stop behind a device external_id, or undefined. */
export function findStopByDevice(gladys, stops, deviceExternalId) {
  return stops.find((stop) => stopIds(gladys, stop.id).device === deviceExternalId);
}
