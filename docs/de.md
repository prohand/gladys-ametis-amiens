# Ametis Amiens

Die nächsten Busse des **Ametis**-Netzes (Amiens Métropole, Frankreich) in Gladys: Wartezeiten an Ihren Haltestellen, Verspätungen, Ausfälle und Verkehrsmeldungen.

Die Integration liest die **offenen Daten** des Netzes, veröffentlicht auf [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ametis) (Licence Ouverte 2.0): den Fahrplan (GTFS), korrigiert durch die Echtzeitdaten (GTFS-RT). Kein Konto, kein API-Schlüssel. Der Fahrplan wird einmal täglich heruntergeladen und im Volume `/data` des Containers gespeichert; die Echtzeitdaten werden bei jeder Aktualisierung gelesen.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Ametis Amiens** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

1. Nutzen Sie im Tab **Konfiguration** die Aktion **Haltestelle suchen**: Geben Sie einen Namen ein („Gare du Nord“, „Hôtel de Ville“…). Jeder Bahnsteig wird mit seinem **Code**, seinen Linien und Zielen aufgeführt. Eine Haltestelle ist ein Bahnsteig, also eine **Fahrtrichtung**: Wählen Sie die passende.
2. Tragen Sie die Codes durch Kommas getrennt in das Feld **Haltestellen** ein (z. B. `1045, 128`).
3. Optional:
   - **Linien**: nur bestimmte Linien behalten (z. B. `N1, N2`); leer = alle Linien;
   - **Hinweis „Bus kommt“**: Minuten vor der Abfahrt für den Auslöser „Bus kommt“ (Standard 5);
   - **Verspätungsschwelle**: Verspätung, ab der der Auslöser „Bus verspätet“ auslöst (Standard 5 Minuten);
   - **Aktualisierungsintervall**: 30 bis 600 Sekunden (Standard 60).
4. Speichern Sie. Die Aktion **Ametis-Daten testen** prüft, ob die Daten erreichbar sind. Ein unbekannter Haltestellencode wird im Verbindungsstatus gemeldet.

## Geräte

Fügen Sie die Geräte unter **Erkennung** hinzu:

- **ein Gerät pro verfolgter Haltestelle** („Ametis Gare du Nord quai A (1045)“):
  - _Next departure_: Minuten bis zum nächsten Bus;
  - _Next line_: Linie und Ziel des nächsten Busses (z. B. `N1 → ETOUVIE`);
  - _Delay of the next departure_: seine Verspätung in Minuten (negativ, wenn zu früh);
  - _Following departure_: Minuten bis zum übernächsten Bus;
  - _Next departures_: die nächsten drei Abfahrten als eine Textzeile;
- **Ametis network**: Anzahl der aktiven Verkehrsmeldungen und Titel der neuesten.

Ausgefallene Busse werden in diesen Werten übersprungen. Abfahrten ohne Echtzeitdaten verwenden die Fahrplanzeit.

## Szenen und Dashboards

### Auslöser

- **Bus kommt**: Ein Bus fährt in der eingestellten Anzahl Minuten an einer verfolgten Haltestelle ab. Variablen: Haltestelle, Linie, Ziel, Minuten, Abfahrtszeit, Verspätung.
- **Bus verspätet**: Ein Bus hat mindestens die eingestellte Verspätung. Variablen: Haltestelle, Linie, Ziel, Verspätung, Abfahrtszeit, planmäßige Zeit.
- **Bus entfällt**: Eine Fahrt entfällt oder der Bus hält nicht an der Haltestelle. Variablen: Haltestelle, Linie, Ziel, planmäßige Zeit.
- **Neue Verkehrsmeldung**: Ametis veröffentlicht eine neue Störung. Variablen: Linie, Titel, Beschreibung, betroffene Linien, Auswirkung (`detour`, `no_service`…). Beim Start bereits aktive Meldungen lösen nichts aus.

Jeder Auslöser lässt sich nach **Haltestelle** und **Linie** filtern und löst **einmal pro Abfahrt** aus.

### Aktionen

- **Abfahrten aktualisieren**: liest die Echtzeitdaten sofort. Ausgaben: Anzahl kommender Abfahrten, Anzahl der Meldungen.
- **Nächsten Bus abfragen**: liefert für eine Haltestelle (und optional eine Linie) Linie, Ziel, Minuten, Verspätung, Uhrzeit und einen **fertigen Satz** in der gewählten Sprache („Linie N1 nach ETOUVIE in 4 Min. (17:32)“), zum Versenden als Nachricht oder zum Vorlesen über einen Lautsprecher.

Beispiel: „werktags um 7:40 den nächsten Bus an meiner Haltestelle abfragen und mir den Satz schicken“.

### Widget

**Nächste Busse**: die nächsten Abfahrten (Linie, Ziel, Uhrzeit, Verspätung, Ausfall) einer gewählten oder aller verfolgten Haltestellen, die Wartezeit auf den nächsten Bus, die neueste Verkehrsmeldung und eine Schaltfläche **Aktualisieren**.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-ametis-amiens/issues).
