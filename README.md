# pinned-answers

A Claude Code plugin that keeps what needs your attention in a side pane until it is dealt with: Claude's answers to your questions, and the decisions Claude is waiting on from you.

When you ask a question mid-task, the answer scrolls away as soon as the work goes on, and a question Claude asks you at the end of a long reply is easy to skip. With this plugin Claude pins each one as a card in a "Needs attention" pane beside the chat: an answer card in teal (a topic, your question, the full answer) or a decision card in orange (a topic, what it needs from you, the options and its recommendation). A card's header is its label and topic in its kind's color; with more than one item open, Decisions and Answers each get a section header. A card stays until you ack it, Claude clears it because your message dealt with it, or a later pin supersedes it. A message of yours about something else leaves it open.

![The pane docked beside the chat, one card expanded](docs/screenshot.png)

## When the pane shows

- It stays hidden while an answer is still the latest message: it is already on screen. A decision shows as soon as Claude's turn ends, since the chat is then waiting on you (and its cmux row carries the orange badge).
- It opens once more output lands below an item (Claude kept working, or you moved on to something else), and closes again when no such item is left.
- In a terminal under 144 columns Claude Code keeps an unasked pane hidden, so the status line shows `📌 N need attention · /attention to show` instead. `/attention` opens it at any width.
- Each card has a label, counted per chat: `` `1 ``, `` `2 ``... (a backtick and a number) for decisions, A1, A2... for answers. Type `` ` `` or `#` in the prompt box to pick an open item (`` `2 `` or `#A1`, filtered by number or topic as you type); when you send, the plugin adds a note for Claude naming that item, so it cannot attach your reply to the wrong one. The older `#D2` form still works. The card your draft's last reference names expands as you type, and stays expanded after you send.
- In cmux with Grayson's custom sidebar, the chat's row shows its open decision count as an orange badge, in place of the blue unread count (`cmux-sidebar-decisions` in his dotfiles; elsewhere nothing happens).
- When you send a message that names no item while the pane is on screen, the card you have open goes with it, for Claude alone: a reply such as "yes" or "go with B" that would be unclear in the chat is taken as being about what you were reading.
- Each of your messages carries a note for Claude alone (not shown in the chat) listing every open item and how many of your messages ago it was pinned, with the order to clear what the message dealt with and any answer gone stale (3 or more messages old with nothing needing it), so the pane does not fill up with old answers.
- Scrolling a long open card keeps its header line pinned under the pane's title, so you still see which item you are reading.
- In the chat, each pin, clear or highlight call draws as one line (`📌 Pinned D5 decision · topic`), since the pane already shows the item in full; ctrl+o shows the whole call.
- Claude can also highlight the chat itself there: an orange wash on its row plus a flagged line saying why. It calls `highlight_chat` with a few-word reason, or passes `highlight` with a `pin_item`. The highlight lasts until your next message in that chat; an empty reason removes it sooner.
- Your next message acks nothing by itself. Claude clears the items that message dealt with, and the rest stay. So that an item you just answered does not flash up first, a closed pane waits through Claude's first step (or until its reply ends, if sooner) before opening; a pane already open stays open.
- Decisions draw above answers. The oldest decision with output below it starts expanded (else the newest such answer); the rest are collapsed to their header.
- Closing the pane yourself acks every item on it. `/attention` opens it at any time.

## Keys and commands

| Action | How |
| --- | --- |
| Focus the pane | `ctrl+x tab`, or click it |
| Move between cards | `tab` |
| Expand or collapse a card | `enter` on its header, or click it |
| Ack the expanded card | `x`, or click `[x] ack` |
| Ack from the prompt | `/ack` (expanded card), `` /ack `2 ``, `/ack A1`, `/ack all` |
| Answer a specific item | `#` in the prompt box, pick it, write your reply |
| Open a card's image full size | click the thumbnail, or `enter` on it |
| Show the pane | `/attention` |

You can also just say in chat that you have taken something in; Claude clears it.

## How Claude uses it

The plugin gives Claude two tools:

- `pin_item` with `kind` (`answer` or `decision`), `topic`, `question`, `body` (markdown), an optional `image` (absolute path to a PNG, such as a chart or screenshot) and an optional `supersedes` list of earlier ids. Claude calls it in the same reply that answers your question or asks you to decide, including when that reply ends its turn.
- `clear_items` with `ids` (labels such as `` `2 `` or `A1`; `D2` and older `a3` ids also work) and a `reason` (`acked` or `superseded`). When you send a message, Claude first clears the items it dealt with.

Both answer without a permission prompt, since they only change the plugin's own state.

## Per chat, and across resume

The board is kept with the conversation: `claude --resume` and `--continue` bring it back, a fork copies it, and `/clear` starts a new chat with an empty board.

## Requirements

Claude Code with plugin hooks modules (2.1.337 or later), in the fullscreen layout (`"tui": "fullscreen"` in settings), where a pane docks beside the transcript. A pane that opens by itself needs a wide enough terminal (about 110 to 144 columns, depending on whether you have opened it before); in a narrower one it waits until you widen the window or run `/attention`. Images draw in terminals with the kitty graphics protocol (kitty, Ghostty) or iTerm2's inline images; elsewhere the card shows the file name. Inside tmux they need `allow-passthrough` and `focus-events` on.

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
