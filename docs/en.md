# Ametis Amiens

The next buses of the **Ametis** network (Amiens Métropole, France) in Gladys: waiting times at your stops, delays, cancellations and traffic alerts.

The integration reads the network's **open data** published on [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ametis) (Licence Ouverte 2.0): the timetable (GTFS), corrected by the real-time feed (GTFS-RT). No account, no API key. The timetable is downloaded once a day and kept in the container's `/data` volume; the real-time data is read at every refresh.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Ametis Amiens** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

1. In the **Configuration** tab, use the **Find a stop** action: type a name ("Gare du Nord", "Hôtel de Ville"…). Every platform is listed with its **code**, its lines and its destinations. A stop is one platform, so one **direction**: pick the one going your way.
2. Enter the codes in the **Stops** field, separated by commas (e.g. `1045, 128`).
3. Optional:
   - **Lines**: keep some lines only (e.g. `N1, N2`); empty = every line;
   - **"Bus approaching" notice**: minutes before the departure for the "Bus approaching" trigger (5 by default);
   - **Delay threshold**: the delay from which the "Bus delayed" trigger fires (5 minutes by default);
   - **Refresh interval**: 30 to 600 seconds (60 by default).
4. Save. The **Test the Ametis data** action checks that the data is reachable. An unknown stop code is reported in the connection status.

## Devices

Go to **Discovery** to add the devices:

- **one device per followed stop** ("Ametis Gare du Nord quai A (1045)"):
  - _Next departure_: minutes until the next bus;
  - _Next line_: line and destination of the next bus (e.g. `N1 → ETOUVIE`);
  - _Delay of the next departure_: its delay in minutes (negative when early);
  - _Following departure_: minutes until the bus after it;
  - _Next departures_: the next three departures as one line of text;
- **Ametis network**: number of active traffic alerts and title of the latest one.

Cancelled buses are skipped in these values. Departures without real-time data use the scheduled time.

## Scenes and dashboards

### Triggers

- **Bus approaching**: a bus will leave a followed stop within the configured number of minutes. Variables: stop, line, destination, minutes, departure time, delay.
- **Bus delayed**: a bus runs late by at least the configured delay. Variables: stop, line, destination, delay, departure time, scheduled time.
- **Bus cancelled**: a trip is cancelled, or the bus will not serve the stop. Variables: stop, line, destination, scheduled time.
- **New traffic alert**: Ametis publishes a new disruption. Variables: line, title, description, affected lines, effect (`detour`, `no_service`…). The alerts already active when the integration starts fire nothing.

Every trigger can be filtered by **stop** and by **line**, and fires **once per departure**.

### Actions

- **Refresh the departures**: reads the real-time data now. Outputs: number of upcoming departures, number of alerts.
- **Get the next bus**: for a stop (and optionally a line), returns line, destination, minutes, delay, time, and a **ready-made sentence** in the chosen language ("Line N1 to ETOUVIE in 4 min (17:32)"), to send as a message or to have a speaker read out.

Example: "every weekday at 7:40, get the next bus at my stop, then send me the sentence".

### Widget

**Next buses**: the next departures (line, destination, time, delay, cancellation) of one chosen stop or of every followed stop, the wait for the next bus, the latest traffic alert and a **Refresh** button.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-ametis-amiens/issues).
