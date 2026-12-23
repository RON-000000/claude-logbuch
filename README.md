# Logbuch

![Eine Krabbe liest im Logbuch: der Tag nach Projekten, mit Erledigtem und Offenem](docs/logbuch.svg)

Am Abend weisst du nicht mehr, was du mit Claude alles gebaut hast und was noch liegen blieb. Das Logbuch schreibt mit: Nach jeder Aufgabe hält es kurz fest, was fertig wurde und was offen ist, über alle Projekte und Sitzungen auf diesem Computer.

- `/logbuch` zeigt den Tag, nach Projekten geordnet, mit Uhrzeit, Ergebnis, geänderten Dateien, Commits und offenen Punkten.
- `/logbuch offen` zeigt alles, was in den letzten 14 Tagen offen blieb.

## Die Knöpfe

- **‹ Früher / Später ›:** blättert zum vorigen oder nächsten Tag mit Einträgen.
- **☐:** hakt einen offenen Punkt ab. Ein zweiter Druck öffnet ihn wieder.
- **Offenes:** alle offenen Punkte der letzten 14 Tage, über alle Projekte.
- **Zusammenfassen:** schreibt den Tag in 3 bis 5 Sätzen. Siehe «Was es kostet».
- **Kopieren:** legt den Tag als Markdown in die Zwischenablage.

## Am Abend

Ab 18:00 erscheint nach einer fertigen Antwort eine Zeile über dem Eingabefeld: «Heute: 5 Sachen erledigt, 2 offen», mit «Ansehen» und «Schliessen». Sie kommt einmal am Tag und nur in einer Sitzung, auch wenn mehrere laufen. Während Claude arbeitet, bleibt sie weg, und um Mitternacht verschwindet sie von selbst.

## Wie ein Eintrag entsteht

Ohne KI, mit Mustern auf deinem Rechner:

- **Titel:** die erste Zeile deiner Nachricht, gekürzt. Sagt sie allein nichts («ja, mach das»), der Name der Sitzung.
- **Erledigt:** der erste Satz der Antwort, die geänderten Dateien und die Commits, auch die von Sub-Agenten.
- **Offen:** Listen unter «Noch offen», «Nächste Schritte» oder «Als Nächstes», nicht angekreuzte Kästchen und die Frage, mit der die Antwort endet. Eine solche Frage verschwindet, sobald du in der Sitzung weiterschreibst. Die anderen Punkte bleiben, bis du sie abhakst.

Mehrere Antworten zur selben Aufgabe werden ein Eintrag: wenn du nur kurz weiterschreibst, wenn ähnliche Wörter vorkommen, wenn nur noch committet wird oder wenn innert einer Stunde dieselben Dateien dran sind. Nach drei Stunden Pause, in einem anderen Projekt und nach Mitternacht beginnt ein neuer.

Nicht festgehalten werden reine Fragen, bei denen Claude nur gelesen und gesucht hat, sowie abgebrochene Antworten. Was vor einem Abbruch schon geändert wurde, kommt mit der nächsten fertigen Antwort ins Buch.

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

- **Liest:** deine Nachrichten, die Antworten und welche Werkzeuge Claude benutzt, dazu den Namen der Sitzung und die Lieblingskrabbe. Den Inhalt deiner Dateien liest sie nicht.
- **Schreibt:** nach `~/.claude/krabben/logbuch/` (oder in den Ordner aus `CLAUDE_CONFIG_DIR`), eine Datei pro Tag und Sitzung. Nach 60 Tagen werden sie gelöscht. Ganze Nachrichten und Antworten werden nie gespeichert, nur die gekürzten Zeilen von oben.
- **Schlüssel und Passwörter:** Was danach aussieht, wird vor dem Speichern durch «[entfernt]» ersetzt, mit eigenen Mustern und mit der Suche von Claude Code.
- **Sendet:** nur beim Druck auf «Zusammenfassen», und zwar die Einträge dieses Tages an Claude, über deine Anmeldung bei Claude Code. Sonst greift sie nicht aufs Netz zu.

Zum Löschen genügt es, den Ordner zu entfernen.

## Grenzen

- Ergebnis und offene Punkte sind so gut wie die Antwort formuliert ist. Steht Offenes nur nebenbei im Text, fehlt es im Logbuch.
- Ob zwei Nachrichten zur selben Aufgabe gehören, ist geraten. Manchmal stehen zwei Aufgaben in einem Eintrag oder eine in zweien. «Sachen erledigt» zählt die Einträge.
- Dateien, die ein Befehl im Terminal ändert, sieht sie nicht, nur die über die Schreibwerkzeuge von Claude. Dateien in temporären Ordnern lässt sie weg.
- Die Suche nach Schlüsseln ist sorgfältig, aber nicht lückenlos.
- Eine andere Sitzung schreibt mit, während die Seitenleiste offen ist? «Neu laden» holt ihre Einträge.
- Sitzungen, die Claude selbst aus einer anderen Sitzung startet, schreiben nicht mit.

## Herkunft

Eigene Umsetzung. Die Figur ist selbst gezeichnet und eng an das Maskottchen von Claude Code angelehnt, das Anthropic gehört. Das Projekt steht in keiner Verbindung zu Anthropic. Lizenz des Codes: MIT
