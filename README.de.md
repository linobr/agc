# AGC · Automatic Game Creator

[Read in English](README.md)

<p align="center">
  <img src="docs/assets/agc-hero.de.svg" width="100%" alt="Vom Scan zur Spielszene: GLB importieren, Geometrie kontrollieren und eigene Regeln im Browser testen." />
</p>

<p align="center">
  <strong>Ein lokaler Browser-Editor für interaktive 3D-Scans.</strong><br />
  Importiere einen 3D-Scan, beschreibe dein Spiel auf Deutsch oder Englisch und probiere es direkt im Browser aus.
</p>

<p align="center">
  <a href="https://linobr.github.io/agc/"><strong>App starten ↗</strong></a>
  &nbsp;·&nbsp; <a href="#beispielszene-spielen">Beispielszene spielen</a>
  &nbsp;·&nbsp; <a href="#schnellstart">Lokal starten</a>
  &nbsp;·&nbsp; <a href="#geometrie-in-zahlen">Geometrie in Zahlen</a>
  &nbsp;·&nbsp; <a href="docs/TECHNICAL_GUIDE.md">Technische Referenz</a>
</p>

<p align="center">
  <a href="https://github.com/linobr/agc/actions/workflows/pages.yml"><img src="https://github.com/linobr/agc/actions/workflows/pages.yml/badge.svg" alt="Status des GitHub-Pages-Workflows" /></a>
  <img src="https://img.shields.io/badge/Status-MVP-8b9dff?labelColor=101827" alt="Entwicklungsstand: MVP" />
  <img src="https://img.shields.io/badge/Dateiformat-GLB%20%2B%20AGC%20v9-56e4cf?labelColor=101827" alt="GLB und AGC-Projekt bis v9" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-56e4cf?labelColor=101827" alt="Lokale Entwicklung mit Node.js ab Version 22" />
</p>

<table>
  <tr>
    <td width="33%" valign="top"><strong>01 · Original erhalten</strong><br /><br />Cleanup, Crops und Optimierung entstehen als abgeleitete Varianten. Die ursprüngliche GLB-Datei bleibt unverändert.</td>
    <td width="33%" valign="top"><strong>02 · Geometrie kontrollieren</strong><br /><br />Darstellung und Kollision haben eigene Ziele. Overlays zeigen Flächen, Proxy und geprüften Spawn.</td>
    <td width="33%" valign="top"><strong>03 · Gameplay ausprobieren</strong><br /><br />Eine Route generieren, Gegner platzieren und Regeln im Game Test erproben.</td>
  </tr>
</table>

