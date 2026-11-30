# Ametis Amiens

Real-time bus departures and traffic alerts of the **Ametis** network (Amiens Métropole, France) in Gladys: one device per followed stop, scene triggers (bus approaching, delayed, cancelled, new traffic alert), scene actions and a dashboard widget.

_Les prochains bus du réseau Ametis à Amiens dans Gladys, en temps réel._

Data: the open data of the network on [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ametis) (GTFS timetable + GTFS-RT real time, Licence Ouverte 2.0). No account, no API key.

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-ametis-amiens/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Ametis Amiens** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-ametis-amiens · Open in a codespace: https://codespaces.new/prohand/gladys-ametis-amiens

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-ametis-amiens:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
