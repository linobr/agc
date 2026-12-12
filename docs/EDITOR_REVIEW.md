# AGC · Editor-Review vom 12. Dezember 2026

Geprüft wurde der Weg vom ersten Öffnen über Scanimport, Spiel und Bearbeitung bis zum Offline-Export. Grundlage war `9bb9df7`. Die erste Abnahme verwendete synthetische Daten. Die zweite Abnahme umfasste zusätzlich einen lokal gehaltenen Scan. Die Ergebnisse beziehen sich auf die lokale Version.

[Startansicht](../artifacts/agc-start.png) · [Spielansicht](../artifacts/agc-pine-island.png) · [Bedienung](../README.md#dein-erstes-minispiel)

## Befunde und Änderungen

| Befund | Umgesetzt | Nachweis |
| --- | --- | --- |
| Der prominenteste Test startete die Physiksimulation. Der eigentliche Spieltest war im langen Inspector schwer zu finden. | Game Test und Walk Test stehen oben. Der Spieltest blendet die Bearbeitungswerkzeuge aus. Pine Island zeigt den Ablauf mit einer spielbaren Beispielwelt. | [Beispieltest](../tests/example.spec.js) |
| Nach dem Import musste man jedes Spielobjekt von Hand anlegen. | Create starter game simuliert einen Hin- und Rückweg, legt zwei bearbeitbare Objekte an und startet das Spiel. Der erste Schritt ist rückgängig zu machen. | [Wegprüfung](../tests/starter-game.spec.js) · [Bedienung](../tests/guided-editor.spec.js) |
| Beim Scanwechsel konnten alte Ziele in der neuen Welt landen. | Bei vorhandenen Spielobjekten gibt es eine Auswahl zum Übernehmen, Verwerfen oder Abbrechen. Ein fehlerhafter Import lässt die bisherige Szene intakt. | [Wechseltest](../tests/guided-editor.spec.js) |
| Ein gesperrtes Ziel zeigte nach dem Einsammeln noch 0/1 an. | Die Sperrmeldung endet beim Verlassen des Ziels. Bei einem Kristall und einem Rückkehrziel zeigt das Spiel die Richtung zur jeweils nächsten Station. | [Spielregeln](../tests/gameplay.spec.js) · [Exportprüfung](../scripts/verify-playable-export.js) |
| Landungen an Dreieckskanten konnten die Figur seitlich wegschleudern. Auf Schrägen rutschte sie im Stand. Gespiegelte Böden verloren ihre Begehbarkeit. | Bodenkontakt, Stillstand und die Ausrichtung gespiegelter Dreiecke sind korrigiert. | [Bewegungstests](../tests/walk.spec.js) |
| Der Physiktest überschrieb die ursprüngliche Rücksetzposition. Bei gedrehten Objekten verschob sich die Kollisionsform. | Importposition und Testbeginn werden getrennt gespeichert. Die Physik berücksichtigt die Rotation des Körpers einmal. | [Projektdateien](../tests/project.spec.js) · [Kollisionsprüfung](../tests/guided-editor.spec.js) |
| Unpassende Dateinamen und übergrosse Skalierungen konnten unbrauchbare Projekte erzeugen. Neu berechnete Prüfsummen gingen beim Öffnen verloren. | AGC prüft Eingaben vor dem Ersetzen oder Speichern. Bei Projekten ohne Prüfsumme übernimmt AGC den Hash der erneut gewählten Datei, soweit verfügbar. | [Öffnen und Speichern](../tests/project.spec.js) |

## Erste lokale Abnahme bei `ad07cde`

- Node.js 22.23.5 und Chromium 153.0.8010.12. Alle 92 Playwright-Tests bestanden. Die Abhängigkeitsprüfung mit npm meldete keine bekannten Schwachstellen.
- Alle fünf Prüfskripte für die gebaute App bestanden. Sie prüfen den ursprünglichen Testraum, das Inselspiel, den ZIP-Export, die Bewegung und die Scanoptimierung. Ein Prüfskript wartete zunächst beim Öffnen zu kurz auf den zweiten Dateischritt. Es wartet jetzt auf die sichtbare Dateiauswahl.
- Eine zusätzliche Prüfung führte einen synthetischen Raum durch den Schnellstart bis zum ZIP. Die entpackte HTML erreichte offline das Ziel mit 1/1 und ohne HTTP-Anfrage. Auch Pine Island liess sich per emulierter Touch-Eingabe bei 375 × 667 Pixeln abschliessen.
- Der Build meldet eine Grössenwarnung für das gemeinsame JavaScript-Paket mit rund 862 kB vor Kompression. Die Einzeldatei für den Offline-Export verwendet das eingebettete Paket. Vor einer Aufteilung des Editors sollte der Export getrennt gebaut und weiterhin offline getestet werden.

So lässt sich die Abnahme lokal wiederholen.

```sh
npm ci
npm audit --audit-level=moderate
npm run build
npx playwright install chromium
npm test -- --workers 2
npm run preview -- --host 127.0.0.1 --port 4189 --strictPort
```

Bei laufender Vorschau in einem zweiten Terminal ausführen.

```sh
node scripts/verify-playable-example.js
node scripts/verify-playable-export.js
node scripts/verify-gameplay.js
node scripts/verify-production.js
node scripts/verify-optimized.js
```

## Zweite lokale Abnahme am 12. Dezember 2026

Die drei im ersten Review vorgesehenen Erweiterungen sind umgesetzt. Hinzu kommen Gegner und die Bearbeitung ihres Verhaltens. Die folgenden Prüfungen beziehen sich auf den lokalen Entwicklungszweig `feat/guided-editor`.

| Prüfung | Beobachtung | Nachweis |
| --- | --- | --- |
| Originalscan im nativen Safari 27.2 auf dem Mac | Ein 87 cm breiter Scan mit 12’027 Dreiecken überschritt bei Originalgrösse die lokale Dichtegrenze. **Fit scan to 40 m** fand 215,9 m² begehbare Fläche und einen gültigen Start. Der GLB-Dateifilter funktionierte im sichtbaren Safari-Fenster. | Lokaler Handtest mit dem Ablauf unten. Der private Scan und Bilder davon bleiben ausserhalb des Repositorys. |
| Spiel per deutscher KI-Eingabe | «Erstelle ein Spiel mit fünf Kristallen und einem Wächter» erzeugte eine Vorschau bei 0/100 Objekten. Nach Übernahme waren es 7/100. Mit A und D erreichte die Spielfigur im nativen Safari **Game complete! · 12,3 s · 5/5**. Ein zweiter Spielaufbau mit drei Kristallen und einer Wache gelang in Safari und Chromium. | [Vorschau mit öffentlichem Beispiel](../artifacts/agc-prompt.png) und [automatisierte Prüfungen](../tests/game-prompt.spec.js) |
| Abbiegen und Rückweg | Der Testraum mit fünf Kristallen enthält eine Kurve. Die Wegführung funktioniert nach dem Speichern und Öffnen weiter. Veränderte Checkpoints verwerfen alte Hinweise. | [Wege und Spielsimulation](../tests/starter-game.spec.js) |
| Gegner und Spielregeln | Wache, Patrouille und Verfolgung getestet. Wände und fehlender Boden begrenzen die Bewegung. Ein Treffer erhält die Kristalle. Das Zurücksetzen in die Zielzone führt zu keinem unbeabsichtigten Sieg. | [Gegnertests](../tests/enemies.spec.js) und [Spielansicht](../artifacts/agc-sentry.png) |
| Export und Kompatibilität | Pine Island mit drei Kristallen und einer Patrouille per Apple-Modell und alternativ im Befehlsmodus erzeugt. Beide ZIPs erreichten offline 3/3 ohne HTTP-Anfrage. Projekte mit Route oder Gegnern verwenden v6. | [Prüfskript](../scripts/verify-prompt-game.js) und [Projektformat](../AGC_PROJECT_FORMAT.md) |

**Ergebnis**

118 von 118 Playwright-Tests bestanden. Alle sieben Prüfskripte für die gebaute App liefen erfolgreich. Das neue Exportskript lief zusätzlich mit dem echten lokalen Modell. Die Build-Warnung zum gemeinsamen JavaScript-Paket bleibt bestehen (rund 887 kB vor Kompression).

### Ablauf im nativen Safari

1. Öffne die lokale Vorschau in einem sichtbaren Fenster. Der erste Versuch lief in einem verdeckten Fenster. Safari meldete dort `hidden` und lieferte keine Animationsbilder.
2. Wähle **Import GLB**, öffne den Scan und prüfe den Startpunkt. Wähle bei sehr kleinen Scans **Fit scan to 40 m**. Der Massstab gilt nur für das Projekt.
3. Gib im Bereich **Prompt** den Spielwunsch ein. Prüfe, ob **On-device AI** angezeigt wird. Wähle **Preview changes** und kontrolliere den Weg, die Spielobjekte und die Zusammenfassung.
4. Übernimm die Vorschau, starte **Game Test**, sammle alle Kristalle und kehre zum Ziel zurück.

### Zusätzliche Prüfungen für die lokale Vorschau

Die ersten beiden Befehle ergänzen die fünf Prüfskripte der ersten Abnahme. Der letzte Befehl setzt einen Mac mit verfügbarem Systemmodell und Swift voraus. Verwende denselben Port wie beim Start der Vorschau.

```sh
node scripts/verify-intelligence.js http://127.0.0.1:4189/agc/
node scripts/verify-prompt-game.js http://127.0.0.1:4189/agc/
node scripts/verify-prompt-game.js http://127.0.0.1:4189/agc/ --require-model
```

### Grenzen

Die Stichprobe umfasst einen echten Scan sowie künstliche Testszenen. Die Wegsuche bleibt auf zusammenhängenden Boden und kurze Wege mit rechtwinkligen Kurven begrenzt. Der Controller prüft den Grundweg vor dem Hinzufügen der Gegner. Das Zusammenspiel mit bewegten Gegnern sollte man im Spiel ausprobieren. Die Spracheingabe steuert die verfügbaren Spielobjekte und Verhaltensweisen. Freie Skripte und neue Modelle sind nicht Teil dieser Funktion.
