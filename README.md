# Logbuch

![Eine Krabbe liest im Logbuch: der Tag nach Projekten, mit Erledigtem und Offenem](docs/logbuch.svg)

Am Abend weisst du nicht mehr, was du mit Claude alles gebaut hast und was noch liegen blieb. Das Logbuch schreibt mit: Nach jeder Aufgabe hält es kurz fest, was fertig wurde und was offen ist, über alle Projekte und Sitzungen auf diesem Computer.

- `/logbuch` zeigt den Tag, nach Projekten geordnet, mit Uhrzeit, Ergebnis, geänderten Dateien, Commits und offenen Punkten.
- `/logbuch offen` zeigt alles, was in den letzten 14 Tagen offen blieb.

## Die Knöpfe

- **‹ Früher / Später ›:** blättert zum vorigen oder nächsten Tag mit Einträgen.
- **☐:** hakt einen offenen Punkt ab. Ein zweiter Druck öffnet ihn wieder.
- **Weitermachen:** setzt einen offenen Punkt ins Eingabefeld, ohne ihn zu senden. Gehört er zu einem anderen Projekt, steht dessen Name davor.
- **Offenes:** alle offenen Punkte der letzten 14 Tage, über alle Projekte.
- **Zusammenfassen:** schreibt den Tag in 3 bis 5 Sätzen. Siehe «Was es kostet».
- **Kopieren:** legt den Tag als Markdown in die Zwischenablage.

## Am Abend

Ab 18:00 erscheint nach einer fertigen Antwort eine Zeile über dem Eingabefeld: «Heute: 5 Sachen erledigt, 2 offen», mit «Ansehen» und «Schliessen». Sie kommt einmal am Tag und nur in einer Sitzung, und zwar dort, wo du selbst geschrieben hast. Solange sie steht, zählt sie nach jeder Antwort in dieser Sitzung neu. Während Claude arbeitet, bleibt sie weg, und um Mitternacht verschwindet sie von selbst.

Hat eine andere Krabben-Mod über dem Eingabefeld etwas Wichtigeres zu sagen, wartet die Zeile, bis dort Platz ist.

## Wie ein Eintrag entsteht

Ohne KI, mit Mustern auf deinem Rechner:

- **Titel:** die erste Zeile deiner Nachricht, gekürzt. Sagt sie allein nichts («ja, mach das»), der Name der Sitzung.
- **Projekt:** der Ordner der Sitzung. Liegen darin mehrere Projekte, zählt das, in dem Claude Dateien geschrieben oder Befehle ausgeführt hat. Waren es mehrere, bleibt es beim Ordner der Sitzung.
- **Erledigt:** der erste Satz der Antwort, die geänderten Dateien und die Commits, auch die von Sub-Agenten.
- **Offen:** Listen unter «Noch offen», «Nächste Schritte» oder «Als Nächstes», nicht angekreuzte Kästchen und die Frage, mit der die Antwort endet. Eine solche Frage verschwindet, sobald du in der Sitzung weiterschreibst. Die anderen bleiben, bis du sie abhakst oder Claude in derselben Aufgabe eine neue Liste «Noch offen» schreibt oder sagt, dass nichts mehr offen ist. Was dann fehlt, wird abgehakt und lässt sich mit einem Druck wieder öffnen; dann bleibt es, bis du es abhakst.
- **Von selbst:** Was eine andere Sitzung oder eine geplante Aufgabe angestossen hat, steht als eigener Eintrag mit «von selbst» da. Es zählt nicht als erledigt und beantwortet keine Frage, die an dich ging.

Mehrere Antworten zur selben Aufgabe werden ein Eintrag: wenn du nur kurz weiterschreibst, wenn ähnliche Wörter vorkommen, wenn nur noch committet wird oder wenn innert einer Stunde dieselben Dateien dran sind. Nach drei Stunden Pause, in einem anderen Projekt und nach Mitternacht beginnt ein neuer.

Arbeitet ein Agent im Hintergrund weiter, kommt seine Arbeit zu der Aufgabe, die ihn gestartet hat.

