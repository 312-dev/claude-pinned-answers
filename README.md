# pinned-answers

A Claude Code plugin that keeps Claude's answers to your questions in a side pane until you acknowledge them.

When you ask a question mid-task, the answer scrolls away as soon as the work goes on. With this plugin Claude pins each answer (a topic, your question, and the full answer) as a card in a pane beside the chat. A card stays until you ack it, or until Claude supersedes it with a later answer. Sending your next message counts as having seen it.

![The Answers pane docked beside the chat, one card expanded](docs/screenshot.png)

## When the pane shows

- It stays hidden while an answer is still the latest message: it is already on screen.
- It opens when Claude keeps working after answering, so more output lands below the answer, and closes again when no such answer is left.
- In a terminal under 144 columns Claude Code keeps an unasked pane hidden, so the status line shows `📌 N pinned · /answers to show` instead. `/answers` opens it at any width.
- Sending a new message acks every answer pinned before it, so the pane closes and only answers from the new turn can bring it back. Only your own messages do this (typed, or sent through Remote Control): a turn started by another Claude session's message or a background task's notification leaves the answers open.
- The newest answer with output below it starts expanded; the rest are collapsed to their header.
- Closing the pane yourself also acks every answer on it. `/answers` opens it at any time.

## Keys and commands

| Action | How |
| --- | --- |
| Focus the pane | `ctrl+x tab`, or click it |
| Move between cards | `tab` |
| Expand or collapse a card | `enter` on its header, or click it |
| Ack the expanded card | `x`, or click `[x] ack` |
| Ack from the prompt | `/ack` (expanded card), `/ack a3`, `/ack all` |
| Open a card's image full size | click the thumbnail, or `enter` on it |
| Show the pane | `/answers` |

You can also just say in chat that you have taken an answer in; Claude clears it.

## How Claude uses it

The plugin gives Claude two tools:

- `pin_answer` with `topic`, `question`, `answer` (markdown), an optional `image` (absolute path to a PNG, such as a chart or screenshot) and an optional `supersedes` list of earlier ids. Claude calls it in the same reply that answers your question.
- `clear_answers` with `ids` and a `reason` (`acked` or `superseded`).

Both answer without a permission prompt, since they only change the plugin's own state.

## Per chat, and across resume

The board is kept with the conversation: `claude --resume` and `--continue` bring it back, a fork copies it, and `/clear` starts a new chat with an empty board.

## Requirements

Claude Code with plugin hooks modules (2.1.337 or later), in the fullscreen layout (`"tui": "fullscreen"` in settings), where a pane docks beside the transcript. A pane that opens by itself needs a wide enough terminal (about 110 to 144 columns, depending on whether you have opened it before); in a narrower one it waits until you widen the window or run `/answers`. Images draw in terminals with the kitty graphics protocol (kitty, Ghostty) or iTerm2's inline images; elsewhere the card shows the file name. Inside tmux they need `allow-passthrough` and `focus-events` on.

## Install

At the prompt of a Claude Code session:

```
/plugin install pinned-answers --marketplace 312-dev/claude-pinned-answers
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

From a shell:

```
claude plugin install pinned-answers --marketplace 312-dev/claude-pinned-answers
```

Or add the marketplace first, then install from it:

```
/plugin marketplace add 312-dev/claude-pinned-answers
/plugin install pinned-answers@claude-pinned-answers
```

## Development

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## License

MIT
