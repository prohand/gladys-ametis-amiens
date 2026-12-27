# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.2] - 2026-12-27

### Fixed

- Memory growth: the date formatters are now reused instead of being created again for every date, which could fill the memory of the container over time.

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the Ametis Amiens integration, created from the Gladys JavaScript template.
- Next departures of the Ametis network (Amiens) from its open data on transport.data.gouv.fr: the GTFS timetable, downloaded once a day and cached in `/data`, corrected by the GTFS-RT real-time trip updates (delays, cancellations, skipped stops, added trips). No account, no API key.
- One device per followed stop (minutes until the next bus, its line and destination, its delay, the bus after it, the next three departures) and an "Ametis network" device (active traffic alerts, latest alert).
- Configuration: stop codes, optional line filter, "bus approaching" notice, delay threshold, refresh interval; "Find a stop" and "Test the Ametis data" actions.
- Scene triggers: bus approaching, bus delayed, bus cancelled, new traffic alert, filterable by stop and line.
- Scene actions: refresh the departures, get the next bus (with a ready-made sentence in English, French, German or Spanish).
- "Next buses" dashboard widget: next departures of one or every followed stop, latest alert, refresh button.
- Manifest, messages and documentation in English, French, German and Spanish; cover image drawn for the integration.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1, already the template's).
- The manifest declares the `cloud` transport only and the `FR` country (Gladys 5.3.0 or later).

### Removed

- The template's example devices (weather station, switch, light, plug, motion sensor, camera), the Open-Meteo driver, and their manifest entries, tests and documentation.

[Unreleased]: https://github.com/prohand/gladys-ametis-amiens/compare/v1.1.2...HEAD
[1.1.2]: https://github.com/prohand/gladys-ametis-amiens/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/prohand/gladys-ametis-amiens/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-ametis-amiens/releases/tag/v1.1.0
