# Stream-Claude — Design

**Datum:** 2026-07-20
**Status:** abgenommen

> Sprachhinweis: Diese Spec ist auf Deutsch, weil sie die Entscheidungsgrundlage
> für den Autor ist. Code, Kommentare, README und Commit-Messages sind Englisch,
> da das Projekt öffentlich veröffentlicht wird.

## 1. Zweck

Ein Stream-Deck-Plugin zur Steuerung und Überwachung paralleler Claude-Code-Sessions.
Die obere Tastenreihe zeigt bis zu fünf Sessions gleichzeitig; die unteren Reihen
liefern Detailinformationen und Steuerung für die jeweils *ausgewählte* Session.

Das Werkzeug arbeitet ausschließlich lokal auf `127.0.0.1`. Es gibt keine
ausgehenden Netzwerkverbindungen, keine Telemetrie und keine Cloud-Anbindung.

### Zielplattform

macOS zuerst. Plattformspezifischer Code (AppleScript, Fensterfokus, PID-Auflösung)
wird hinter einer Schnittstelle gekapselt, damit Windows/Linux später nachrüstbar
bleiben, ohne jetzt Aufwand dafür zu investieren.

### Herkunft und Attribution

Abgeleitet von zwei MIT-lizenzierten Projekten:

- **agentsd** (Paul Tyng) — Zustandsmaschine, HTTP-Hook-Server, Permission-Handling,
  PID-Auflösung, Teststrategie. Diese Module werden portiert und angepasst.
- **claude-deck** (etechlead) — Slot-Pool-Konzept und Puls-Animation als Vorbild.

Beide werden in `NOTICE` und im README genannt.

## 2. Tastenbelegung (Stream Deck MK.2, 3×5)

```
Reihe 1:  [S1] [S2] [S3] [S4] [S5]                        ← Plugin
Reihe 2:  [Status] [Mode] [Stop] [Fenster <] [Fenster >]  ← Plugin | nativ
Reihe 3:  [<] [>] [Deny] [Always] [Approve]               ← nativ  | Plugin
```

Das Plugin stellt sieben Action-Typen bereit: `SessionSlot`, `Status`, `Mode`,
`Stop`, `Deny`, `AlwaysAllow`, `Approve`.

Vier Tasten sind **native Stream-Deck-Actions** und benötigen keinen Code:

