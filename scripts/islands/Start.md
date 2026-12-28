# AGC · Randflug

**Direkt spielen** · [Randflug](Spiele/Randflug.html) oder [North](Spiele/North.html) im Browser öffnen und Play wählen. Beide Spiele sind vollständig eingebettet. Sie brauchen weder Server noch KI.

**Bearbeiten auf dem Mac** · [AGC starten.command](AGC%20starten.command) im Finder öffnen. Das Terminal offen lassen. Der Editor öffnet sich auf diesem Mac unter http://127.0.0.1:41993/agc/. Bei Bedarf im Terminal im Paketordner mit **zsh "AGC starten.command"** starten. Python 3 unter /usr/bin/python3 ist erforderlich. Mit Ctrl+C beenden.

1. **Open Project** wählen und im Ordner **Spiele** [Randflug.agc](Spiele/Randflug.agc) oder [North.agc](Spiele/North.agc) öffnen. Die Insel erzeugt ihren Boden selbst.
2. **Game Test** starten. Kristall A und eine Alternative sowie vier sichere Landungen sind Pflicht. Der Stern ist freiwillig. Die Fläche schrumpft mit jedem Absprung um 20 %.
3. Mit **Back to Editor** zurückgehen. **Save Project** speichert die bearbeitbare Fassung. **Export playable ZIP** enthält die neue spielbare HTML. Jede Runde startet mit leeren Zählern.

## Flugwege

- **Randflug** · Zuerst nach rechts zu A (Ruby) laufen. Kurz vor dem Rand mit Shift + D und Leertaste abspringen. Sobald A abgehakt ist, mit Shift + A nach links umkehren. B links holen und zur Mitte laufen.
- **North** · Zuerst nach oben zu C laufen, mit Shift + W und Leertaste abspringen. Bei C✓ mit Shift + S zurück. A rechts holen und zur Mitte zurückkehren. B liegt ausser Reichweite.
- **Touch** · Einen Richtungspfeil halten. Kurz vor dem Rand mit dem anderen Daumen **Sprint jump** gedrückt halten. Beim Häkchen mit dem ersten Daumen auf den Gegenpfeil gleiten. Nach der Landung loslassen.
- Nach der Rückkehr dreimal einzeln mit Leertaste oder **Jump** springen und jeweils sicher landen. **Restart** setzt auch die Inselgrösse zurück.

Für eine neue Insel bei **Built-in rules** bleiben. Ein Beispiel ist „Sammle Kristall A und einen von B oder C. Die Insel schrumpft bei jedem Sprung um 20 Prozent. Vier sichere Landungen und ein freiwilliger Stern.“ Bei unbestätigtem Weg lässt sich die Szene weiter bearbeiten und speichern. Der Export braucht einen bestätigten Sieg.

## Die Kristallrolle klären

Füge im leeren Editor an den Beispielsatz oben **Kristall B ist Pflicht.** an. Wähle **Spiel erstellen**. Der Auftrag nennt jetzt zwei verschiedene Pflichtkristalle.

- Bei **Welcher Kristall ist Pflicht?** tippe **A**. Die beiden anderen Kristalle bleiben Alternativen. Mit **Abbrechen** kehrst du zum vollständigen Auftrag zurück.
- Wähle **Prüfen** und kontrolliere **Pflicht · Kristall A + Wahl · B oder C**. Erst **Spiel übernehmen** erstellt die Szene.
- Probiere vier sichere Landungen und sammle links B und oben C. Der Zähler bleibt bei 1/2. Rechts bei A gewinnst du. Bei **Restart** beginnen beide Zähler wieder bei null.

**Beim Schreiben** bleibt **Prüfen** inaktiv, solange deine Tastatur das Zeichen noch zusammensetzt. Schliesse die Zeichenauswahl ab. Bestätige die fertige Antwort einmal mit Enter oder **Prüfen**. Escape ausserhalb der Zeichenauswahl verwirft die Antwort.

Für die umgekehrte Rolle tippe auf die Rückfrage **B**. Jetzt brauchst du B und entweder A oder C. Nach vier Landungen ergeben A und C zusammen nur 1/2. Links bei B gewinnst du.

Der Starter stellt nur die lokalen Editor-Dateien bereit. Online-Modelle, externe Bibliotheken und Cloud-KI sind für dieses Paket nicht eingerichtet. Für die Weitergabe eines Spiels genügt dessen HTML.

## Zwei von drei mit Pflichtkristall

Gib im leeren Editor „Sammle zwei von drei Kristallen. Du musst Kristall B sammeln. Die Insel schrumpft pro Sprung um 20 %. Lande viermal sicher.“ ein.

- Die Vorschau zeigt **Pflicht · Kristall B + Wahl · A oder C**. Übernimm das Spiel. A rechts und C oben ergeben zusammen 1/2. Links bei B wird daraus 2/2. Zum Sieg brauchst du zusätzlich vier sichere Landungen.
- Für eine freie Runde lasse den Satz mit B weg. Schreibst du ausdrücklich **beliebige zwei** und verlangst zugleich B, fragt AGC nach. Wähle **frei** für alle drei Paare oder **B** für A+B und B+C.

## Pflichtrolle ändern

Öffne eine Insel mit zwei benötigten Kristallen aus drei. Gib im Editor „Die Insel schrumpft pro Sprung um 15 %. Kristall B ist Pflicht.“ ein. Prüfe **B + Wahl · A oder C** und die vier Landungen. Mit „Kristall C ist Pflicht.“ wechselst du anschliessend nur die Rolle. A und B allein reichen dann auch nach vier Landungen nicht. A und C reichen.

Bei widersprüchlichen Vorgaben kannst du die Frage abbrechen oder eine Rolle wählen. Die gemischte Regel unterstützt genau einen Pflichtkristall und eine Alternative. Ein Sammelverbot oder zwei fest benannte Pflichtkristalle erfordern eine Entscheidung. Die Vorschau muss zu deinem Wunsch passen, bevor du sie übernimmst.