Nicht festgehalten werden reine Fragen, bei denen Claude nur gelesen, gesucht oder etwas abgefragt hat (auch mit einem Agenten), sowie abgebrochene Antworten. Was vor einem Abbruch schon geändert wurde, kommt mit der nächsten fertigen Antwort ins Buch.

## Was es kostet

Nichts, ausser du drückst «Zusammenfassen». Dann geht **eine kleine Anfrage an Claude Haiku**, die zu deinem Verbrauch zählt. Das Ergebnis bleibt gespeichert, bis neue Einträge dazukommen.

## Einstellungen

- **Abendzeile** (an): aus heisst, das Logbuch meldet sich nie von selbst.
- **Abend ab** (18:00): von 15:00 bis 22:00.
- **Bewegung** (an): aus lässt die Krabbe stillsitzen.
- **Lieblingskrabbe** (leer): eine Krabbe nur für diese Mod.

## Installieren

```bash
claude plugin install logbuch --marketplace RON-000000/claude-logbuch
```

In der Desktop-App geht es auch über + neben dem Eingabefeld, dann Plugins, «Add marketplace» mit `RON-000000/claude-logbuch` und «Add plugin».

## Lieblingskrabbe

Im [Krabben-Studio](https://claude.ai/artifact/U2SLPkFUeryKgRmyCkurtN) hat jede Krabbe einen Code. Eine gewählte Lieblingskrabbe gilt in allen Krabben-Mods: mit `/krabben <Code>` in Krabbenteam oder «Überall verwenden» im Konfigurator der Kulissen. Gespeichert wird sie in `~/.claude/krabbe.json`. Ohne Lieblingskrabbe führt eine blaue mit Brille das Buch.

## Daten

- **Liest:** deine Nachrichten und woher sie kommen, die Antworten und welche Werkzeuge Claude benutzt, dazu den Namen der Sitzung und die Lieblingskrabbe. Den Inhalt deiner Dateien liest sie nicht.
- **Schreibt:** nach `~/.claude/krabben/logbuch/` (oder in den Ordner aus `CLAUDE_CONFIG_DIR`), eine Datei pro Tag und Sitzung. Nach 60 Tagen werden sie gelöscht. Ganze Nachrichten und Antworten werden nie gespeichert, nur die gekürzten Zeilen von oben.
- **Schlüssel und Passwörter:** Was danach aussieht, auch in Sätzen wie «Das Passwort für den Server ist …», wird vor dem Speichern durch «[entfernt]» ersetzt, mit eigenen Mustern und mit der Suche von Claude Code.
- **Sendet:** nur beim Druck auf «Zusammenfassen», und zwar die Einträge dieses Tages an Claude, über deine Anmeldung bei Claude Code. Sonst greift sie nicht aufs Netz zu.

Zum Löschen genügt es, den Ordner zu entfernen.

## Grenzen

- Ergebnis und offene Punkte sind so gut wie die Antwort formuliert ist. Steht Offenes nur nebenbei im Text, fehlt es im Logbuch.
- Ob zwei Nachrichten zur selben Aufgabe gehören, ist geraten. Manchmal stehen zwei Aufgaben in einem Eintrag oder eine in zweien. «Sachen erledigt» zählt die Einträge.
- Ob eine Nachricht von dir kommt, sagt Claude Code. Eine geplante Aufgabe ohne diese Angabe zählt wie eine von dir.
- Dateien, die ein Befehl im Terminal ändert, sieht sie nicht, nur die über die Schreibwerkzeuge von Claude. Dateien in temporären Ordnern lässt sie weg.
- Die Suche nach Schlüsseln ist sorgfältig, aber nicht lückenlos.
- Eine andere Sitzung schreibt mit, während die Seitenleiste offen ist? «Neu laden» holt ihre Einträge.
- Sitzungen, die Claude selbst aus einer anderen Sitzung startet, schreiben nicht mit.

## Herkunft

Eigene Umsetzung. Die Figur ist selbst gezeichnet und eng an das Maskottchen von Claude Code angelehnt, das Anthropic gehört. Das Projekt steht in keiner Verbindung zu Anthropic. Lizenz des Codes: MIT