**Navigation:** [Vorschau](#vorschau) · [Funktionsumfang](#funktionsumfang) · [Workflow](#workflow) · [Erstes Minispiel](#dein-erstes-minispiel) · [Speichern](#projekte-speichern) · [Entwicklung](#entwicklung) · [Grenzen](#status-und-grenzen)

## Vorschau

<p align="center">
  <img src="artifacts/agc-start.png" width="100%" alt="Der AGC-Editor zeigt eine Vorschau von Pine Island neben Import und Beispielstart." />
</p>

<details>
<summary>Weitere dokumentierte Ansichten</summary>

| Scan und vereinfachter Collider | Separater Physiktest |
| --- | --- |
| ![Scan mit Collider-Overlay](artifacts/agc-scan-collider.png) | ![Physiktest mit Testobjekten](artifacts/agc-physics.png) |

Die Aufnahmen zeigen einen früher dokumentierten Prototypstand. Sie sind keine aktuelle Abnahme aller Funktionen. Die private GLB-Quelldatei gehört nicht zum Repository.

</details>

## Funktionsumfang

| Bereich | Was du damit machen kannst |
| --- | --- |
| **Import und Ausrichtung** | Eine GLB-Datei laden, verschieben, drehen, skalieren und am Boden ausrichten. |
| **Scan-Aufbereitung** | Komponenten analysieren, getrennte Fragmente bereinigen und Crop-Schritte mit Vorschau und Undo anwenden. |
| **Optimierung** | Original, Cleaned und Optimized vergleichen; einen eigenen Collision Proxy erzeugen oder abstimmen lassen. |
| **Walk Test** | Zusammenhängende begehbare Regionen, Steigung, Stufenhöhe und Spawn prüfen. |
| **Create starter game** | Eine Route mit Kurven und 1–5 Kristallen prüfen, ein Rückkehrziel setzen und direkt spielen. |
| **AI Prompt** | Einen Spielvorschlag in 3D prüfen, übernehmen, verwerfen oder rückgängig machen. |
| **Gegner** | Bis zu acht Gegner einzeln einstellen. Sie können Wache halten, patrouillieren oder die Spielfigur verfolgen. |
| **Game Test** | Spawn und Siegbedingungen prüfen. Bis zu 100 Gameplay-Objekte mit jeweils bis zu acht deklarativen Regeln testen. |
| **Physics Test** | Statische und dynamische Objekte mit vereinfachten Cannon-Kollisionskörpern ausprobieren. |
| **Projekte** | Einstellungen als `.agc` speichern und mit der ursprünglichen GLB-Datei wieder öffnen. |

Der Scan bleibt im Browser. Standardmässig verarbeitet AGC deine Befehle lokal. Wenn du OpenAI aktivierst, können Vorschauen deinen Prompt an OpenAI senden. Eindeutige Folgeänderungen verarbeitet AGC direkt auf dem Gerät. Ein exportiertes Spiel enthält eine Kopie des Scans. Teile es nur, wenn du auch die Geometrie und Texturen weitergeben möchtest.

## Workflow

![AGC-Datenfluss: Das unveränderte Original speist getrennte Darstellungsvarianten und einen Kollisionsproxy.](docs/assets/agc-workflow.de.svg)

**Wichtig:** Ein kleineres sichtbares Mesh garantiert keine begehbare Szene. Walk Test und Game Test prüfen die ausgewählte Kollisionsgeometrie zusätzlich auf Regionen, Spawn und lokale Dichte. Der separate Physics Test verwendet vereinfachte Kollisionskörper.

## Beispielszene spielen

Auf **Pine Island** führt eine Holzbrücke zum goldenen Kristall. Sammle ihn ein und kehre zum grünen Ziel zurück. Die Insel ist eine frei nutzbare, [im Projekt erzeugte 3D-Szene](scripts/build-island.js) unter der [ISC-Lizenz](LICENSE).

1. Öffne die [Browser-App](https://linobr.github.io/agc/) und wähle **Try example**. Speichere deine aktuelle Szene vorher, wenn du sie behalten möchtest.
2. Starte **Game Test**. Gehe mit **W** oder **↑** bis zur Anzeige **Collectibles: 1 / 1**. Gehe mit **S** oder **↓** zurück zum Ziel. Bei Erfolg erscheint **Game complete!**.

![Spieltest auf Pine Island mit Spielfigur, Kristall und Leuchtturm](artifacts/agc-pine-island.png)

Über **Download original GLB** kannst du die Insel zusammen mit dem über **Save Project** gespeicherten Projekt aufbewahren. Die beiden [Inseldateien](public/examples/) liegen auch im Repository.

Für den manuellen Import des bisherigen **Testraums** lade [production-game.agc](https://linobr.github.io/agc/examples/production-game.agc) und [generated-scan.glb](https://linobr.github.io/agc/examples/generated-scan.glb) herunter. Behalte beide Dateinamen bei. Wähle **Open Project** für die `.agc` und dann **Choose original GLB** für den Scan.

<a id="run-locally"></a>

## Schnellstart

**Voraussetzungen:** Node.js 22 oder neuer, npm und ein Browser mit WebGL-Unterstützung.

```sh
git clone https://github.com/linobr/agc.git
cd agc
npm ci
npm run dev
```

Öffne normalerweise **http://localhost:5173/agc/**. Falls Vite einen anderen Port meldet, verwende diese Adresse mit dem Pfad `/agc/`.

1. **Import GLB** wählen oder eine `.glb` in die Ansicht ziehen.
2. Grösse, Ausrichtung und Bodenlage prüfen. Eine Szeneneinheit entspricht einem Meter.
3. Unter **SCAN QUALITY** Original, Bereinigung und Optimierung vergleichen.
4. Die begehbaren Flächen berechnen und einen gültigen Spawn prüfen.
5. **Walk Test** starten oder Gameplay-Objekte ergänzen.

## Geometrie in Zahlen

![Zwei Balkendiagramme mit getrennten Skalen: Original gegen optimierte Darstellung sowie Standardproxy gegen angepassten Kollisionsproxy.](docs/assets/agc-geometry.de.svg)

Die Werte stammen aus **einem dokumentierten Scan-Lauf vom 28.09.2026**. Sie wurden für diese README nicht neu gemessen.

| Geometrie | Dreiecke | Einordnung dieses Laufs |
| --- | ---: | --- |
| Original | 448’567 | Ausgangsgeometrie |
| Optimized | 199’999 | 55,4 % weniger Renderdreiecke |
| Standardproxy | 19’939 | Lokales Dichte-Limit verhinderte den Walk Test |
| Angepasster Proxy | 7’195 | Gültiger Spawn und Bodenkontakt; 7’101 Dreiecke nach Walk-Duplikatfilterung |

**Darstellung und Kollision sind unterschiedliche Messgrössen.** Die Diagramme verwenden deshalb getrennte Skalen. Das Ergebnis ist kein Hardwarevergleich und keine FPS-Zusage. Weniger Dreiecke beheben keine Löcher, defekten Texturen oder ungeeigneten Flächen.

Datenbasis: [Messprotokoll](AGC_PROGRESS.md) · [Werte und Parameter als JSON](docs/assets/geometry-sample.json).

## Dein erstes Minispiel

### Automatisch starten

1. Importiere einen GLB-Scan mit begehbarem Boden. AGC prüft die Oberflächen und sucht einen Startpunkt.
2. Ist ein einzeln importierter Scan in beiden horizontalen Richtungen kleiner als 4 m und fehlt der Startpunkt, probiert AGC automatisch eine Kartengrösse von 40 m. Nur bei einem gültigen Start bleibt die Änderung bestehen. **Undo map scale** stellt den bisherigen Massstab vor dem Bearbeiten des Spiels wieder her. Die GLB bleibt unverändert.
3. Wähle unter **Gems on route** die Anzahl der Kristalle und klicke auf **Create starter game**. AGC sucht einen Weg, der bei Bedarf abbiegt, und simuliert Hin- und Rückweg mit der Spielfigur.
4. Folge den Richtungshinweisen zu den Kristallen und zurück zum grünen Ziel. **Esc** öffnet den Editor. Dort kannst du die Objekte bearbeiten oder sie vor der ersten Änderung mit **Undo starter game** entfernen.

Die Funktion setzt einen gültigen Startpunkt und eine leere Gameplay-Liste voraus. Findet AGC keinen geeigneten Weg, kannst du den Startpunkt verschieben oder die Objekte selbst setzen. Wechselst du den Scan mit Testboxen oder Spielobjekten, setzt **Start fresh** die Szene zurück. **Keep objects and rules** übernimmt auch Positionen, Beleuchtung und die Einstellungen unter **Walk**. **Cancel** behält die bisherige Szene.

### Ein Spiel beschreiben

Schreibe rechts im Chat **AI Prompt** einen Wunsch mit bis zu 400 Zeichen. Du kannst schon vor dem ersten Import beginnen. Dein Text bleibt beim Öffnen der ersten Szene erhalten. Fehlt ein Startpunkt, zeigt AGC im Chat, was zu tun ist.

- Über **+** findest du **Edit game**, **Objects** und **Mission**. Eine Vorlage füllt das Eingabefeld. Du kannst den Text vor der Vorschau ändern.
- **Enter** startet eine lokale Vorschau. **Umschalt+Enter** fügt eine neue Zeile ein. Für eine kostenpflichtige Vorschau wählst du ausdrücklich **Preview with OpenAI**.
- Klappe den Chat für mehr Platz ein und öffne ihn über **AI Prompt** wieder. Unter **Advanced** findest du Object, Scan, Gameplay, Walk und View.
- Die letzten Nachrichten bleiben für die aktuelle Szene im Arbeitsspeicher. AGC speichert den Chatverlauf nicht und schickt bei einer Anfrage nur den aktuellen Prompt an OpenAI.

1. Lade einen Scan oder wähle **Try example**. Öffne **AI Prompt** und schreibe «Erstelle ein Spiel mit drei Kristallen und einem patrouillierenden Gegner.»
2. Drücke **Enter** für die Vorschau auf der Karte. Prüfe die gestrichelte Route und die Platzierung der Gegner. Bei **Replace gameplay** ersetzt der Vorschlag alle bisherigen Spielobjekte und Regeln. **Discard** verwirft ihn.
3. Übernimm den Vorschlag und starte **Game Test**. Wenn dich ein Gegner berührt, kehrst du mit den gesammelten Kristallen zum Start zurück. Musst du dort das Spiel beenden, verlasse die Zielzone kurz und kehre zurück.
4. Mit **Esc** kommst du zurück. **Undo** und **Redo** bewegen dich durch die letzten 20 übernommenen Prompt-Änderungen. Manuelle Änderungen am Spiel, an der Karte oder Beleuchtung sowie ein Projektwechsel löschen diesen Verlauf. «Füge einen Gegner hinzu», «Lass alle Gegner langsam verfolgen» und «Entferne alle Gegner» verändern die Gegner im vorhandenen Spiel. Einzelne Gegner lassen sich unter **Gameplay** bearbeiten.

### Ein Spiel Schritt für Schritt ändern

Öffne **Try example → AI Prompt** und bestätige jede Vorschau einzeln.

1. «Erstelle ein Spiel mit zwei Sternen und einer Wache.» Prüfe die neue Route, bevor du das bisherige Spiel ersetzt.
2. «Füge einen Verfolger hinzu.»
3. «Mach nur den zweiten Gegner schneller.» Nur der Verfolger beschleunigt. «Faster» und «slower» ändern das aktuelle Tempo im Bereich von 0,1 bis 4 m/s.
4. «Füge eine Schatztruhe hinzu.» AGC erweitert eine passende Route, sofern ein weiterer sicherer Weg möglich ist. Wähle für andere Positionen die manuelle Bearbeitung.

Mit «Verwandle die Umgebung in eine Nachtlandschaft» oder **Night** kannst du die Beleuchtung vor der Übernahme testen. «Mach es Tag» setzt sie auf Tageslicht zurück. Alle vier Schritte sowie Beleuchtungsänderungen sind auch ohne OpenAI möglich.

«Star 2» bezeichnet den sichtbaren Namen, «the second star» den zweiten Stern in der aktuellen Liste. Nach einer Löschung können das unterschiedliche Sterne sein. Dasselbe gilt für «Gegner 2» und «der zweite Gegner». Bei mehrdeutigen Namen wähle das Objekt unter **Gameplay**.

Auch diese englischen Befehle funktionieren lokal.

| Befehl | Ergebnis |
| --- | --- |
| «Add a checkpoint» oder «Add a checkpoint at Star 2» | AGC platziert eine blaue Flagge automatisch oder beim Stern mit dem Namen «Star 2». |
| «Turn this into a timed race» | Das Spiel erhält ein Zeitlimit von 60 Sekunden. |
| «Make it a 45-second race» | Das Limit wechselt auf 45 Sekunden. Möglich sind 10–600 ganze Sekunden. |
| «Remove the timer» | Das Spiel wechselt zurück zu **Classic**. |

Das gilt auch für Sammelregeln. «Wenn ich die 1. Münze einsammle, deaktiviere den 2. Gegner» verwendet die Reihenfolge. «Deaktiviere Gegner 2, wenn ich die Münze einsammle» verwendet den Namen des Gegners.

«Setze eine Münze» erweitert eine passende bestehende Route. Sammelregeln funktionieren in beiden Satzstellungen, etwa «Deaktiviere die Wache, wenn ich den Stern einsammle». Teile unterschiedliche Änderungen wie das Einfügen einer Münze und das Beschleunigen eines Gegners auf zwei Vorschauen auf.

**Gameplay → Appearance** bietet für Sammelobjekte Kristall, Münze, Stern und Schatztruhe. Bei mehrdeutigen Auswahlen fragt AGC nach einem präziseren Befehl. Du kannst mehrere Gruppen auf einmal anlegen, etwa «Füge eine Wache und zwei Verfolger hinzu». Nenne für jede Gruppe eine Zahl oder einen Artikel. Passt ein Teil der Liste nicht, bleibt die Szene unverändert. Ein Ziel nach einem Sammelobjekt setzt standardmässig alle Funde voraus. **Game readiness** warnt vor Sofortsiegen, Gegnerkontakt am Start und fehlendem Boden bei benötigten Schaltern.

Bei einer offenen Spielidee wie «Eine spannende Schatzsuche für meine Freunde» kann ein verbundenes Modell die Zusammenstellung vorschlagen. Die Vorschau zeigt, ob du das bisherige Spiel ersetzen würdest. AGC gleicht konkrete Angaben zu Anzahl, Gegnertyp und Tempo mit der Modellantwort ab. Widersprüchliche Vorschläge lassen sich nicht übernehmen. Verwende für lokale Befehle konkrete Mengen und die unterstützten Objekttypen.

### Schatzsuche ohne API-Schlüssel

1. Wähle **Try example → AI Prompt → + → Edit game → Treasure run** und drücke **Enter** für die Vorschau. Die lokale Eingabe «Erstelle ein Spiel mit einem Stern, einer Münze, einer Schatztruhe und einer Wache» erzeugt dieselbe Szene. **Replace gameplay** ersetzt das bisherige Spiel auf der Insel.
2. Wähle **+ → Edit game → Star switch** oder schreibe «Wenn ich den Stern einsammle, deaktiviere die Wache.» Nach der Übernahme steht die neue Regel beim Stern unter **Gameplay**. Bei mehreren Sternen oder Wachen nenne ihre Reihenfolge, etwa «den zweiten Stern» oder «die erste Wache».
3. Mit **+ → Edit game → More → Night** kannst du eine Nachtvariante übernehmen. Starte **Game Test**, gehe mit **W** über die Brücke und kehre nach allen drei Fundstücken mit **S** zurück. Beim Einsammeln des Sterns verschwindet die Wache bis zum Neustart.

Gehe zur blauen Flagge. Bei Bodenkontakt merkt sich AGC dort deine sichere Position. Wenn du abstürzt oder gefangen wirst, kehrst du mit deinem Fortschritt dorthin zurück. Die Uhr läuft weiter. Ein Neustart löscht den Fortschritt.

Unter **Play mode** wählst du **Classic** oder ein Zeitrennen mit 30, 60 oder 120 Sekunden als Vorgabe für Projekt und Export. **Change mode** im exportierten Spiel gilt nur für die laufende Sitzung. **Sound off** aktiviert Klangeffekte. **Pause** oder **P** unterbricht das Spiel. Bei einem Tabwechsel oder geöffneten Dialog hält auch die Uhr an.

![Pine Island mit Schatzsuche und dem nächsten Entwurf im Chat](docs/assets/agc-prompt-en.png)

**On-device AI** nutzt auf unterstützten Macs das lokale Systemmodell von Apple. Starte AGC mit `npm run dev` oder nach dem Build mit `npm run preview`. Dafür müssen das Modell und die Swift-Entwicklerwerkzeuge auf dem Gerät verfügbar sein. Auf statischem Hosting und ohne lokales Modell zeigt **Commands** den regelbasierten Modus an. Probiere die Beispielschaltflächen oder kurze Befehle. Alle drei Modi bearbeiten Sammelspiele und Gegner. Die lokale Spracheingabe kann einzelne Sammelregeln anlegen. Eigene Skripte und externe Dateien sind in KI-Entwürfen nicht erlaubt.

### Die Szene dekorieren

Wähle **Try example** und schreibe «Füge zwei Bäume und eine Bank hinzu» in den Chat. Über **+ → Objects → All object presets** findest du 16 kostenlose Vorlagen. Ist OpenAI verbunden, wähle **Preview locally** für eine kostenlose Vorschau. Prüfe die Platzierung und wähle **Apply changes**.

Für einen eigenen Entwurf wähle **+ → Objects → Windmill · AI** oder schreibe «Baue einen kleinen Leuchtturm mit rotem Dach». Mit **Preview with OpenAI** forderst du ein Modell aus einfachen 3D-Formen an. Das kann auch dann API-Guthaben kosten, wenn du den Entwurf verwirfst. Erscheint ein Update-Hinweis, beende AGC Local, lade das aktuelle Paket herunter und starte die neue Kopie.

Wähle eine Dekoration in der Szene oder unter **Placed objects**. **Focus** zeigt sie aus der Nähe. Aktiviere eine der beiden **Move**-Schaltflächen. Ziehen dreht die Kamera. Ein Klick oder Tippen auf begehbaren Boden setzt die Dekoration an die neue Stelle. Mit **Esc** oder **Cancel move** brichst du ab. Um den ganzen Scan zu verschieben, wähle zuerst den Scan aus.

**Rotate** dreht das Objekt um 45°, **Size** ändert die Grösse und **Remove** entfernt es. Mit **Undo** stellst du das entfernte Objekt samt Auswahl wieder her. Bei **Review objects** zeigt AGC die betroffenen Objekte an. Mit **Reposition** kannst du die markierte Dekoration vom Start, der Route oder anderen Objekten wegrücken.

Du kannst durch die Dekoration gehen. Sie hat keine eigenen Spielregeln. Gib direkt danach einen separaten Spielwunsch wie «Add a guard» ein. AGC erkennt den Wechsel und behält deinen bisherigen Entwurf. Auf dem Handy zeigt **View scene** die 3D-Vorschau. Über **Preview · Review changes** kommst du zur Bestätigung zurück.

### Eine Mission entwerfen

Öffne **Try example → AI Prompt → + → Mission**. Alle drei Beispiele funktionieren ohne Schlüssel. Bei **Treasure relay** sammelst du Münze, Stern und Truhe in 45 Sekunden. Bei **Moonlight escape** weckt der Stern einen Verfolger. Bei **Guard switch** deaktiviert der Stern eine Wache, während die Patrouille aktiv bleibt. Die Sekundenangabe in den zeitlich begrenzten Vorlagen kannst du ändern.

Prüfe den Vorschlag und wähle **Replace gameplay**. **Undo** setzt Objekte, Regeln, Zeitlimit und Beleuchtung zusammen zurück. Mit OpenAI kannst du eine eigene Sammelmission beschreiben. AGC kombiniert bis zu fünf Fundstücke, vier Gegner, einen Kontrollpunkt, Licht und Zeitlimit. Prüfe vor dem Übernehmen, ob der Entwurf deiner Idee entspricht. Die Platzierung erfolgt lokal. Eine Anfrage kann auch dann Guthaben verbrauchen, wenn der Entwurf auf der Karte keinen Platz findet.

Wenn AGC einen Ort erkennt, öffne **+ → Edit game → Place at a landmark**. Wähle den Ort und das gewünschte Objekt, dann **Use in prompt**. Beispiele sind «Place a guard by the door» und «Add a checkpoint at the bridge». AGC prüft den direkten Zugang zu benannten GLB-Objekten. Vorschläge aus der Geometrie sind mit **Possible** gekennzeichnet. Prüfe sie in **Game Test**. Bei einer frei platzierten Münze ausserhalb der Route fällt die bisherige Wegführung weg. Für eine genaue Position steht **Gameplay** zur Verfügung.

### OpenAI mit eigenem Schlüssel (optional)

1. Wähle **Set up OpenAI** oder überspringe den Schritt mit **Skip**. Über **AI setup** oben rechts kommst du später wieder zur Einrichtung.
2. Wenn du die statische Ausgabe dieser Version verwendest, erhältst du über **Download AGC Local** den lokalen Editor. Sichere zunächst die Projektdatei und die Original-GLB. Wenn **Download for Mac** angeboten wird, entpacke das ZIP und öffne [AGC Local](docs/MAC.md). Node.js ist darin enthalten. Beim portablen ZIP benötigst du [Node.js 22 oder neuer](https://nodejs.org/). Unter Windows öffnest du **Start AGC.cmd**. macOS kann das unsignierte Startskript blockieren. Bei einer vertrauenswürdigen Kopie kannst du im entpackten Ordner im Terminal `node agc.mjs --open` ausführen. Kostenlose Befehle funktionieren direkt auf der Website. Wähle dort **Open Project**, um die Szene weiterzubearbeiten. Wer AGC mit `npm run dev` oder `npm run preview` startet, kann diesen Schritt überspringen.
3. Klicke im lokalen Editor auf **Set up OpenAI**. Füge deinen [eigenen OpenAI-Projektschlüssel](https://platform.openai.com/api-keys) ein oder wähle über **Import .txt** eine kleine Datei, die nur den Schlüssel enthält. Für einen ersten Versuch kannst du **Limit this session to one OpenAI request** einschalten. Bestätige mit **Use OpenAI**. Halte Schlüsseldateien ausserhalb des Projektordners.
4. Wähle **Try example → AI Prompt** und beschreibe dein Spiel. Mit **Preview locally** bleibt die Eingabe auf dem Gerät. Ausschliesslich **Preview with OpenAI** sendet den Prompt an [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna). Nach dem Import ist dein Schlüssel ungeprüft. Die erste erfolgreiche OpenAI-Vorschau bestätigt die Verbindung. Vorschauen mit OpenAI können [API-Guthaben](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) kosten, auch wenn du den Vorschlag verwirfst. Die Abrechnung ist vom ChatGPT-Abo getrennt.
5. AGC zeigt an, wie viele Anfragen du in diesem Tab gestartet hast. Bei aktivem Limit zählt auch ein abgebrochener oder fehlgeschlagener Versuch. Danach bleiben lokale Befehle verfügbar. Das Limit gilt für die aktuelle Sitzung und legt keinen Geldbetrag fest. Nach einer Einzelanfrage kannst du über **OpenAI → Reconnect** deinen Schlüssel erneut eingeben. Der vorherige Prompt wird dabei nicht erneut gesendet.
6. Über **OpenAI → Disconnect** entfernst du den Schlüssel. Eine fertige Vorschau kannst du weiterhin übernehmen oder verwerfen. Nach einem Neuladen musst du den Schlüssel neu eingeben.

**Szene im Web-Editor offen lassen.** Wenn der Start der aktuellen AGC-Local-Version die Adresse `http://127.0.0.1:41683/agc/` anzeigt, wähle im Web-Editor **AI setup → Use AGC Local for this tab**. Klicke auf **Preview with OpenAI**. Prüfe im lokalen Fenster den Prompt, importiere dort den Schlüssel und bestätige diese einzelne Vorschau. Der Web-Editor erhält den geprüften Spielplan. Bei einem anderen Port oder blockierten Pop-ups kannst du direkt im lokalen Editor arbeiten.

Unter **Edit game** prüft AGC konkrete Befehle vor dem Senden kostenlos auf dem Gerät, unter anderem die Platzierung und die Objektgrenzen. Scheitert die Prüfung, bleibt dein Anfragelimit unberührt. Befehle für Orte, Zeitlimits und Kontrollpunkte bleiben lokal. Liegt die geschätzte Mindestzeit über dem Zeitlimit, blockiert AGC den spielbaren Export. Hindernisse und Umwege können weitere Zeit kosten.

Der lokale Dienst hält den Schlüssel im Arbeitsspeicher. Jeder Tab erhält eine eigene zufällige Sitzungskennung. Nach 30 Minuten ohne Anfrage löscht der Dienst die Sitzung automatisch. AGC merkt sich die Einführung und lokale Projektentwürfe pro Browseradresse. Bei belegtem Standardport startet AGC Local an einer anderen Adresse mit getrennten Einstellungen. Speichere den Schlüssel auch im Passwortmanager nur, wenn du das ausdrücklich möchtest.

Nur der lokale Dienst spricht mit der OpenAI Responses API. Er sendet den Prompt mit festen Anweisungen und einem Antwortformat, ohne Scan, Projektdatei oder bisherigen Chatverlauf. AGC setzt `store: false`. Für die Verarbeitung bei OpenAI gelten die [Hinweise zur API-Datennutzung](https://developers.openai.com/api/docs/guides/your-data). AGC prüft den Vorschlag anhand der erlaubten Felder für den gewählten Modus und berechnet Positionen und Wege auf deinem Gerät. Bei einem Fehler erfolgt kein automatischer weiterer API-Aufruf. Projekt und spielbares ZIP enthalten weder Schlüssel noch Prompt.

### Selbst gestalten

1. Importiere und richte einen Scan aus. Prüfe die Bewegung mit **Walk Test**.
2. Füge in **Gameplay** einen **Trigger**, ein **Collectible** und ein **Goal** hinzu.
3. Platziere die Objekte über Position und XYZ-Grösse. Trigger und Ziele sind nicht solide.
4. Ergänze am Trigger eine Regel: **Player enters zone → Show message**.
5. Aktiviere beim Ziel **Require all collectibles**, wenn zuerst alle Sammelobjekte nötig sind.
6. Starte **Game Test**, sammle das Objekt und erreiche das Ziel.

Der HUD zeigt Sammelfortschritt, erfüllte Aufgaben, Zeit und Regelmeldungen. **Restart game** setzt den Lauf zurück. Die Regeln benötigen keinen JavaScript-Code.

<details>
<summary>Verfügbare Ereignisse und Aktionen</summary>

| Ereignis | Verfügbare Aktionen |
| --- | --- |
| Player enters zone | Show message, Activate object, Deactivate object, Mark objective complete, Finish game |
| Player leaves zone | Dieselben Aktionen |
| Collectible collected | Dieselben Aktionen |

Eine **Finish game**-Regel ist ein eigener Gewinnpfad. Sie kann die Sammelbedingung eines Ziels umgehen. Das Aktivieren eines Triggers erzeugt keine rekursive Ereigniskette.

Exakte Kontaktregeln, Reihenfolge und Validierung: [Gameplay-Referenz](docs/TECHNICAL_GUIDE.md#make-a-small-game-without-code).

</details>

<a id="controls"></a>

## Steuerung

| Modus | Eingabe oder Werkzeug | Wirkung |
| --- | --- | --- |
| Editor | Move / Rotate / Scale | Gewähltes Objekt bearbeiten |
| Editor | Focus / Ground / Reset | Kamera fokussieren, Objekt absetzen oder Import-Transform wiederherstellen |
| Walk / Game Test | WASD oder Pfeiltasten | Auf der X/Z-Ebene bewegen |
| Walk / Game Test | Pfeile und Jump auf dem Touchscreen | Bewegen und springen |
| Walk / Game Test | Leertaste | Vom Boden abspringen |
| Game Test / Export | P / Pause | Spiel und Uhr anhalten oder fortsetzen |
| Walk / Game Test | R / Respawn | Zum Start zurückkehren; im Game Test auch den Lauf zurücksetzen |
| Walk / Game Test | Esc / Back to Editor | Zur Bearbeitung zurückkehren |
| Physics Test | Objekt anklicken und ziehen | Dynamisches Objekt bewegen und loslassen |

Gameplay-Bearbeitung ist während eines Tests gesperrt.

## Projekte speichern

**Save Project** lädt `scene.agc` herunter. Das Projekt enthält Einstellungen und Rezepte; die GLB-Geometrie ist **nicht eingebettet**. Bewahre `.agc` und die ursprüngliche `.glb` gemeinsam auf.

**Open Project** prüft zuerst die Einstellungen und verlangt bei Scans die ursprüngliche GLB-Datei. Dateiname und Grösse müssen passen; auf HTTPS oder localhost wird zusätzlich ein gespeicherter SHA-256-Wert geprüft, sofern vorhanden.

- AGC öffnet [Projektversionen 1–9](AGC_PROJECT_FORMAT.md) und speichert im ältesten passenden Format. Dekorationen erfordern **v9**. Ohne Dekorationen erfordert ein Kontrollpunkt oder Zeitlimit **v8**, Mondlicht oder besondere Sammelformen **v7**, eine Route oder Gegner **v6**. Alle anderen Projekte verwenden **v5**.
- **Drafts** sichert ungespeicherte Einstellungen im aktuellen Browser. Darin stehen auch Dateinamen, Objektnamen und Regeltexte. Scan, Prompt und API-Schlüssel gehören nicht zum Entwurf. Mit **Recover draft → Restore** und der Original-GLB kannst du nach einem Neuladen weiterarbeiten. Die Sicherung lässt sich im Entwurfsdialog deaktivieren.
- Bei einem Projektwechsel mit offenen Änderungen kannst du zuerst eine Kopie herunterladen, verwerfen oder abbrechen. Kontrolliere nach **Save Project** im Downloadordner, ob die Datei angekommen ist. Der Browser bestätigt AGC den Abschluss nicht zuverlässig. Ohne lokale Sicherung bleiben offene Änderungen geschützt.
- Bei aktivierten Entwürfen zeigt **Drafts → Last download → Recover copy** die letzte Downloadkopie jeder bearbeiteten Szene. Beim Wechsel der Szene oder des Tabs bleibt die vorherige Kopie erhalten. Pro Browserprofil und Adresse sind bis zu acht Kopien möglich, sofern genügend Speicherplatz frei ist. Ist die Liste voll, lösche eine ältere Kopie. Beim Ausschalten werden die Downloadkopien und aktiven Entwürfe in offenen Tabs entfernt. Ältere Entwürfe löschst du einzeln. Bewahre eigene Sicherungen der Projektdatei und des Scans auf.
- Ein anderer Tab kann einen Entwurf als eigene Kopie wiederherstellen. Ändert sich die Vorlage während der Dateiauswahl, bricht AGC die Wiederherstellung ab. Öffne **Drafts** erneut und wähle die aktuelle Version.
- Laufzeitfortschritt, gesammelte Objekte und Gewinnzustand werden nicht exportiert.
- Eine fehlgeschlagene Validierung ersetzt die bestehende Szene nicht.

Details: [AGC_PROJECT_FORMAT.md](AGC_PROJECT_FORMAT.md).

<a id="checks"></a>

## Entwicklung

| Baustein | Aufgabe | Version im Projekt |
| --- | --- | --- |
| Three.js | Darstellung, GLB-Import und Editor-Werkzeuge | `0.180.0` |
| cannon-es | Separater Physiktest | `0.20.0` |
| meshoptimizer | Fehlerbegrenzte Geometrievereinfachung | `1.3.0` |
| Vite | Entwicklung und statischer Build | `8.4.0` |
| Playwright | Browser-Regressionstests | `1.63.0` |

Die Versionen stehen in [package.json](package.json).

```sh
# Chromium einmalig für die Browser-Tests installieren.
npx playwright install chromium

npm test
npm run build
npm run preview
```

Die Vorschau liegt normalerweise unter **http://localhost:4173/agc/**. Der [Pages-Workflow](.github/workflows/pages.yml) baut `main` und veröffentlicht `dist/`. Sein Badge zeigt den Deployment-Workflow, nicht die vollständige Testabdeckung.

<details>
<summary>Quellcode und weitere Prüfungen</summary>

| Pfad | Aufgabe |
| --- | --- |
| `src/main.js` | Szene, Import und Editor-Ablauf |
| `src/scan-cleanup.js`, `src/scan-editor.js` | Analyse, Cleanup, Crops und Varianten |
| `src/scan-optimize.js`, `src/scan-intelligence.js` | Optimierung, Proxy-Abstimmung und HUD |
| `src/walk.js`, `src/walk-regions.js` | Bewegung, Kollisionsprüfung und Regionen |
| `src/gameplay.js`, `src/gameplay-editor.js` | Spielregeln und Bearbeitung |
| `src/starter-game.js`, `src/player-model.js` | Wegprüfung, automatisches Minispiel und Spielfigur |
| `src/game-prompt.js`, `src/prompt-editor.js`, `src/pickup-rule.js` | Spielvorschläge, lokale Sammelregeln, Vorschau und Verlauf |
| `src/scenery-intent.js`, `src/scenery.js`, `src/scenery-controls.js` | Dekorationen anfordern, lokal platzieren und bearbeiten |
| `scripts/local-prompt.js`, `scripts/game-prompt.swift` | Optionales Sprachmodell auf dem Mac |
| `src/openai-settings.js`, `scripts/openai-prompt.mjs` | Optionale OpenAI-Sitzung im lokalen Editor |
| `scripts/portable-editor.js`, `scripts/portable-server.mjs` | Download für den lokalen Editor |
| `src/enemies.js`, `src/enemy-model.js` | Platzierung, Verhalten und Darstellung der Gegner |
| `src/project.js` | Projektformat und Validierung |
| `tests/`, `scripts/` | Regressionstests, Produktionsprüfungen und Benchmarks |

Synthetischer Walk-Benchmark:

```sh
node scripts/benchmark-walk.js
```

Produktionsprüfung der veröffentlichten App mit generierter Testgeometrie:

```sh
node scripts/verify-production.js https://linobr.github.io/agc/
node scripts/verify-gameplay.js https://linobr.github.io/agc/
```

Ein erfolgreicher Test ersetzt keine Abnahme beliebiger Scans oder eine Messung auf echten Mobilgeräten.

</details>

## Status und Grenzen

AGC ist ein **MVP für die Szenenbearbeitung**. Im aktuellen Stand gelten unter anderem:

| Grenze | Bedeutung |
| --- | --- |
| Ein Scan pro Projekt | Import einer GLB-Datei; maximal 250 MiB |
| Cleanup bis 600’000 Dreiecke | Für unterstützte statische Meshes; dichtere Scans sind eingeschränkt |
| Walk-Eingabe bis 100’000 Dreiecke | Weitere Dichte-, Regions- und Spawn-Grenzen gelten zusätzlich |
| Dekorationen | Bis zu 8 pro Anfrage und 48 pro Szene, 1–16 Formen pro eigenem Entwurf |
| `.agc` bis 2 MiB | Einstellungen und Rezepte, kein eingebetteter Scan |
| Spielbares ZIP | Bis 16 MiB eine eigenständige `index.html`. Bei grösseren Scans bis 250 MiB beide Dateien entpacken, `index.html` öffnen und die mitgelieferte `scan.glb` wählen. |
| Keine vollständige Scan-Reparatur | Löcher, Texturen und fehlerhafte Geometrie benötigen eigene Prüfung |

Animierte oder instanzierte Meshes, dünne Flächen, falsche Skalierung und dichte Vegetation können Analyse oder Begehbarkeit begrenzen. Die Zielzahlen der Optimierung sind keine garantierten Ergebnisse. Die tatsächliche Bildrate hängt von Gerät, Browser und Szene ab.

**Game readiness** prüft den Startpunkt und die Siegbedingungen. Deaktiviert ein Pflichtobjekt das einzige Ziel dauerhaft, blockiert AGC den Export. Bei möglichen Hindernissen auf dem direkten Weg erscheint ein Hinweis. Wähle ihn aus und prüfe im **Game Test**, ob es einen Umweg gibt. Die Wandprüfung arbeitet mit Stichproben.

Während des Spiels bleiben eigene Meldungen und Richtungshinweise getrennt sichtbar. Bei niedriger Decke oder einem Ziel ausserhalb des Blickfelds zeigt der Pfeil die nächste Laufrichtung. Die Meterangabe ist der horizontale Abstand zum Ziel.

**Export playable ZIP** enthält den vollständigen Originalscan. Bei separat enthaltener GLB prüft der Spieler die Datei mit SHA-256, bevor das Spiel startet. Die [Beispielszene ist direkt spielbar](https://linobr.github.io/agc/play/example/).

Auch ausgeblendete und zugeschnittene Bereiche bleiben im Originalscan enthalten. Entferne private Bereiche vor dem Import dauerhaft aus der GLB, bevor du das Spiel teilst. Übernimm oder verwirf offene Vorschauen vor dem Export. **Cancel export** stoppt die Vorbereitung. Wenn du währenddessen die Szene wechselst oder Spielregeln bearbeitest, verwirft AGC die veraltete Ausgabe.

Beim Scanimport und Projektöffnen zeigt AGC den Fortschritt der Analyse. **Cancel analysis** bricht die Analyse ab und behält die aktuelle Szene. Die [technische Referenz](docs/TECHNICAL_GUIDE.md#share-a-playable-zip) beschreibt den Export.

## Dokumentation

| Du suchst … | Einstieg |
| --- | --- |
| Exaktes Verhalten, Algorithmen und Grenzwerte | [Technische Referenz](docs/TECHNICAL_GUIDE.md) |
| JSON-Felder, Validierung und Migration | [Projektformat](AGC_PROJECT_FORMAT.md) |
| Bisherige Prüfungen und Entwicklungsstand | [Arbeitsprotokoll](AGC_PROGRESS.md) |
| Konkrete Daten hinter dem Diagramm | [Geometrie-Beispiel](docs/assets/geometry-sample.json) |

Die private Scan-Quelldatei, Zugangsdaten und lokale Prüfartefakte gehören nicht ins Repository. AGC steht unter der [ISC-Lizenz](LICENSE). Abhängigkeiten behalten ihre jeweiligen Lizenzen.
