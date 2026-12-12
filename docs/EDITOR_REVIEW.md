# AGC · Editor-Review vom 12. Dezember 2026

Geprüft wurde der Weg vom ersten Öffnen über Scanimport, Spiel und Bearbeitung bis zum Offline-Export. Grundlage war `9bb9df7`. Alle Prüfdaten sind synthetisch. Die Ergebnisse beziehen sich auf die lokale Version.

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

## Lokale Abnahme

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

## Grenzen und nächste Schritte

1. **Reale Scans prüfen.** Der Schnellstart braucht einen gültigen Startpunkt und mindestens einen geraden, unterstützten Weg von 2,25 m in einer der vier Achsenrichtungen. Vor einer breiten Freigabe auf echten, lokal gehaltenen Raum- und Aussenscans sowie in nativem Safari prüfen. Bisher ist die neue Version in Chromium geprüft.
2. **Komplexere Wege unterstützen.** Bei einem offenen Weg um eine Ecke kann die gerade Suche scheitern. Als Nächstes kurze Wege über verbundene Bodenflächen suchen und weiterhin mit der Spielfigur hin und zurück testen.
3. **Spielideen per Texteingabe umsetzen.** Als ersten Schritt eine Anweisung wie «Setze zwei Kristalle und ein Ziel» in eine Vorschau der vorhandenen Spielobjekte übersetzen. Nur gültige Objekte mit erreichbaren Positionen übernehmen. Die Änderung muss sich als Ganzes rückgängig machen lassen. Freie KI-Eingabe und Gegnerverhalten sind noch offen.