- `[<] [>]` — Seiten-/Profilnavigation der Stream-Deck-Software.
- `[Fenster <] [Fenster >]` — Hotkey-Makros, die `cmd+^` bzw. `cmd+shift+^`
  senden (macOS-Systemkurzbefehl „Fenster der App wechseln"). Sie wirken auf die
  Vordergrund-App; deshalb holt der Slot-Klick VS Code zuvor nach vorn.

## 3. Architektur

```
Claude Code HTTP-Hooks → HookServer (127.0.0.1) → SessionManager → SlotBinder → Actions
```

| Modul | Herkunft | Verantwortung |
|---|---|---|
| `state-machine.ts` | portiert | Reine Übergangsfunktion über 5 Zustände, mit Guards |
| `hook-server.ts` | portiert | HTTP-Endpunkte, 16 Hook-Events, Permission offenhalten, PID-Auflösung |
| `session-manager.ts` | portiert, angepasst | Session-Registry, Permission-Queue, Auswahl, Retention |
| `slot-binder.ts` | neu | Zuordnung Slot↔Session, Sortierung nach Tastenkoordinaten, Überlauf |
| `renderer.ts` | neu | SVG-Erzeugung: Farben, Puls-Frames, Auswahlrahmen |
| `platform/macos.ts` | neu | `osascript`-Aufrufe, VS-Code-Fokus |
| `actions/*.ts` | teils portiert | Stream-Deck-Actions, binden an SessionManager-Events |

### Zustände

`DISCONNECTED → IDLE → PROCESSING → AWAITING_PERMISSION / AWAITING_ELICITATION`

Übernommen aus agentsd inklusive der Guards: Tool-Events aus `DISCONNECTED` werden
verworfen; `PostToolUse` bleibt in `PROCESSING` (erst `Stop` führt nach `IDLE`);
bei einer plugin-gehaltenen Berechtigung werden parallele Tool-Events unterdrückt,
damit die Session nicht versehentlich aus `AWAITING_PERMISSION` fällt und
automatisch abgelehnt wird.

### Port

Standard **9210**, überschreibbar per `STREAMCLAUDE_PORT`. Bewusst abweichend von
agentsds 9200, damit beide zum Vergleich parallel laufen können.

## 4. Darstellung der Slots

Leitregel: **Puls bedeutet, die Session arbeitet. Jeder andere Zustand ist statisch
farbig.**

| Zustand | Aussehen | Beschriftung |
|---|---|---|
| `PROCESSING` | blau, pulsierend | Projektname + aktuelles Tool |
| `AWAITING_PERMISSION` | gold, statisch | Tool + Restsekunden, z. B. `Bash? 87s` |
| `AWAITING_ELICITATION` | lila, statisch | Projektname |
| `IDLE` | grün, statisch | Projektname |
| kein Session gebunden | dunkelgrau | leer |
| **ausgewählt** | heller Rahmen, überlagert | — |

Rahmen und Farbe sind unabhängige Ebenen: Ein goldener Slot mit Rahmen wartet auf
eine Berechtigung **und** ist Ziel der nächsten Approve/Deny-Taste.

**Projektname** ist der Basename des `cwd` aus dem Hook-Payload — keine manuelle
Konfiguration nötig.

**Countdown bei Berechtigungen:** Da eine Anfrage nach 120 Sekunden automatisch
abgelehnt wird und Pulsieren laut Leitregel für `PROCESSING` reserviert ist, zeigt
der Slot die verbleibenden Sekunden. Dringlichkeit bleibt sichtbar, ohne die
Puls-Semantik zu verwässern.

**Animation:** Nur Slots im Zustand `PROCESSING` animieren. Frame-Rate gedrosselt
(Zielwert 4–6 fps), um die Last auf dem Stream-Deck-WebSocket zu begrenzen.

## 5. Interaktion

### Slot-Klick

Ein Klick wählt die Session aus **und** holt VS Code in den Vordergrund. Eine Geste,
in jedem Zustand dieselbe Bedeutung. Anschließend greift der native
`cmd+^`-Fensterwechsel auf Reihe 2.

Läuft VS Code nicht, bleibt der Klick folgenlos (nur Auswahl, kein Fehler).

### Auswahl-Automatik

- Existiert **genau eine** Session, ist sie stets ausgewählt. Approve/Deny wirken
  ohne Zusatzklick.
- Ab **zwei** Sessions wechselt die Auswahl **nie** automatisch — auch nicht bei
  eingehenden Berechtigungsanfragen.
- Kommt eine zweite Session hinzu, bleibt die bisher automatisch ausgewählte
  Session ausgewählt. Die Auswahl wandert ab diesem Moment nur noch per Klick.
- Endet eine Session, sodass genau eine übrig bleibt, greift die Automatik wieder
  und wählt diese aus.

Begründung: Springt die Auswahl automatisch auf eine anfragende Session, kann ein
Tastendruck die falsche Session betreffen und eine ungewollte Operation genehmigen.
Ein goldener Slot *meldet* sich, *übernimmt* aber nicht.

### Approve / AlwaysAllow / Deny

Wirken ausschließlich auf die ausgewählte Session. Jede Taste trägt den Namen der
Zielsession als Untertitel, damit im Moment des Drückens eindeutig ist, was
betroffen ist. Hat die ausgewählte Session nichts offen, sind alle drei grau und
ohne Wirkung.

`AlwaysAllow` ergänzt zusätzlich eine Erlaubnisregel mit Geltungsbereich Session.

### Stop

Sendet `SIGINT` an die PID der ausgewählten Session. Die PID wird serverseitig
über den Remote-Port der Hook-Verbindung per `lsof` aufgelöst. Wirkt nur, wenn die
Session nicht `DISCONNECTED` oder `IDLE` ist.

## 6. Lebensdauer von Slots

Ein Slot wird frei, wenn

1. die Session per `SessionEnd` endet, oder
2. **60 Minuten** ohne Aktivität vergangen sind (`STREAMCLAUDE_SESSION_TTL_MIN`).

Der lange Standardwert ist beabsichtigt: Fertigmeldungen sollen eine Pause
überdauern. Ein manuelles Wegräumen gibt es nicht — es hätte als einzigen Zweck,
Platz für eine sechste Session zu schaffen, und Überlauf ist der seltene Fall.

**Überlauf:** Laufen mehr als fünf Sessions, zeigen die Slots die fünf zuletzt
aktiven; ältere fallen still heraus und erscheinen wieder, sobald sie ein Event
senden. Der `SessionManager` verwaltet unbegrenzt viele Sessions; die Begrenzung
betrifft nur die Anzeige.

**Ausdrücklich nicht in v1:** Cycle-Button und manuelles Wegräumen per Long-Press.
Beide gehören zusammen und werden gemeinsam nachgerüstet, falls Überlauf im Alltag
stört.

## 7. Fehlerverhalten

- **Permission-Timeout** sendet ein explizites Deny, nie eine mehrdeutige leere
  Antwort.
- **Session ohne `SessionStart`** (etwa nach Plugin-Neustart) wird als `IDLE`
  angelegt, damit nachfolgende Events normal greifen.
- **Session endet, während ihr Slot ausgewählt ist:** Slot fällt auf leer zurück,
  Auswahl wird gelöscht; Approve/Deny/Stop werden grau.
- **VS Code läuft nicht:** Slot-Klick wählt nur aus, ohne Fehler.
- **Port belegt:** Fehler wird geloggt, Plugin läuft weiter (Slots bleiben leer).
- **Unbehandelte Ausnahmen** werden geloggt statt den Plugin-Prozess zu beenden.

## 8. Tests

Portiert aus agentsd (48 Tests) und angepasst:

- `state-machine` — Übergänge und Guards
- `session-manager` — Registry, Permission-Queue, Retention
- `hook-server` — Endpunkte, Payload-Grenzen, Permission-Offenhalten, Timeout

Neu:

- `slot-binder` — Zuordnung, Sortierung nach Koordinaten, Überlaufverhalten
- Auswahllogik — insbesondere: Auto-Auswahl **nur** bei genau einer Session; keine
  Übernahme bei eingehender Berechtigung, sobald zwei oder mehr Sessions existieren

Nicht automatisiert getestet: `renderer` (SVG-Ausgabe) und `platform/macos`
(`osascript`) — beides sinnvoller manuell zu prüfen.

## 9. Konfiguration

| Variable | Standard | Wirkung |
|---|---|---|
| `STREAMCLAUDE_PORT` | `9210` | Port des lokalen Hook-Servers |
| `STREAMCLAUDE_SESSION_TTL_MIN` | `60` | Minuten ohne Aktivität bis ein Slot frei wird |
| `STREAMCLAUDE_DEBUG` | nicht gesetzt | Bei `1`: `GET /debug/sessions` liefert einen JSON-Schnappschuss |

## 10. Installation

Ein Skript trägt HTTP-Hooks für alle 16 Events in `~/.claude/settings.json` ein und
entfernt sie wieder (`hooks:install` / `hooks:uninstall`). Es erkennt eigene
Einträge an der URL und lässt fremde Hooks unangetastet — agentsd und Stream-Claude
können dadurch gefahrlos nebeneinander installiert sein.

Da die Hooks in der globalen Benutzerkonfiguration liegen, wirkt das Plugin für
jede Claude-Code-Oberfläche, die diese Datei liest: CLI, VS-Code-Extension,
JetBrains-Extension.

## 11. Offene Punkte für spätere Versionen

- Cycle-Button und manuelles Wegräumen (siehe Abschnitt 6)
- Windows-/Linux-Unterstützung (`lsof` und `osascript` sind macOS/Unix-spezifisch)
- Präziser Fensterfokus per `code <cwd>` statt blindem `cmd+^`-Zyklus
