# AGC · Automatic Game Creator

[Read in English](README.md)

<p align="center">
  <img src="docs/assets/agc-hero.de.svg" width="100%" alt="Vom GLB-Import über die Geometrieprüfung bis zum Test der eigenen Spielregeln im Browser." />
</p>

<p align="center">
  <strong>Vom 3D-Scan zum spielbaren Level im Browser.</strong><br />
  Lade einen 3D-Scan, beschreibe dein Spiel auf Deutsch oder Englisch und teste es auf deiner Karte. Der Einstieg funktioniert ohne Konto und ohne API-Schlüssel.
</p>

<p align="center">
  <a href="https://linobr.github.io/agc/"><strong>App starten ↗</strong></a>
  &nbsp;·&nbsp; <a href="https://linobr.github.io/agc/windows.html">Windows-Schnellstart</a>
  &nbsp;·&nbsp; <a href="#beispielszene-spielen">Beispielszene spielen</a>
  &nbsp;·&nbsp; <a href="#die-szene-dekorieren">3D-Bibliothek</a>
  &nbsp;·&nbsp; <a href="#openai-mit-eigenem-schlüssel-optional">OpenAI testen</a>
  &nbsp;·&nbsp; <a href="#schnellstart">Lokal starten</a>
  &nbsp;·&nbsp; <a href="#geometrie-in-zahlen">Geometrie in Zahlen</a>
  &nbsp;·&nbsp; <a href="docs/TECHNICAL_GUIDE.md">Technische Referenz</a>
</p>

<p align="center">
  <a href="https://github.com/linobr/agc/actions/workflows/pages.yml"><img src="https://github.com/linobr/agc/actions/workflows/pages.yml/badge.svg" alt="Status des GitHub-Pages-Workflows" /></a>
  <img src="https://img.shields.io/badge/Status-MVP-8b9dff?labelColor=101827" alt="Entwicklungsstand MVP" />
  <img src="https://img.shields.io/badge/Dateiformat-GLB%20%2B%20AGC%20v17-56e4cf?labelColor=101827" alt="GLB und AGC-Projekte bis v17" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-56e4cf?labelColor=101827" alt="Lokale Entwicklung mit Node.js ab Version 22" />
</p>

<table>
  <tr>
    <td width="33%" valign="top"><strong>01 · Original erhalten</strong><br /><br />Bereinige, beschneide oder vereinfache deinen Scan. Die Quelldatei bleibt unverändert.</td>
    <td width="33%" valign="top"><strong>02 · Szene gestalten</strong><br /><br />Wähle aus 833 mitgelieferten Modellen oder beschreibe deine Idee im Chat. Prüfe jede Änderung vor dem Übernehmen.</td>
    <td width="33%" valign="top"><strong>03 · Spiel testen</strong><br /><br />Lege ein Ziel fest, setze Sprungfelder und exportiere das fertige Spiel als ZIP für den Offlinebetrieb.</td>
  </tr>
</table>

