# Stream-Claude

*English version — [Deutsche Version](README.de.md)*

Up to five parallel [Claude Code](https://claude.ai/code) sessions on your
Stream Deck: live state per key, permission approval, and stop control from
hardware. Fully local — the plugin binds to `127.0.0.1` and makes no outbound
network connections.

![Five parallel sessions: permission prompt with countdown (gold), working (pulse), question (purple), idle (green)](docs/2_Stream-Claude_multi-session.png)

*Five parallel sessions — gold: permission prompt with countdown, orange pulse:
working, purple: question, green: idle. Bottom row: Deny / Always / Approve for
the selected session.*

![Single session awaiting Bash permission with 110 s countdown](docs/1_Stream-Claude_single-session.png)

*A single session awaiting a `Bash` permission — the slot shows the tool and
the remaining countdown; the action keys carry the project name.*

## Requirements

- macOS 13+
- Stream Deck app 6.6+ and a Stream Deck device
- Node.js 20+
- Claude Code with HTTP hooks support

## How it works

```
Claude Code hooks → HTTP server (127.0.0.1:9210) → SessionManager → SlotBinder → Stream Deck keys
```

`PermissionRequest` hooks hold the HTTP response open (up to 120 s) so a key
press answers the prompt. On timeout an explicit deny is sent.

## Install

```sh
git clone https://github.com/thomas-deep/Stream-Claude.git && cd Stream-Claude
npm install
npm run build
npm run link                 # register plugin with Stream Deck
npm run hooks:install        # add HTTP hooks to ~/.claude/settings.json
```

Restart the Stream Deck app afterwards. Actions appear under "Stream-Claude".

## Recommended layout (MK.2, 3×5)

| | | | | |
|---|---|---|---|---|
| Slot | Slot | Slot | Slot | Slot |
| Status | Mode | Stop | *Hotkey: next window* | *Hotkey: prev window* |
| *Page ←* | *Page →* | Deny | Always | Approve |

Italic keys are native Stream Deck actions (hotkeys/navigation), not part of
this plugin. Configure `cmd+^` window-cycling hotkeys to flip between VS Code
windows after a slot press brings VS Code to the front.

## Behavior

- **Slot press** selects the session and brings its own frontend to the
  front — detected per session from the process tree (VS Code, the Claude
  desktop app, Ghostty, iTerm, Terminal). Falls back to VS Code; only ever
  activates an app that is already running, never launches one.
- **Selection**: with exactly one session it is always auto-selected. With
  two or more, selection changes only by pressing a slot — an incoming
  permission request never steals it.
- **Pulse** means the session is working. All other states are static colors:
  gold = permission prompt (with countdown), purple = question, green = idle.
- **Approve / Always / Deny** act on the selected session only and show its
  project name while a permission is pending; gray and inert otherwise.
- **Retention**: a slot frees on session end or after 60 minutes without
  activity.

## Configuration

| Env var | Default | Effect |
|---|---|---|
| `STREAMCLAUDE_PORT` | `9210` | Hook server port |
| `STREAMCLAUDE_SESSION_TTL_MIN` | `60` | Minutes of inactivity before a session is dropped |
| `STREAMCLAUDE_DEBUG` | unset | `1` exposes `GET /debug/sessions` |

## Uninstall

```sh
npm run hooks:uninstall
npm run unlink
```

## Acknowledgments

Stream-Claude stands on the shoulders of
[agentsd](https://github.com/paultyng/agentsd) by Paul Tyng (state machine,
hook server, permission handling) and
[claude-deck](https://github.com/etechlead/claude-deck) by etechlead
(slot pool and pulse animation concept). Both MIT — see `NOTICE`.

## License

MIT — see `LICENSE`.
