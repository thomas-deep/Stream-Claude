# Stream-Claude

*Deutsche Version — [English version](README.md)*

Bis zu fünf parallele [Claude Code](https://claude.ai/code)-Sessions auf dem
Stream Deck: Live-Status pro Taste, Permission-Freigabe und Stop-Steuerung
direkt über die Hardware. Vollständig lokal — das Plugin bindet ausschließlich
an `127.0.0.1` und baut keine ausgehenden Netzwerkverbindungen auf.

![Fünf parallele Sessions: Permission-Prompt mit Countdown (gold), arbeitend (Pulse), Frage (lila), Idle (grün)](docs/2_Stream-Claude_multi-session.png)

*Fünf parallele Sessions — Gold: Permission-Prompt mit Countdown, oranger
Pulse: arbeitet, Lila: Frage, Grün: Idle. Untere Reihe: Deny / Always /
Approve für die ausgewählte Session.*

![Einzelne Session wartet auf Bash-Freigabe mit 110-s-Countdown](docs/1_Stream-Claude_single-session.png)

*Eine einzelne Session wartet auf eine `Bash`-Freigabe — der Slot zeigt Tool
und Rest-Countdown; die Aktionstasten tragen den Projektnamen.*

## Voraussetzungen

- macOS 13+
- Stream Deck App 6.6+ und ein Stream-Deck-Gerät
- Node.js 20+
- Claude Code mit Unterstützung für HTTP-Hooks

## Funktionsweise

```
Claude Code Hooks → HTTP-Server (127.0.0.1:9210) → SessionManager → SlotBinder → Stream-Deck-Tasten
```

`PermissionRequest`-Hooks halten die HTTP-Antwort offen (bis zu 120 s), sodass
ein Tastendruck den Prompt beantwortet. Bei Timeout wird ein explizites Deny
gesendet.

## Installation

```sh
git clone https://github.com/thomas-deep/Stream-Claude.git && cd Stream-Claude
npm install
npm run build
npm run link                 # Plugin bei Stream Deck registrieren
npm run hooks:install        # HTTP-Hooks in ~/.claude/settings.json eintragen
```

Anschließend die Stream-Deck-App neu starten. Die Aktionen erscheinen unter
„Stream-Claude".

## Empfohlenes Layout (MK.2, 3×5)

| | | | | |
|---|---|---|---|---|
| Slot | Slot | Slot | Slot | Slot |
| Status | Mode | Stop | *Hotkey: nächstes Fenster* | *Hotkey: vorheriges Fenster* |
| *Seite ←* | *Seite →* | Deny | Always | Approve |

Kursive Tasten sind native Stream-Deck-Aktionen (Hotkeys/Navigation), nicht
Teil dieses Plugins. Konfiguriere `cmd+^`-Hotkeys zum Fensterwechsel, um nach
einem Slot-Druck zwischen VS-Code-Fenstern zu wechseln.

## Verhalten

- **Slot-Druck** wählt die Session aus und holt deren Frontend in den
  Vordergrund — pro Session aus dem Prozessbaum erkannt (VS Code, die
  Claude-Desktop-App, Ghostty, iTerm, Terminal). Fallback ist VS Code;
  aktiviert wird nur eine bereits laufende App, nie eine neu gestartet.
- **Auswahl**: Bei genau einer Session ist diese immer automatisch
  ausgewählt. Ab zwei Sessions ändert sich die Auswahl nur durch Druck auf
  einen Slot — eine eingehende Permission-Anfrage übernimmt sie nie.
- **Pulsieren** bedeutet, die Session arbeitet. Alle anderen Zustände sind
  statische Farben: Gold = Permission-Prompt (mit Countdown), Lila = Frage,
  Grün = Idle.
- **Approve / Always / Deny** wirken nur auf die ausgewählte Session und
  zeigen deren Projektnamen, solange eine Permission aussteht; ansonsten grau
  und ohne Funktion.
- **Aufbewahrung**: Ein Slot wird bei Session-Ende oder nach 60 Minuten ohne
  Aktivität freigegeben.

## Konfiguration

| Umgebungsvariable | Standard | Wirkung |
|---|---|---|
| `STREAMCLAUDE_PORT` | `9210` | Port des Hook-Servers |
| `STREAMCLAUDE_SESSION_TTL_MIN` | `60` | Minuten Inaktivität, bevor eine Session entfernt wird |
| `STREAMCLAUDE_DEBUG` | nicht gesetzt | `1` aktiviert `GET /debug/sessions` |

## Deinstallation

```sh
npm run hooks:uninstall
npm run unlink
```

## Danksagungen

Stream-Claude steht auf den Schultern von
[agentsd](https://github.com/paultyng/agentsd) von Paul Tyng (State Machine,
Hook-Server, Permission-Handling) und
[claude-deck](https://github.com/etechlead/claude-deck) von etechlead
(Slot-Pool- und Pulse-Animations-Konzept). Beide MIT — siehe `NOTICE`.

## Lizenz

MIT — siehe `LICENSE`.