[Vorschau](#vorschau) · [Funktionsumfang](#funktionsumfang) · [Workflow](#workflow) · [Erstes Minispiel](#dein-erstes-minispiel) · [Speichern](#projekte-speichern) · [Entwicklung](#entwicklung) · [Grenzen](#status-und-grenzen)

## Vorschau

<p align="center">
  <img src="artifacts/agc-start.png" width="100%" alt="Der AGC-Editor zeigt eine Vorschau von Pine Island neben Import und Beispielstart." />
</p>

<details>
<summary>Weitere dokumentierte Ansichten</summary>

| Scan und vereinfachter Collider | Separater Physiktest |
| --- | --- |
| ![Scan mit Collider-Overlay](artifacts/agc-scan-collider.png) | ![Physiktest mit Testobjekten](artifacts/agc-physics.png) |

Diese beiden Aufnahmen stammen aus einer früheren Version. Die private GLB-Quelldatei gehört nicht zum Repository.

</details>

## Funktionsumfang

| Bereich | Was du damit machen kannst |
| --- | --- |
| **Import und Ausrichtung** | Ein 3D-Modell laden, verschieben, drehen, skalieren und am Boden ausrichten. |
| **Scan-Aufbereitung** | Komponenten analysieren, getrennte Fragmente bereinigen und Crop-Schritte mit Vorschau und Undo anwenden. |
| **Optimierung** | Original, Cleaned und Optimized vergleichen und eine vereinfachte Geometrie für die Kollision erzeugen. |
| **Walk Test** | Zusammenhängende begehbare Regionen, Steigung, Stufenhöhe und Spawn prüfen. |
| **Create starter game** | Eine Route mit Kurven und 1–5 Kristallen prüfen, ein Rückkehrziel setzen und direkt spielen. |
| **AI Prompt** | Lokale Befehle ausprobieren oder mit OpenAI Fragen stellen und mehrere Änderungen kombinieren. Vorschläge vor der Übernahme prüfen, verwerfen oder später rückgängig machen. |
| **3D library** | 833 mitgelieferte Modelle und bei Bedarf 3’069 weitere zum Herunterladen durchsuchen. Platzierten Modellen eine Rolle im Spiel geben. |
| **Sprungfelder** | Eine begehbare Stelle im Scan anklicken oder AGC einen freien Platz suchen lassen. |
| **Gegner** | Bis zu acht Gegner einzeln einstellen. Sie können Wache halten, patrouillieren oder die Spielfigur verfolgen. |
| **Game Test** | Spawn und Siegbedingungen prüfen. Bis zu 100 Gameplay-Objekte mit jeweils bis zu acht deklarativen Regeln testen. |
| **Physics Test** | Statische und dynamische Objekte mit vereinfachten Cannon-Kollisionskörpern ausprobieren. |
| **Projekte** | Einstellungen als `.agc` speichern und mit dem Originalmodell oder seiner GLB-Kopie wieder öffnen. |

Dein Scan bleibt auf deinem Gerät. Standardmässig verarbeitet AGC Befehle lokal. Nur wenn du **Preview with OpenAI** wählst, kann AGC deinen Text über AGC Local an OpenAI senden und API-Guthaben verbrauchen. Ein exportiertes Spiel enthält den vollständigen Originalscan mit Geometrie und Texturen. Prüfe vor dem Teilen auch ausgeblendete Bereiche.

## Workflow

![Der Datenfluss vom unveränderten Original zu verschiedenen Darstellungsvarianten und zum Kollisionsproxy.](docs/assets/agc-workflow.de.svg)

Ein kleineres sichtbares Mesh garantiert keine begehbare Szene. Walk Test und Game Test prüfen die ausgewählte Kollisionsgeometrie zusätzlich auf Regionen, Spawn und lokale Dichte. Der separate Physics Test verwendet vereinfachte Kollisionskörper.

## Beispielszene spielen

Auf **Pine Island** führt eine Holzbrücke zum goldenen Kristall. Sammle ihn ein und kehre zum grünen Ziel zurück. Die Insel ist eine frei nutzbare, [im Projekt erzeugte 3D-Szene](scripts/build-island.js) unter der [ISC-Lizenz](LICENSE).

1. Öffne die [Browser-App](https://linobr.github.io/agc/) und wähle **Try example**. Speichere deine aktuelle Szene vorher, wenn du sie behalten möchtest.
2. Starte **Game Test**. Gehe mit **W** oder **↑** bis zur Anzeige **Collectibles: 1 / 1**. Gehe mit **S** oder **↓** zurück zum Ziel. Bei Erfolg erscheint **Game complete!**.

![Spieltest auf Pine Island mit Spielfigur, Kristall und Leuchtturm](artifacts/agc-pine-island.png)

Über **Download original GLB** kannst du die Insel zusammen mit dem über **Save Project** gespeicherten Projekt aufbewahren. Die beiden [Inseldateien](public/examples/) liegen auch im Repository.

Für den manuellen Import des bisherigen **Testraums** lade [production-game.agc](https://linobr.github.io/agc/examples/production-game.agc) und [generated-scan.glb](https://linobr.github.io/agc/examples/generated-scan.glb) herunter. Behalte beide Dateinamen bei. Wähle **Open Project** für die `.agc` und dann **Choose original GLB** für den Scan.

<a id="run-locally"></a>

## Schnellstart

Für die [Browser-App](https://linobr.github.io/agc/) genügt ein Browser mit WebGL 2. Wenn du deinen eigenen API-Schlüssel verwenden möchtest, folge der [Anleitung für AGC Local](#openai-mit-eigenem-schlüssel-optional).

Für die Entwicklung aus dem Quellcode benötigst du zusätzlich Node.js 22 oder neuer und npm.

```sh
git clone https://github.com/linobr/agc.git
cd agc
npm ci
npm run dev
```

Öffne den [lokalen Editor](http://127.0.0.1:5173/agc/). Wenn du einen anderen Port verwendest, folge der von Vite angezeigten Adresse mit dem Pfad `/agc/`.

Verwende eine einzelne Datei mit Flächen. AGC öffnet **GLB bis 250 MiB** und konvertiert **eingebettetes glTF 2.0, OBJ, STL, PLY und OFF bis 32 MiB** lokal. Externe Texturen, Begleitdateien und reine Punktwolken werden nicht unterstützt. Verwende für Texturen eine GLB oder glTF mit eingebetteten Daten.

1. Wähle **Import 3D model** oder ziehe die Datei in die Ansicht.
2. Prüfe vor dem Platzieren von Objekten **Advanced → Walk → Scan size**. Raumscans in Metern behalten den Massstab 1:1. Bei unklaren Einheiten vergleiche die Anzeige mit einem bekannten Mass. Gib unter **Longest side (m)** die längere horizontale Seite in Metern ein und wähle **Set size**. Mit **Undo size** machst du die Änderung rückgängig.
3. Vergleiche unter **Advanced → Scan** das Original mit der bereinigten und der optimierten Variante.
4. Prüfe Boden und Startpunkt mit **Walk Test**. Unter **Advanced → Walk** kannst du einen anderen Startpunkt setzen.
5. [Erstelle ein Minispiel](#dein-erstes-minispiel) und teste es mit **Game Test**.

## Geometrie in Zahlen

![Zwei Balkendiagramme vergleichen die Darstellung vor und nach der Optimierung sowie den Standardproxy mit dem angepassten Kollisionsproxy.](docs/assets/agc-geometry.de.svg)

Die Werte stammen aus **einem dokumentierten Scan-Lauf vom 28.09.2026**. Sie wurden für diese README nicht neu gemessen.

| Geometrie | Dreiecke | Einordnung dieses Laufs |
| --- | ---: | --- |
| Original | 448’567 | Ausgangsgeometrie |
| Optimized | 199’999 | 55,4 % weniger Renderdreiecke |
| Standardproxy | 19’939 | Lokales Dichte-Limit verhinderte den Walk Test |
| Angepasster Proxy | 7’195 | Gültiger Spawn und Bodenkontakt bei 7’101 Dreiecken nach dem Entfernen von Duplikaten |

**Darstellung und Kollision sind unterschiedliche Messgrössen.** Die Diagramme verwenden deshalb getrennte Skalen. Das Ergebnis ist kein Hardwarevergleich und keine FPS-Zusage. Weniger Dreiecke beheben keine Löcher, defekten Texturen oder ungeeigneten Flächen.

Die Daten stehen im [Messprotokoll](AGC_PROGRESS.md) und in der [JSON-Datei mit den verwendeten Parametern](docs/assets/geometry-sample.json).

## Dein erstes Minispiel

### Mit einer Idee starten

Schreibe in der leeren Szene «Ein Waldlauf mit vier Kontrollpunkten und einem Zeitlimit von 45 Sekunden.» Wähle **Spiel erstellen** und **Jetzt spielen**. Mit **W** läufst du, mit **Space** springst du, mit **V** wechselst du die Kamera und mit **Esc** kehrst du zurück.

Probiere «Die Insel schrumpft bei jedem Sprung um 20 Prozent. Schaffe vier sichere Landungen, sammle zwei Kristalle und einen optionalen Stern.» Prüfe die Aufgaben und wähle **Spiel übernehmen**. Hole die Kristalle vor oder nach den vier Landungen. Jedes Pflichtobjekt zählt einmal. Der türkisfarbene Ring markiert den freiwilligen Bonus. **Restart** setzt alle Zähler zurück. AGC prüft bis zu acht Kristalle, Sterne, Münzen oder Truhen auf der Restfläche. Falls der Platz fehlt, wähle weniger Fundstücke oder einen kleineren Flächenverlust pro Sprung.

Für eine freie Wahl probiere «Setze drei Kristalle auf die Insel. Sammle beliebige zwei davon und lande viermal sicher. Die Insel verliert pro Sprung 20 % ihrer Fläche. Der Stern ist freiwillig.» Jedes Paar zählt. Sammle vor oder nach den Sprüngen. Der Stern und ein zweiter Besuch beim selben Kristall ersetzen keinen weiteren Fund. Öffne das Projekt mit dieser Version oder teile das Offline-Spiel.

Für ein gemischtes Ziel auf der schrumpfenden Insel probiere «Sammle Kristall A und zusätzlich einen beliebigen von B oder C. Lande viermal sicher. Die Insel verliert pro Sprung 20 % ihrer Fläche. Der Stern ist freiwillig.» Die Pfeile zeigen die Richtung von der Inselmitte aus. B und C zusammen ersetzen A nicht. Nach dem Verschieben prüft AGC auch Wege, bei denen du vor dem ersten Sprung sammelst. Bleibt der Weg ungeklärt, kannst du ihn mit **Game Test** ausprobieren. Der Export benötigt einen bestätigten Siegweg.

Für einen Kristall vor dem Inselrand halte **Sprint jump** mit dem zweiten Daumen gedrückt. Gleite mit dem ersten Daumen beim Häkchen zum Gegenpfeil. **Jump** bleibt für normale Sprünge verfügbar. [Lokalen Editor bauen, Randflug und North spielen und Export prüfen](docs/island-verification.md).

Gib auf der schrumpfenden Insel «zwei oder drei Kristalle» ein und antworte im kleinen Feld mit «drei». Bleibt bei «60 % pro Sprung» zu wenig Platz, siehst du die Restfläche und kannst etwa «25 %» antworten. AGC prüft die Änderung lokal. Erst nach deiner Bestätigung ändert sich die Insel. Wenn du die Vorschau verwirfst, kannst du die Antwort bearbeiten. Die ursprüngliche Eingabe bleibt erhalten.

Bei mehreren offenen Angaben reicht **eine Antwort pro Rückfrage**. Probiere «Zwei oder drei Kristalle und ein freiwilliger Stern. Vier sichere Landungen, pro Sprung 60 % weniger Fläche.» Antworte zuerst mit «drei», dann mit «20 %». Mit **3 Kristalle · ändern** kommst du zur ersten Antwort zurück. Erst wenn die Fundstücke und die Landungen zusammen geprüft sind, kannst du die Änderung in einem Schritt übernehmen. «Nur zwei Kristalle» ändert später die Pflichtmenge auf derselben Insel.

Nennst du für dieselbe Inselregel zwei Werte, fragt AGC vor der Vorschau nach. Bei einer eindeutigen Korrektur wie «drei statt zwei Pflichtkristalle» gilt direkt der korrigierte Wert. Pflicht und Bonus zählen getrennt. Bei 20 % Verlust pro Sprung bleiben nach vier Sprüngen 40,96 % der Startfläche.

Versuche «Weggabelung im Wald mit einer sicheren Brücke, Trittsteinen als Abkürzung und einem Bonuskristall. Der Kontrollpunkt öffnet den Ausgang.» Folge der goldenen Spur zur Brücke oder springe von den ersten beiden türkisen Steinen ab. Geh auf der anderen Seite zur Flagge in der Mitte. AGC prüft beide Wege bis zum Sieg. Blockiert eine Änderung einen Weg, führt **Review gameplay** zum betroffenen Objekt. Nach einem Sturz vor der ersten Flagge bleibt der Bonuskristall erhalten. Er zählt nur einmal. Für das Tor brauchst du die Flagge. **Restart** setzt den Zähler zurück.

Die eingebauten Regeln verarbeiten bis zu 8’000 Zeichen auf Deutsch oder Englisch und prüfen den Weg bis zum Ziel mit der Spielfigur. Das Ergebnis nennt Abweichungen. Unter **Weiter bearbeiten** kannst du «Night» ausprobieren. Prüfe die Vorschau und übernimm die Änderung. **Speichern** sichert die generierte Welt ohne separate Modelldatei. **Export playable ZIP** liefert ein eigenständig spielbares Spiel.

Die Standardversion funktioniert ohne Installation. Die [optionale Web-KI](docs/web-planner.md) ist eine getrennte Konfiguration. AGC Local bleibt verfügbar.

Am Eingabefeld siehst du den Modus und die Textgrenze. Für eine neue Spielidee erlauben die eingebauten Regeln und die Web-KI 8’000 Zeichen. Der Chat über AGC Local erlaubt 400. Bei Überlänge bleibt der Entwurf im Feld und AGC sendet nichts.

### Automatisch starten

1. Importiere einen Scan mit begehbarem Boden. AGC prüft die Oberflächen und sucht einen Startpunkt.
2. Prüfe den Massstab mit **Walk Test**. Nur bei einem neuen, einzeln importierten Scan unter 1 m in allen drei Dimensionen ohne gültigen Startpunkt probiert AGC automatisch eine Kartengrösse von 40 m. Nur wenn AGC dabei einen Startpunkt findet, bleibt die Änderung bestehen.
3. Wähle unter **Gems on route** die Anzahl der Kristalle und klicke auf **Create starter game**. AGC sucht einen Weg, der bei Bedarf abbiegt, und simuliert Hin- und Rückweg mit der Spielfigur.
4. Folge den Richtungshinweisen zu den Kristallen und zurück zum grünen Ziel. **Esc** öffnet den Editor. Dort kannst du die Objekte bearbeiten oder sie vor der ersten Spieländerung oder dem Neuladen mit **Undo starter game** entfernen.

Du brauchst einen gültigen Startpunkt. Die Gameplay-Liste darf leer sein oder nur Sprungfelder enthalten. AGC behält die Sprungfelder und plant die Route um aktive Felder herum. Findet AGC keinen geeigneten Weg, kannst du den Startpunkt verschieben oder die Objekte selbst setzen. Wechselst du den Scan mit Testboxen oder Spielobjekten, setzt **Start fresh** die Szene zurück. **Keep objects and rules** übernimmt auch Positionen, Beleuchtung und die Einstellungen unter **Walk**. **Cancel** behält die bisherige Szene.

### Ein Spiel beschreiben

Gib auf dem Handy deine Idee ein und tippe auf **Spiel erstellen**. Über **Import 3D model** kannst du ein eigenes Modell wählen. Beim ersten Import bleibt deine Idee im Eingabefeld. **Try example** öffnet Pine Island und **My items** deine gespeicherten Objekte. Mit **Skip** überspringst du die optionale KI-Einrichtung, ohne deinen Text zu verlieren. Der Chat steht im Hochformat unter der Szene und auf breiten Querformaten daneben. **AI Prompt** bringt dich zurück zum Eingabefeld. Im Menü oben rechts findest du **Save Project**, **Drafts** und **Advanced tools**.

Kurze Editorbefehle im Chat **AI Prompt** dürfen bis zu 400 Zeichen lang sein. Du kannst schon vor dem ersten Import beginnen. Dein Text bleibt beim Öffnen der ersten Szene erhalten. Fehlt ein Startpunkt, zeigt AGC im Chat, was zu tun ist.

- Über **+** findest du **Edit game**, **AI chat**, **Objects**, **Mission** und die **3D library**. Eine Vorlage füllt das Eingabefeld. Du kannst den Text vor der Vorschau ändern.
- **Enter** startet eine verfügbare lokale Vorschau. **Umschalt+Enter** fügt eine neue Zeile ein. Bei einer kostenpflichtigen Vorschau fordert AGC einen Klick auf **Preview with OpenAI** an.
- Klappe den Chat für mehr Platz ein und öffne ihn über **AI Prompt** wieder. Unter **Advanced** findest du Object, Scan, Gameplay, Walk und View.

1. Lade einen Scan oder wähle **Try example**. Öffne **AI Prompt** und schreibe «Erstelle ein Spiel mit drei Kristallen und einem patrouillierenden Gegner.»
2. Drücke **Enter** für die Vorschau auf der Karte. Prüfe die gestrichelte Route und die Platzierung der Gegner. Bei **Replace gameplay** ersetzt der Vorschlag alle bisherigen Spielobjekte und Regeln. **Discard** verwirft ihn.
3. Übernimm den Vorschlag und starte **Game Test**. Wenn dich ein Gegner berührt, kehrst du mit den gesammelten Kristallen zum letzten Kontrollpunkt oder zum Start zurück. Musst du dort das Spiel beenden, verlasse die Zielzone kurz und kehre zurück.
4. Mit **Esc** kommst du zurück. **Undo** und **Redo** bewegen dich durch die letzten 20 übernommenen Prompt-Änderungen. Manuelle Änderungen am Spiel, an der Karte oder Beleuchtung sowie ein Projektwechsel löschen diesen Verlauf. «Füge einen Gegner hinzu», «Lass alle Gegner langsam verfolgen» und «Entferne alle Gegner» verändern die Gegner im vorhandenen Spiel. Einzelne Gegner lassen sich unter **Gameplay** bearbeiten.

### Eine begehbare Verbindung bauen

1. Öffne **Try example**. Schreibe in **AI Prompt** «Füge eine Insel mit einer Brücke hinzu» und drücke **Enter**. Die Vorschau funktioniert ohne API-Schlüssel.
2. Prüfe beide Brückenenden in der 3D-Ansicht. AGC testet den Hin- und Rückweg mit der Spielfigur. Wähle **Apply changes**, dann **Walk Test**. Folge dem Tastenhinweis im Chat. Auf der unveränderten Pine Island kommst du mit **S** hin und mit **W** zurück.
3. Mit **Esc** kehrst du zum Editor zurück. **Undo** entfernt alle neu gebauten Teile gemeinsam. **Save Project** und **Export playable ZIP** behalten die begehbaren Flächen.

«Build a walkable platform on the left» ergänzt eine Plattform mit Zugang. «Build a pier» verlängert das Ufer. «Verbinde die beiden Inseln mit einer Brücke» setzt zwei vorhandene Ufer auf annähernd gleicher Höhe voraus. Mit **Walk Test → Follow path** folgt die Spielfigur auch einem Weg um Ecken. Mit **Walk back** geht es zurück. Eine Bewegungstaste oder **Stop walking** gibt dir die Kontrolle zurück. **Save Project** speichert die Wegführung. Wenn du den Start versetzt oder die begehbaren Flächen neu berechnest, kann die Wegführung entfallen.

Probiere «Füge eine Insel mit einer Brücke und einen Baum hinzu» oder «Make it night, add an island connected with a bridge and also a tree». Du kannst eine Verbindung mit Dekorationen und weiteren Spieländerungen kombinieren. Bibliotheksmodelle stehen auf der neuen Insel oder Plattform. Spielaktionen beziehen sich auf die bisherige Karte. Bei fehlenden Modellen zeigt AGC vor der Übernahme, welche Teile verfügbar sind.

Du kannst den Wunsch auf mehrere Sätze verteilen, etwa «Build a large island with a bridge. On it, add a small lighthouse and a palm tree. Set the scene to night.» Falls du die Inselgrösse offenlässt und die Modelle den Weg versperren würden, prüft AGC eine grössere Insel mit 12 × 12 m.

Wenn AGC in einem geschlossenen Raum Platz für einen alternativen Zugang findet, bietet die Vorschau **Use portal and bridge** an. Betritt die blaue Bodenplatte, um zur Aussenplattform mit Brücke zu gelangen. Verlasse die Platte, bevor du sie für den Rückweg erneut betrittst. AGC prüft beide Richtungen und lässt die Wände des Scans intakt.

Für einen Zugang per Portal versuche «Baue eine zweite Insel mit einem Portal, einer Holzbrücke, einem Leuchtturm und einer Palme.» In einem Raum ohne Mission oder Zeitlimit enthält die Vorschau auch einen goldenen Edelstein und ein Rückkehrziel. Wähle **Use portal and bridge** und dann **Game Test**. Hole den Edelstein auf der Insel und kehre durch das Portal zum Ziel im Raum zurück. Eine bestehende Mission bleibt erhalten.

**Küstenansicht.** Bei Inseln mit intakter Brücke und Wegführung erscheinen Sandweg, Felsbuchten, Wildblumen, Brandung und Holzplanken in **Walk Test**, **Game Test** und neu exportierten Spielen. Die fernen Inseln sind Kulisse. Der Weg und die Kollisionsflächen bleiben erhalten.

Unter **Advanced → View** wählst du **Studio** für Tageslicht oder **Moonlight** für Brückenlaternen und das rotierende Licht des kleinen Leuchtturms. **Neutral** und **Original** behalten die einfache Darstellung bei. Unter **Island atmosphere** kannst du Sonnenuntergang, einen zweiminütigen Tag-Nacht-Wechsel, Seenebel oder Regen wählen. Probiere im Chat «Nebel auf der Insel» oder «Set the island to sunset». **Follow lighting** stellt die gewählte Grundbeleuchtung wieder her. Die Einstellung für reduzierte Bewegung hält die Animationen an.

**Quality → Auto** verwendet auf Touchgeräten weniger Details. **Low** und **Medium** sparen Rechenleistung bei der Wasserspiegelung. **High** und **Ultra** spiegeln die Umgebung. Ohne Hardwarebeschleunigung bleibt die sparsame Stufe aktiv. Speichere das Projekt und exportiere das Spiel erneut, um die Änderungen zu übernehmen.

**Falls vom automatischen Start aus keine sichere Verbindung gelingt**, prüft AGC weitere Positionen im Umkreis von 6 m auf derselben begehbaren Fläche. Bei erfolgreichem Hin- und Rückweg zeigt die Vorschau die Entfernung und eine blaue Markierung. Erst mit der Übernahme wird der neue Start fest gespeichert. **Discard** verwirft den Vorschlag. **Undo** stellt den ursprünglichen Start und die Szene wieder her. Manuell gesetzte Starts und bestehende Routen bleiben geschützt. Falls die Suche erfolglos bleibt, wähle unter **Advanced → Walk** einen freien Platz.

Bei neuen Portalverbindungen speichert **Save Project** auch die Wegpunkte. Wähle **Walk Test → Follow path** für den Hinweg und **Walk back** für den Rückweg. Die Richtungspfeile folgen der Kamera. Mit eigener Bewegung oder einem Sprung übernimmst du die Steuerung.

Solange es noch keine Spielregeln gibt, startet **Play portal quest** eine geprüfte Runde mit einem Edelstein auf der anderen Seite der Brücke. Halte in der Startansicht **W** für den Hinweg und nach dem Einsammeln **S** für den Rückweg zum grünen Ziel. Mit **C** setzt du die Blickrichtung zurück. **Undo starter game** entfernt die Mission und behält den Bau. Über **Export playable ZIP** kannst du die Runde offline spielen. Das Archiv enthält den Scan.

#### Zweite Welt oder Dekoration wählen

Schreibe «Füge eine Insel hinzu» oder «Add an island» und drücke **Enter**. Beide Vorschauen laufen lokal.

- **Walkable second world** ergänzt eine 12 × 12 m grosse Insel neben der Karte. AGC prüft die Brücke in beiden Richtungen und kann in geschlossenen Räumen einen Zugang über ein Portal anbieten. Für eine Insel mit Baum probiere «Add a large island with a bridge and a tree».
- **Decoration** platziert ein kleines Bibliotheksmodell auf der vorhandenen Karte. Mit «Add an island and a bridge» erhältst du zwei dekorative Modelle.

Um eine platzierte Deko-Insel in eine zweite Welt umzuwandeln, schreibe «Die Insel soll gross neben der jetzigen Karte sein». Bei mehreren Treffern wählst du die gewünschte Insel aus. Prüfe die Vorschau, bevor du sie ersetzt. **Discard** behält das Original. **Undo** stellt es nach der Übernahme wieder her. Ist die Insel mit einer Spielaktion verknüpft, stelle **In game** zuerst auf **Decoration** oder baue eine separate Insel.

### Aus gescannten Gegenständen Spielobjekte machen

Unter **AI Prompt → Scan items** kannst du eine Stelle antippen und ein Sprungfeld, einen Sammelpunkt, einen Checkpoint oder ein Ziel auswählen. Prüfe die Markierung mit **Preview action** und übernimm sie mit **Apply changes**. Die Oberfläche bleibt Teil des Scans. Bei einem leeren Spiel testet **Jump challenge** den Sprung zum Stern und die Rückkehr zum Ziel. **Undo** stellt auch den bisherigen Spielerstart wieder her.

Mit **Scan items → Use a rotating 3D copy** erzeugst du eine spielbare Kopie der sichtbaren Oberfläche neben dem Original. Wähle dafür **Original** und schalte die Scan-Verbesserung aus. Markiere eine Stelle und wähle **Jump pad**, **Jump challenge** oder **Collectible**. Die kreisförmige Auswahl funktioniert ohne KI. **Extract 3D item** ermöglicht eine genauere Kontur. Nach dem Übernehmen kannst du die Drehgeschwindigkeit unter **Advanced → Gameplay → Spin speed** ändern. Bis zu sechs Kopien pro Projekt sind möglich. Das Original bleibt im Scan.

Probiere in einem leeren Spiel „Make the fidget spinner on the table spin and launch me up. Put a star above it.“ Korrigiere die Markierung durch Tippen in die Lupe oder mit den Pfeiltasten. Stelle **Surface size** vor dem Ausschneiden ein. Bei Änderungen verwirft AGC den alten Ausschnitt. Prüfe Start und Rückweg und übernimm den Vorschlag. Mit „Lass ihn schneller drehen“ kannst du die Drehgeschwindigkeit lokal ändern. Bei mehreren Treffern wählst du die gewünschte Kopie aus.

Du kannst eine Scan-Aktion mit Modellen, Licht oder Spielaktionen kombinieren. Probiere «Add a lighthouse and make the fidget spinner on the table spin and launch me up. Put a star above it.» Probiere danach «Make it spin faster and add a guard». AGC prüft den Sprung und den Rückweg mit der neuen Wache noch einmal. **Undo** nimmt jeweils den ganzen Schritt zurück.

### Ein Objekt aus dem Scan weiterverwenden

1. Tippe in **Scan items** auf den Gegenstand und öffne **Refine 3D item**. **Suggest raised item** schlägt anhand der Geometrie einen Gegenstand auf einer ebenen Fläche vor. Beides funktioniert ohne KI.
2. Prüfe den orangefarbenen Rand von oben, unten und in 3D. Verschiebe die Schnittflächen in Millimetern. Der blaue Drehpunkt bleibt beim Zuschneiden fest. Unter **Pivot and alignment** kannst du ihn korrigieren.
3. **As scanned** lässt eine fehlende Unterseite offen. **Add flat underside** ergänzt eine als generiert gekennzeichnete Fläche. Für **Align a second scan** brauchst du einen GLB des umgedrehten Gegenstands mit derselben sichtbaren Seitenkante und demselben Massstab. Kontrolliere die Naht von unten.
4. **Export GLB** speichert das Objekt separat. **Save to My items** speichert es lokal für dieses Browserprofil und diese Webadresse. Öffne ein anderes Projekt mit Boden und wähle **My items → Place in scene**. Platzierte Kopien bleiben in Projekt, Entwurf und Spiel erhalten, auch nach Löschen aus **My items**.

Sichere wichtige Objekte vor dem Löschen von Websitedaten als GLB. Die 2 MiB pro Projekt schliessen die eingebetteten Objekte ein. AGC [speichert identische Modelle einmal](AGC_PROJECT_FORMAT.md#shared-items-in-version-17). Jede Kopie lässt sich einzeln verschieben, drehen, skalieren und entfernen. Ihre Texturen zählen weiterhin pro Platzierung zur Grenze von 16 Objekttexturen. Grössere Objekte lassen sich separat exportieren. **Prepare a library copy** erzeugt nach Texturprüfung, Quellenangabe, Lizenzwahl und einzelner Zustimmung ein lokales ZIP mit Objekt, Vorschaubild und Angaben. Es erfolgt kein Upload.

### Optionale Erkennung

**Im Browser** kannst du unter **Scan items** die Erkennung nach Bedarf einrichten. Wähle **Search by name** für die gezielte Suche (rund 360,5 MB) oder **Discover items** für automatische Vorschläge (rund 433,6 MB). Beide Funktionen teilen sich das CLIP-Modell. Zusammen benötigen sie rund 638 MB geprüfte Modelle von Hugging Face und rund 28 MB Werkzeuge von AGC. Nutze WLAN und einen aktuellen Browser mit genügend freiem Speicher. Die erste Suche kann einige Minuten dauern. **Cancel** bricht sie ab. **Current view** prüft nur eine Ansicht. **Remove saved browser models** löscht die gespeicherten Modelle für Suche und Freistellung dieser Website. Auch der Browser kann sie löschen. Eine Stelle von Hand zu markieren geht jederzeit.

**In AGC Local** kannst du die Erkennung auch über einen lokalen Prozess ausführen. Installiere dafür Node.js 22+ mit npm. Starte im entpackten AGC-Local-Ordner **Set up scan AI.command** auf dem Mac oder **Set up scan AI.cmd** auf Windows. Alternativ verwende `node scripts/vision/setup.mjs`. Plane 3 GB freien Speicher ein. Die Einrichtung lädt die Modelle und Werkzeuge herunter. Öffne danach **Scan items** in AGC Local erneut. Ein API-Schlüssel ist dafür nicht nötig.

- **Suggest items after each import in this tab** sucht nach jedem neuen Modellimport automatisch nach Gegenständen. Über **Scan items** prüfst du die Vorschläge. Beim Neuladen endet die Automatik. Jede Änderung braucht deine Bestätigung.
- Probiere «Turn all items in my scan into collectibles» oder wähle **Collectible → Use all … matches**. Die Vorschau nennt ausgelassene Stellen. **Undo** nimmt die gesamte Gruppe zurück.
- Lasse die Suche für eine automatische Erkennung mit Florence-2 leer oder gib einen englischen Objektnamen für Grounding DINO ein. Bleibt die Namenssuche in den Gesamtansichten ohne Treffer, prüft AGC bis zu vier vergrösserte Ausschnitte. CLIP prüft die Vorschläge. Die Analyse bleibt auf dem Rechner.
- Wähle bei Innenräumen **Around player start**. Für kleine Gegenstände zoome im Editor heran und wähle **Current view**. Prüfe die Position und korrigiere sie bei Bedarf per Fingertipp.
- Die Erkennung braucht keinen API-Schlüssel. Die Modellanbieter erhalten nur Downloadanfragen. Scanansichten und Suchbegriffe bleiben bei der Erkennung auf deinem Gerät. Der OpenAI-Chat ist eine separate Funktion.
- Probiere «Find objects in my scan» oder «Turn the fidget spinner in my scan into a jump challenge». **Extract 3D item** speichert die von MediaPipe freigestellte sichtbare Oberfläche als eigene GLB. Das funktioniert auch mit einer von Hand markierten Stelle, ohne die Suche einzurichten. Beim ersten Mal lädt der Browser rund 18 MB, darunter das Magic-Touch-Modell von Google und Werkzeuge von AGC. Verdeckte Rückseiten fehlen. Prüfe die Kanten in der Vorschau.
- **Enhance scan** passt Licht und Texturkontrast an, dämpft feines Bildrauschen und schützt Farbkanten. Unter **Advanced → Scan → Options** kannst du kleine Unebenheiten glätten und winzige dreieckige Lücken schliessen. Vergleiche mit **Show before**. Kollisionen bleiben gleich. Speichere das Projekt, um die Einstellungen zu behalten.
- **Save AI texture copy** verarbeitet die Farbbilder im Browser (beim ersten Mal rund 28 MB) oder in AGC Local auf dem gleichen Gerät. Die neue GLB enthält auch die ursprünglichen Bilder. Bewahre beide Dateien privat auf. [Grenzen und Offline-Anleitung](docs/texture.md)

### Ein Sprungfeld kostenlos ausprobieren

1. Öffne einen Scan und wähle **+ → Edit game**. Schreibe «Füge einen Leuchtturm ein und der Spinner soll mich nach oben katapultieren» und drücke **Enter**.
2. Prüfe bei aktiver Erkennung den Vorschlag mit **Preview action**. Du kannst auch eine freie, begehbare Stelle auf dem Spinner oder direkt daneben anklicken. AGC markiert die Stelle mit einem Ring.
3. Wähle **Apply changes**, starte **Walk Test** und laufe auf den Ring. Verlasse ihn und laufe erneut hinein, um noch einmal zu springen.

Drücke **Esc** und probiere unter **Edit game** den Befehl «Mach ihn grösser» oder «Make it bigger». AGC ändert lokal die ausgewählte Dekoration. Ohne Auswahl nimmt es die zuletzt hinzugefügte. Mit «Add a jump pad» platziert AGC automatisch ein neues Sprungfeld.

### Fragen stellen und Änderungen kombinieren

Unter **+ → AI chat** kannst du [Bibliotheksmodelle einfügen](#die-szene-dekorieren) und einfache Änderungen ohne Schlüssel kombinieren. Probiere «Make it night, add a guard and build a lighthouse». Mit **Search 3D libraries first** prüft AGC diesen Auftrag lokal. Alle drei Änderungen erscheinen in einer Vorschau. Fehlt ein Modell oder ist kein Platz dafür, listet AGC die ausgelassenen Objekte auf. Mit **Apply available changes** übernimmst du den Rest. **Discard** lässt die Szene unverändert. Mit **Undo** machst du sie gemeinsam rückgängig.

Für Fragen und komplexere Wünsche verbinde OpenAI über die [aktuelle Version von AGC Local](#openai-mit-eigenem-schlüssel-optional). Beende und ersetze ältere Versionen, bevor du die Verbindung herstellst. Auf «Wie mache ich mein Spiel schwieriger?» bekommst du Tipps, ohne die Szene zu ändern. Für mehrere Änderungen probiere «Mach es Nacht, füge eine Wache hinzu und baue eine Sternwarte mit goldener Kuppel». Klicke zum Senden auf **Preview with OpenAI**. Auch eine reine Frage kann API-Guthaben kosten.

AGC prüft bis zu vier unterstützte Aktionen und zusätzliche Dekorationen gemeinsam vor **Apply changes**. **AI chat** kann keinen beliebigen Code ausführen und kein bestehendes Spiel ersetzen. Einen vollständigen Ersatz kannst du unter **Edit game** prüfen.

Auf eine Rückfrage kannst du «u decide», «du entscheidest», «die erste» oder kurze Gestaltungswünsche antworten. Unter **Include previous exchange** siehst du den ursprünglichen Wunsch und die Rückfrage. Entferne den Haken, um nur deine Antwort zu senden. Pro Nachricht sind 400 Zeichen möglich, mit sichtbarem Kontext insgesamt 2’400. AGC zeigt an, wenn Zwischenschritte fehlen. «Add a small house» beginnt einen neuen Auftrag. **Clear chat** löscht den Verlauf der aktuellen Szene aus dem Arbeitsspeicher.

### Ein Spiel Schritt für Schritt ändern

Öffne **Try example → AI Prompt** und bestätige jede Vorschau einzeln.

1. «Erstelle ein Spiel mit zwei Sternen und einer Wache.» Prüfe die neue Route, bevor du das bisherige Spiel ersetzt.
2. «Füge einen Verfolger hinzu.»
3. «Mach nur den zweiten Gegner schneller.» Nur der Verfolger beschleunigt. «Faster» und «slower» ändern das aktuelle Tempo im Bereich von 0,1 bis 4 m/s.
4. «Füge eine Schatztruhe hinzu.» AGC erweitert eine passende Route, sofern ein weiterer sicherer Weg möglich ist. Wähle für andere Positionen die manuelle Bearbeitung.

Mit «Verwandle die Umgebung in eine Nachtlandschaft» oder **Night** kannst du die Beleuchtung vor der Übernahme testen. «Mach es Tag» setzt sie auf Tageslicht zurück. Alle vier Schritte sowie Beleuchtungsänderungen sind auch ohne OpenAI möglich.

«Star 2» bezeichnet den sichtbaren Namen, «the second star» den zweiten Stern in der aktuellen Liste. Nach einer Löschung können das unterschiedliche Sterne sein. Dasselbe gilt für «Gegner 2» und «der zweite Gegner». Bei mehrdeutigen Namen wähle das Objekt unter **Gameplay**.

**Verfolger** suchen kurze Umwege um Hindernisse und können über gebaute Brücken und durch die blauen Portale der aktiven Inselroute laufen. Stelle den Radius unter **Gameplay** so ein, dass er bis zum Ziel reicht. Verlässt du den Radius, versucht der Verfolger zum Ausgangspunkt zurückzukehren. Enge Passagen und lange Umwege können ihn weiterhin aufhalten.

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

Unter **Play mode** wählst du **Classic** oder ein Zeitrennen mit 30, 60 oder 120 Sekunden als Vorgabe für Projekt und Export. **Change mode** im exportierten Spiel gilt nur für die laufende Sitzung. **Sound off** aktiviert unter anderem Brandung, Portalton und Schritte passend zum Untergrund. **Pause** oder **P** unterbricht das Spiel. Bei einem Tabwechsel oder geöffneten Dialog hält auch die Uhr an.

![Pine Island mit Schatzsuche und dem nächsten Entwurf im Chat](docs/assets/agc-prompt-en.png)

**On-device AI** nutzt auf unterstützten Macs das lokale Systemmodell von Apple. Starte AGC mit `npm run dev` oder nach dem Build mit `npm run preview`. Dafür müssen das Modell und die Swift-Entwicklerwerkzeuge auf dem Gerät verfügbar sein. Auf statischem Hosting und ohne lokales Modell zeigt **Commands** den regelbasierten Modus an. Probiere die Beispielschaltflächen oder kurze Befehle. Kurze Textbefehle für Sammelspiele, Gegner und einzelne Sammelregeln funktionieren lokal. Eigene Skripte und externe Dateien sind in KI-Entwürfen nicht erlaubt.

### Die Szene dekorieren

Unter **+ → AI chat** ist **Search 3D libraries first** standardmässig aktiviert. Beschreibe mehrere Objekte in einer Liste, etwa «Could you add a house, two trees and a bridge?» Wähle **Preview library models**. AGC durchsucht 833 mitgelieferte Modelle ohne OpenAI-Schlüssel oder API-Guthaben. Mit AGC Local geht das auch offline.

Probiere «Add a bathtub, a dog, an ambulance and a moon puppy». Aktiviere in **AI chat** vor der Vorschau die Option **Check online for missing models**. Sie ist standardmässig ausgeschaltet. Die Badewanne ist mitgeliefert. AGC kann Hund und Krankenwagen unter 1’408 weiteren CC0-Modellen aus 23 [Kenney-Paketen](docs/kenney-sources.md#optional-online-models) finden und meldet den fehlenden «moon puppy».

AGC sucht die Modelle im Browser. Bei aktivierter Online-Suche prüft AGC mögliche Kenney-Treffer beim Absenden auf GitHub. Für weitere [1’661 Modelle von tevy](docs/tevy.md) sind die Dateilinks fest hinterlegt. GitHub oder tevy.dev sieht deine IP-Adresse und die angeforderten Dateien. Suchtext, Scan und API-Schlüssel bleiben bei der Modellsuche lokal.

Probiere offline «Füge eine Holzbrücke und ein Dorfhaus hinzu». Bei «small house» zeigt die Modellauswahl zuerst House an. Bei «wooden footbrige» schlägt sie Wooden Footbridge vor. Eine Brücke aus der Bibliothek ist Dekoration. Für einen begehbaren Übergang beschreibe eine zweite Insel mit begehbarer Brücke.

Prüfe die Vorschau und wähle **Apply changes**. AGC meldet fehlende Modelle, fehlgeschlagene Downloads und Platzmangel. Passen nur einige Exemplare in die Szene, kannst du diese gemeinsam übernehmen. Passt keines, bleibt die Szene unverändert. Für einen eigenen Entwurf mit OpenAI deaktiviere **Search 3D libraries first**.

Öffne **+ → 3D library**, um ein bestimmtes Modell zu wählen. Suche auf Deutsch oder Englisch und filtere nach Anbieter oder Sammlung. **Include online models** zeigt zusätzlich die Modelle zum Herunterladen an. Unter **Online only** siehst du nur diese Modelle. Die mitgelieferten Modelle und die Kenney-Einträge haben lokale Vorschaubilder. Bei Online-Modellen von tevy siehst du einen Würfel und die Downloadgrösse. **Load tevy.dev previews** lädt nur die Bilder der aktuellen Seite. AGC fragt vor dem Download der ausgewählten Modelle nach deiner Zustimmung.

Wähle über mehrere Seiten und Suchen hinweg bis zu acht Modelle. Klicke unten auf ein Modell, um es aus der Auswahl zu entfernen. **Clear** leert die Auswahl. **Use in prompt** füllt das leere Eingabefeld. **Add to prompt** ergänzt einen Entwurf und **Replace draft** ersetzt ihn. Lass die erzeugte Liste für die Vorschau unverändert, damit bei gleichen Namen genau die gewählten Varianten erhalten bleiben.

![AGC-Modellbibliothek mit ausgewähltem Leuchtturm, einer Palme und einer Feuerstelle](docs/assets/agc-library.png)

Unter **Edit game** kannst du unterstützte Befehle für Dekorationen ebenfalls kostenlos ausprobieren. Weicht ein OpenAI-Vorschlag bei Objekten oder Grössen ab, kann AGC ihn verwerfen und einen gekennzeichneten lokalen Entwurf ohne zweiten API-Aufruf anzeigen. Prüfe die Vorschau vor dem Übernehmen.

Fluss und Brücke sind getrennte Dekorationen auf dem Boden. Die Brücke überspannt den Fluss nicht automatisch. Beide lassen das Gelände unverändert. Sie fügen keine begehbare Fläche, Strömung oder Schwimmfunktion hinzu. Zum Verschieben wählst du das jeweilige Objekt in der Szene aus. «Make the bridge red» färbt eine platzierte Brücke um. «Near the bridge» bezeichnet eine erkannte Stelle im Scan. «Near Bridge 6» bezieht sich auf ein nummeriertes Objekt.

Die **833 mitgelieferten CC0-Modelle** umfassen die [ursprünglichen 24 von Grab3D](scripts/library-sources.json), [53 aus den Cozy-Paketen von Grab3D](docs/cozy-sources.md), [749 aus 12 Paketen von Kenney](docs/kenney-sources.md) und [7 von tevy](docs/tevy.md). Die [Importanleitung](docs/asset-import.md) beschreibt die Quellen und Prüfungen.

Probiere auf **Pine Island** diese Befehle in der angegebenen Reihenfolge. Drücke in **Edit game** oder **Objects** jeweils **Enter** für die lokale Vorschau und bestätige sie mit **Apply changes**.

1. «Füge einen Leuchtturm hinzu.»
2. «Mach den Leuchtturm zum Kontrollpunkt.»
3. «Platziere ein kleines Boot neben dem Leuchtturm.»

AGC sucht in der Nähe des gewählten Modells einen freien Platz auf begehbarem Boden. Pro Vorschau ist ein gemeinsamer Bezugspunkt möglich. Bei mehreren Treffern kannst du das passende Modell anklicken oder seine Nummer aus **Scene objects** eingeben. Das Boot bleibt an seinem Platz, wenn du den Leuchtturm später verschiebst.

Wähle **Try example** und schreibe «Füge zwei Bäume und eine Bank hinzu» in den Chat. Über **+ → Objects → All object presets** findest du 16 kostenlose Vorlagen. Ist OpenAI verbunden, wähle **Preview locally** für eine kostenlose Vorschau. Prüfe die Platzierung und wähle **Apply changes**.

Für einen eigenen Entwurf wähle **+ → Objects → Windmill · AI** oder schreibe «Baue einen kleinen Leuchtturm mit rotem Dach». Mit **Preview with OpenAI** forderst du ein Modell aus einfachen 3D-Formen an. Das kann auch dann API-Guthaben kosten, wenn du den Entwurf verwirfst. Erscheint ein Update-Hinweis, beende AGC Local, lade das aktuelle Paket herunter und starte die neue Kopie.

Wähle eine Dekoration in der Szene oder unter **Placed objects**. **Focus** zeigt sie aus der Nähe. Aktiviere eine der beiden **Move**-Schaltflächen. Ziehen dreht die Kamera. Ein Klick oder Tippen auf begehbaren Boden setzt die Dekoration an die neue Stelle. Mit **Esc** oder **Cancel move** brichst du ab. Um den ganzen Scan zu verschieben, wähle zuerst den Scan aus.

**Rotate** dreht das Objekt um 45°, **Size** ändert die Grösse und **Remove** entfernt es. Mit **Undo** stellst du das entfernte Objekt samt Auswahl wieder her. Bei **Review objects** zeigt AGC die betroffenen Objekte an. Mit **Reposition** kannst du die markierte Dekoration vom Start, der Route oder anderen Objekten wegrücken.

Du kannst durch die Modelle gehen. Wähle ein Modell und weise ihm unter **Objects → In game** ein Sprungfeld, einen Kontrollpunkt oder ein Ziel zu. Alternativ kannst du «Mach den Turm zum Ziel» oder «Füge einen Leuchtturm als Checkpoint hinzu» eingeben. Prüfe die Vorschau und bestätige sie. Beim Verschieben und Skalieren folgt die Aktion dem Modell. **Decoration** entfernt nur die Aktion.

Für einen separaten Gegner gib «Add a guard» ein. AGC erkennt den Wechsel und behält deinen bisherigen Entwurf. Auf dem Handy zeigt **View scene** die 3D-Vorschau. Über **Preview · Review changes** kommst du zur Bestätigung zurück.

### Eine Mission entwerfen

Öffne **Try example → AI Prompt → + → Mission**. Alle drei Beispiele funktionieren ohne Schlüssel. Bei **Treasure relay** sammelst du Münze, Stern und Truhe in 45 Sekunden. Bei **Moonlight escape** weckt der Stern einen Verfolger. Bei **Guard switch** deaktiviert der Stern eine Wache, während die Patrouille aktiv bleibt. Die Sekundenangabe in den zeitlich begrenzten Vorlagen kannst du ändern.

Prüfe den Vorschlag und wähle **Replace gameplay**. **Undo** setzt Objekte, Regeln, Zeitlimit und Beleuchtung zusammen zurück. Mit OpenAI kannst du eine eigene Sammelmission beschreiben. AGC kombiniert bis zu fünf Fundstücke, vier Gegner, einen Kontrollpunkt, Licht und Zeitlimit. Prüfe vor dem Übernehmen, ob der Entwurf deiner Idee entspricht. Die Platzierung erfolgt lokal. Eine Anfrage kann auch dann Guthaben verbrauchen, wenn der Entwurf auf der Karte keinen Platz findet.

Wenn AGC einen Ort erkennt, öffne **+ → Edit game → Place at a landmark**. Wähle den Ort und das gewünschte Objekt, dann **Use in prompt**. Beispiele sind «Place a guard by the door» und «Add a checkpoint at the bridge». AGC prüft den direkten Zugang zu benannten GLB-Objekten. Vorschläge aus der Geometrie sind mit **Possible** gekennzeichnet. Prüfe sie in **Game Test**. Bei einer frei platzierten Münze ausserhalb der Route fällt die bisherige Wegführung weg. Für eine genaue Position steht **Gameplay** zur Verfügung.

### OpenAI mit eigenem Schlüssel (optional)

Kostenlose Befehle funktionieren direkt auf der Website. Für OpenAI brauchst du eine aktuelle Version von AGC Local und deinen [eigenen API-Schlüssel](https://platform.openai.com/api-keys). Gib den Schlüssel ausschliesslich im lokalen Fenster ein. Die [API-Abrechnung](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) ist vom ChatGPT-Abo getrennt.

#### AGC Local starten

1. Speichere eine offene Szene mit **Save Project** und behalte das Originalmodell oder seine GLB-Kopie. Beende ältere Versionen von AGC Local. Bei einem aktuellen Start mit `npm run dev` oder `npm run preview` kannst du direkt mit dem Test beginnen.
2. Öffne **AI setup → Download AGC Local** oder lade das [portable ZIP](https://linobr.github.io/agc/agc-local.zip) herunter. Installiere [Node.js 22 oder neuer](https://nodejs.org/) und entpacke das gesamte ZIP.
3. Öffne **Start AGC.cmd** unter Windows oder **Start AGC.command** auf dem Mac. macOS kann das unsignierte Startskript blockieren. Wenn du der Quelle vertraust, öffne ein Terminal im entpackten Ordner und führe `node agc.mjs --open` aus. Halte das Fenster beim Bearbeiten offen.

Falls **Download for Mac** angeboten wird, kannst du stattdessen die [Mac-App](docs/MAC.md) entpacken und öffnen. Sie enthält Node.js.

#### Eine Anfrage auf Pine Island testen

1. Öffne im lokalen Editor **AI setup → How do I test my key? → Try one request on Pine Island**. Im neuen Tab sind der Text «Add a lighthouse and a palm tree» und das Limit **Limit this session to one OpenAI request** voreingestellt. Für diesen API-Test ist **Search 3D libraries first** deaktiviert.
2. Füge den Schlüssel dort ein oder wähle über **Import .txt** eine kleine Textdatei, die nur den Schlüssel enthält. Bewahre Schlüsseldateien ausserhalb des Projektordners auf. Klicke auf **Use OpenAI**. Beim Einlesen erfolgt noch keine Anfrage an OpenAI.
3. Prüfe den Text und wähle **Preview with OpenAI**. Jetzt sendet AGC Local die Anfrage an [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna). Die erste erfolgreiche Antwort bestätigt die Verbindung. Prüfe Leuchtturm und Palme in der Vorschau. Wähle **Apply changes** oder **Discard**. Auch eine verworfene Vorschau kann Guthaben kosten.

Das Limit gilt für die aktuelle Sitzung und zählt auch abgebrochene oder fehlgeschlagene Anfragen. Es legt keinen Geldbetrag fest. Lokale Befehle bleiben verfügbar. **OpenAI → Reconnect** ermöglicht eine neue Sitzung mit erneuter Schlüsseleingabe. Die vorherige Nachricht wird dabei nicht noch einmal gesendet. Mit **OpenAI → Disconnect** trennst du die Verbindung. Nach einem Neuladen musst du den Schlüssel erneut eingeben.

#### Im Web-Editor weiterarbeiten

1. Starte die neueste Version von [AGC Local](https://linobr.github.io/agc/agc-local.zip). Zeigt sie `http://127.0.0.1:41683/agc/` an, wähle im Web-Editor **AI setup → Use AGC Local for this tab**. Bei einer anderen Portnummer oder blockierten Pop-ups kannst du direkt im lokalen Editor weiterarbeiten.
2. Öffne **+ → AI chat** und gib deinen Wunsch ein. Für einen eigenen Entwurf deaktiviere **Search 3D libraries first**. Klicke auf **Preview with OpenAI**. Prüfe im lokalen Fenster die Adresse und den Text. Gib den Schlüssel nur dort ein. Mit **Show AGC Local** holst du die Bestätigung in den Vordergrund. Der Countdown zeigt die verbleibende Zeit an. Nach Ablauf bleibt dein Text für einen neuen Versuch erhalten.
3. Bei einem kompatiblen Web-Editor verwendet AGC Local den Schlüssel nach der ersten Bestätigung standardmässig für diesen Tab weiter. Lass das lokale Fenster offen. Für eine einmalige Verwendung öffne dort vor dem Bestätigen **Advanced options** und entferne den Haken bei **Keep key for this tab**.
4. Du bestätigst weiterhin jede Anfrage lokal, ausser du aktivierst **Send the next 5 chats from the editor**. Diese Option ist standardmässig aus. Sie steht dir in **AI chat** unter **Advanced options** zur Verfügung, wenn du den Schlüssel für diesen Tab behältst. Aktiviere sie nur für einen vertrauenswürdigen Tab. Nach der lokalen Bestätigung genügt für bis zu fünf weitere Chat-Anfragen jeweils ein Klick auf **Preview with OpenAI** im Web-Editor. Jeder Klick kann API-Guthaben verbrauchen. Fehlversuche zählen mit. Nach fünf Versuchen bestätigst du erneut lokal. Die anderen Modi benötigen weiterhin für jede Anfrage eine lokale Bestätigung.
5. Mit **Disconnect** beendest du die Sitzung. Sie endet auch beim Schliessen des lokalen Fensters, beim Neuladen des Editors oder nach 8 Stunden ohne Anfrage. Die Website erhält die geprüfte Antwort und den Vorschlag. Schlüssel und Sitzungskennung bleiben lokal.

Beim Zurückkehren zu einem älteren Tab kann der Webeditor eine neue Version melden. Speichere dein Projekt und kopiere ungesendeten Text vor dem Neuladen. AGC lässt den Tab offen.

#### Daten und Kosten

Unter **Edit game** prüft AGC konkrete Befehle vor dem Senden kostenlos auf dem Gerät, unter anderem die Platzierung und die Objektgrenzen. Scheitert die Prüfung, bleibt dein Anfragelimit unberührt. Befehle für Orte, Zeitlimits und Kontrollpunkte bleiben lokal. Liegt die geschätzte Mindestzeit über dem Zeitlimit, blockiert AGC den spielbaren Export. Hindernisse und Umwege können weitere Zeit kosten.

Der lokale Dienst hält den Schlüssel im Arbeitsspeicher. Jede Verbindung erhält eine eigene zufällige Sitzungskennung. Nach 8 Stunden ohne Anfrage löscht der Dienst die Sitzung automatisch. AGC merkt sich die Einführung und lokale Projektentwürfe pro Browseradresse. Bei belegtem Standardport startet AGC Local an einer anderen Adresse mit getrennten Einstellungen. Speichere den Schlüssel auch im Passwortmanager nur, wenn du das ausdrücklich möchtest.

Nur der lokale Dienst spricht mit der OpenAI Responses API. Er sendet den Prompt mit festen Anweisungen und einem Antwortformat. Bei einer Kombination mit einer lokal gewählten Position oder einem Sprungfeld kann AGC den reinen Objektentwurf separat anfordern. **Include previous exchange** fügt den angezeigten Verlauf hinzu. Für Tipps zu deinem Spiel gib eine Frage in **AI chat** ein und wähle **Include game summary once**. Prüfe den sichtbaren Text vor dem Senden. Die Übersicht enthält Anzahlen und Einstellungen wie Zeitlimit oder Brücke. Namen, Positionen und Dateien bleiben draussen. Die Option ist standardmässig aus und wird nach dem Bearbeiten oder Absenden zurückgesetzt. Scan und Projektdatei bleiben auf deinem Gerät. AGC setzt `store: false`. Für die Verarbeitung bei OpenAI gelten die [Hinweise zur API-Datennutzung](https://developers.openai.com/api/docs/guides/your-data). AGC prüft den Vorschlag anhand der erlaubten Felder für den gewählten Modus und berechnet Positionen und Wege auf deinem Gerät. Bei einem Fehler erfolgt kein automatischer weiterer API-Aufruf. Projekt und spielbares ZIP enthalten weder Schlüssel noch Prompt.

### Selbst gestalten

1. Importiere und richte einen Scan aus. Prüfe die Bewegung mit **Walk Test**.
2. Füge in **Gameplay** einen **Trigger**, ein **Collectible** und ein **Goal** hinzu.
3. Platziere die Objekte über Position und XYZ-Grösse. Trigger und Ziele sind nicht solide.
4. Wähle am Trigger die Regel **Player enters zone → Show message**.
5. Aktiviere beim Ziel **Require all collectibles**, wenn zuerst alle Sammelobjekte nötig sind.
6. Starte **Game Test**, sammle das Objekt und erreiche das Ziel.

Die Spielanzeige zeigt Sammelfortschritt, erfüllte Aufgaben, Zeit und Regelmeldungen. **Restart game** setzt den Lauf zurück. Die Regeln benötigen keinen JavaScript-Code.

<details>
<summary>Verfügbare Ereignisse und Aktionen</summary>

| Ereignis | Verfügbare Aktionen |
| --- | --- |
| Player enters zone | Show message, Activate object, Deactivate object, Mark objective complete, Finish game |
| Player leaves zone | Dieselben Aktionen |
| Collectible collected | Dieselben Aktionen |

Eine **Finish game**-Regel ist ein eigener Gewinnpfad. Sie kann die Sammelbedingung eines Ziels umgehen. Das Aktivieren eines Triggers erzeugt keine rekursive Ereigniskette.

Die [Gameplay-Referenz](docs/TECHNICAL_GUIDE.md#make-a-small-game-without-code) beschreibt die Kontaktregeln, die Reihenfolge und die Validierung.

</details>

<a id="controls"></a>

## Steuerung

| Modus | Eingabe oder Werkzeug | Wirkung |
| --- | --- | --- |
| Editor | Move / Rotate / Scale | Gewähltes Objekt bearbeiten |
| Editor | Focus / Ground / Reset | Kamera fokussieren, Objekt absetzen oder Import-Transform wiederherstellen |
| Walk / Game Test | WASD oder Pfeiltasten | Relativ zur Kamera bewegen. W führt vorwärts. |
| Walk / Game Test | Umschalttaste beim Gehen halten | Sprinten |
| Walk / Game Test | Mit der Maus ziehen, auf dem Trackpad scrollen oder auf dem Touchscreen wischen | Umsehen |
| Walk / Game Test | V / First person | Zwischen Verfolgerkamera und Ich-Perspektive wechseln |
| Walk / Game Test | C / Reset view | Startansicht wiederherstellen |
| Walk / Game Test | Pfeile und Jump auf dem Touchscreen | Zwischen den Pfeilen gleiten, um diagonal zu laufen. Mit einem zweiten Finger über die Szene wischen, um sich umzusehen. Zum Springen auf Jump tippen. |
| Walk / Game Test | Leertaste | Vom Boden abspringen |
| Game Test / Export | P / Pause | Spiel und Uhr anhalten oder fortsetzen |
| Walk / Game Test | R / Respawn | Zum Start zurückkehren und im Game Test den Lauf zurücksetzen |
| Walk / Game Test | Esc / Back to Editor | Zur Bearbeitung zurückkehren |
| Physics Test | Objekt anklicken und ziehen | Dynamisches Objekt bewegen und loslassen |

Gameplay-Bearbeitung ist während eines Tests gesperrt.

## Projekte speichern

**Save Project** lädt `scene.agc` herunter. Das Projekt enthält Einstellungen, Bearbeitungsschritte und Verweise auf Bibliotheksmodelle. Bewahre die `.agc` zusammen mit der unveränderten Quelldatei auf. Bei konvertierten Scans kannst du stattdessen über **Download GLB copy** eine GLB-Kopie sichern.

**Open Project** prüft zuerst die Einstellungen. Bei einer GLB wählst du **Choose original GLB**. Bei einem konvertierten Scan wählst du über **Choose model or GLB copy** die unveränderte Quelldatei (etwa `raum.obj`) oder die gespeicherte Kopie (`raum.obj.glb`). Behalte beide Dateinamen bei. Name, Grösse und ein gespeicherter SHA-256-Wert müssen zur resultierenden GLB passen. Für den Prüfsummenvergleich braucht AGC HTTPS oder localhost.

Die Projektdatei speichert Modellkennungen samt Version. Muss AGC beim Öffnen Online-Modelle nachladen, bestätige den Download von GitHub oder tevy.dev. **Export playable ZIP** bettet jedes verwendete Modell einmal ein, einschliesslich der Online-Modelle. So läuft das Spiel auch offline.

- AGC öffnet [Projektversionen 1–17](AGC_PROJECT_FORMAT.md) und speichert im ältesten passenden Format. Mehrfach platzierte identische Modelle aus **My items** benötigen **v17**. Einzelstücke verwenden **v16**. Ältere Editoren können v17-Dateien nicht öffnen. Bonusobjekte und Tore mit Kontrollpunktbedingung verwenden **v15**. Andere Tore und verpflichtende Kontrollpunkte verwenden **v14**. Einfache Tormissionen ohne Zeitlimit können gesammelte Objekte zum Fortsetzen speichern. Exporte starten frisch. Drehende Scan-Kopien erfordern **v13**, Portalpaare **v12**, Bibliotheksmodelle **v11**, Sprungfelder **v10** und andere Dekorationen **v9**. Kontrollpunkte oder Zeitlimits erfordern **v8**, Mondlicht oder besondere Sammelformen **v7**, Routen oder Gegner **v6**. Alle anderen Projekte verwenden **v5**.
- **Drafts** sichert ungespeicherte Einstellungen im aktuellen Browser. Darin stehen auch Dateinamen, Objektnamen und Regeltexte. Bei Scan-Kopien speichern Entwürfe und Projekte auch den Auswahlrahmen und gegebenenfalls eine binäre Kontur von 96 × 96 Pixeln. Die ursprüngliche Geometrie, Texturen, Prompts und API-Schlüssel gehören nicht zum Entwurf. Mit **Recover draft → Restore** und dem Originalmodell oder seiner GLB-Kopie kannst du nach einem Neuladen weiterarbeiten. Die Sicherung lässt sich im Entwurfsdialog deaktivieren.
- Wenn die Sicherung fehlschlägt, lass den Tab offen und wähle **Entwurf herunterladen**. Prüfe die neue .agc-Datei vor dem Schliessen. Nach einem Abbruch kannst du weiterarbeiten und den aktuellen Stand erneut herunterladen. **Warnung anzeigen** öffnet den verkleinerten Hinweis wieder. Bewahre bei importierten Szenen auch das Originalmodell auf.
- Bei einem Projektwechsel mit offenen Änderungen kannst du zuerst eine Kopie herunterladen, verwerfen oder abbrechen. Kontrolliere nach **Save Project** im Downloadordner, ob die Datei angekommen ist. Der Browser bestätigt AGC den Abschluss nicht zuverlässig. Ohne lokale Sicherung bleiben offene Änderungen geschützt.
- Bei aktivierten Entwürfen zeigt **Drafts → Last download → Recover copy** die letzte Downloadkopie jeder bearbeiteten Szene. Beim Wechsel der Szene oder des Tabs bleibt die vorherige Kopie erhalten. Pro Browserprofil und Adresse sind bis zu acht Kopien möglich, sofern genügend Speicherplatz frei ist. Ist die Liste voll, lösche eine ältere Kopie. Beim Ausschalten werden die Downloadkopien und aktiven Entwürfe in offenen Tabs entfernt. Ältere Entwürfe löschst du einzeln. Bewahre eigene Sicherungen der Projektdatei und des Scans auf.
- Ein anderer Tab kann einen Entwurf als eigene Kopie wiederherstellen. Ändert sich die Vorlage während der Dateiauswahl, bricht AGC die Wiederherstellung ab. Öffne **Drafts** erneut und wähle die aktuelle Version.
- Laufzeitfortschritt, gesammelte Objekte und Gewinnzustand werden nicht exportiert.
- Eine fehlgeschlagene Validierung ersetzt die bestehende Szene nicht.

Die [Formatbeschreibung](AGC_PROJECT_FORMAT.md) erklärt alle Felder und Versionen.

<a id="checks"></a>

## Entwicklung

| Baustein | Aufgabe | Version im Projekt |
| --- | --- | --- |
| Three.js | Darstellung, Modellimport und Editor-Werkzeuge | `0.180.0` |
| cannon-es | Separater Physiktest | `0.20.0` |
| meshoptimizer | Fehlerbegrenzte Geometrievereinfachung | `1.3.0` |
| Vite | Entwicklung und statischer Build | `8.4.0` |
| Playwright | Browser-Regressionstests | `1.63.0` |

Die Versionen stehen in [package.json](package.json). Führe die Prüfungen im Projektordner aus.

```sh
# Chromium einmalig für die Browser-Tests installieren.
npx playwright install chromium

npm test
node scripts/import-library.mjs --check
node scripts/import-cozy.mjs --check
node scripts/import-kenney.mjs --check
npm run build
node scripts/verify-portable.js
npm run preview
```

Die [lokale Vorschau](http://127.0.0.1:4173/agc/) verwendet standardmässig Port 4173. Die Bibliotheksprüfungen vergleichen alle Modellprüfsummen und Katalogeinträge. Für die ursprüngliche Auswahl prüfen sie zusätzlich die Vorschaubilder. Die Prüfung des portablen ZIP verwendet simulierte OpenAI-Antworten und benötigt keinen API-Schlüssel.

Der [Pages-Workflow](.github/workflows/pages.yml) verteilt die Tests auf acht Gruppen. Er prüft auch das portable ZIP, die Beispielszene und den Spieleexport. Bei Pull Requests und beim Push auf `main`, auch nach einem Merge, führt er nur die Prüfungen aus.

Zum Veröffentlichen unter **Actions → Verify AGC and optionally publish Pages → Run workflow** den Branch `main` auswählen und **Publish the tested site to GitHub Pages (main only)** aktivieren. Das Kästchen ist standardmässig leer. Nur dieser manuelle Lauf kann `dist/` veröffentlichen, sobald der Build und alle acht Browser-Testgruppen bestanden sind.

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
| `src/asset-catalog.mjs`, `src/online-catalog.mjs`, `src/asset-loader.js`, `src/library-ui.js` | Modellkatalog, Integritätsprüfung und Auswahl |
| `src/scenery-reference.js`, `src/prop-actions.js`, `src/launchpad.js` | Objektbezüge, Spielaktionen und Sprungfelder |
| `src/conversation.js`, `src/prompt-objects.js` | Gemischte Chatvorschläge und Folgeänderungen |
| `scripts/local-prompt.js`, `scripts/game-prompt.swift` | Optionales Sprachmodell auf dem Mac |
| `src/openai-settings.js`, `scripts/openai-prompt.mjs` | Optionale OpenAI-Sitzung im lokalen Editor |
| `scripts/portable-editor.js`, `scripts/portable-server.mjs` | Download für den lokalen Editor |
| `src/enemies.js`, `src/enemy-model.js` | Platzierung, Verhalten und Darstellung der Gegner |
| `src/project.js` | Projektformat und Validierung |
| `tests/`, `scripts/` | Regressionstests, Produktionsprüfungen und Benchmarks |

Der synthetische Benchmark misst die Bewegung auf Testgeometrie.

```sh
node scripts/benchmark-walk.js
```

Die folgenden Befehle prüfen die veröffentlichte App mit generierter Testgeometrie.

```sh
node scripts/verify-production.js https://linobr.github.io/agc/
node scripts/verify-gameplay.js https://linobr.github.io/agc/
```

Ein erfolgreicher Test ersetzt keine Abnahme beliebiger Scans oder eine Messung auf echten Mobilgeräten.

</details>

## Status und Grenzen

AGC ist ein **MVP für spielbare 3D-Scans**. Die folgenden Grenzen gelten für den Editor.

| Grenze | Bedeutung |
| --- | --- |
| Ein Scan pro Projekt | GLB bis 250 MiB. Eingebettetes glTF, OBJ, STL, PLY oder OFF bis 32 MiB. Für OBJ, STL, PLY und OFF gelten maximal 600’000 Dreiecke. |
| Cleanup bis 600’000 Dreiecke | Für unterstützte statische Meshes. Dichtere Scans können die Bearbeitung einschränken. |
| Walk-Eingabe bis 100’000 Dreiecke | Weitere Dichte-, Regions- und Spawn-Grenzen gelten zusätzlich |
| Spiel erstellen | Bis zu 8’000 Zeichen für lokale Regeln und die optionale Web-KI |
| Kurzer Chat | 400 Zeichen pro Nachricht, bis zu 2’400 mit sichtbarem Kontext, bis zu vier unterstützte Aktionen plus Dekorationen pro KI-Vorschlag |
| Dekorationen | 833 mitgelieferte Modelle, 3’069 optionale Online-Modelle und 16 Vorlagen. Bis zu 8 Objekte pro Anfrage und 48 pro Szene. |
| Eigene 3D-Entwürfe | 1–16 einfache Formen je Entwurf, maximal 32 Formen pro Vorschlag vor der Vervielfältigung |
| Spielobjekte | Bis zu 100 pro Spiel, davon maximal 8 Gegner. Eine zugewiesene Spielaktion zählt als eigenes Spielobjekt. |
| `.agc` bis 2 MiB | Einstellungen und Rezepte, kein eingebetteter Scan |
| Spielbares ZIP | Bei einer GLB bis 16 MiB genügt die entpackte `index.html`. Bei grösseren Scans bis 250 MiB beide Dateien entpacken, `index.html` öffnen und die mitgelieferte `scan.glb` wählen. Massgeblich ist die GLB-Grösse nach einer allfälligen Konvertierung. |
| Keine vollständige Scan-Reparatur | Löcher, Texturen und fehlerhafte Geometrie benötigen eigene Prüfung |

Animierte oder instanzierte Meshes, dünne Flächen, falsche Skalierung und dichte Vegetation können Analyse oder Begehbarkeit begrenzen. Die Zielzahlen der Optimierung sind keine garantierten Ergebnisse. Die tatsächliche Bildrate hängt von Gerät, Browser und Szene ab.

**Game readiness** prüft den Startpunkt und die Siegbedingungen. Deaktiviert ein Pflichtobjekt das einzige Ziel dauerhaft, blockiert AGC den Export. Bei möglichen Hindernissen auf dem direkten Weg erscheint ein Hinweis. Wähle ihn aus und prüfe im **Game Test**, ob es einen Umweg gibt. Die Wandprüfung arbeitet mit Stichproben.

Auf dem Handy wechselst du mit dem Auge die Perspektive und setzt mit dem Fadenkreuz die Kamera zurück. Über **Pause** siehst du ganze Spielmeldungen, erledigte Aufgaben und den letzten Kontrollpunkt. Im **Game Test** führt das Ausgangssymbol zurück in den Editor, im **Walk Test** die Taste **Back to Editor**. Bei niedriger Decke oder einem Ziel ausserhalb des Blickfelds zeigt der Pfeil die nächste Laufrichtung. Die Meterangabe ist der horizontale Abstand zum Ziel.

**Export playable ZIP** enthält den vollständigen Originalscan. Bei separat enthaltener GLB prüft der Spieler die Datei mit SHA-256, bevor das Spiel startet. [Pine Island](https://linobr.github.io/agc/play/example/) ist direkt spielbar.

Auch ausgeblendete und zugeschnittene Bereiche bleiben im Originalscan enthalten. Entferne private Bereiche vor dem Import dauerhaft aus der Quelldatei, bevor du das Spiel teilst. Übernimm oder verwirf offene Vorschauen vor dem Export. **Cancel export** stoppt die Vorbereitung. Wenn du währenddessen die Szene wechselst oder Spielregeln bearbeitest, verwirft AGC die veraltete Ausgabe.

Beim Scanimport und Projektöffnen zeigt AGC den Fortschritt der Analyse. **Cancel analysis** bricht die Analyse ab und behält die aktuelle Szene. Die [technische Referenz](docs/TECHNICAL_GUIDE.md#share-a-playable-zip) beschreibt den Export.

## Dokumentation

| Du suchst … | Einstieg |
| --- | --- |
| Exaktes Verhalten, Algorithmen und Grenzwerte | [Technische Referenz](docs/TECHNICAL_GUIDE.md) |
| JSON-Felder, Validierung und Migration | [Projektformat](AGC_PROJECT_FORMAT.md) |
| Modelle prüfen und ergänzen | [Importanleitung](docs/asset-import.md) · [Grab3D Cozy](docs/cozy-sources.md) · [Kenney](docs/kenney-sources.md) |
| Bisherige Prüfungen und Entwicklungsstand | [Arbeitsprotokoll](AGC_PROGRESS.md) |
| Konkrete Daten hinter dem Diagramm | [Geometrie-Beispiel](docs/assets/geometry-sample.json) |

Die private Scan-Quelldatei, Zugangsdaten und lokale Prüfartefakte gehören nicht ins Repository. Der AGC-Code steht unter der [ISC-Lizenz](LICENSE). Die mitgelieferten Modelle von [Grab3D](https://grab3d.com/license/) und [Kenney](docs/kenney-sources.md) stehen unter CC0. Abhängigkeiten behalten ihre jeweiligen Lizenzen.
