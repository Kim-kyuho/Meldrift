# Keyboard Shortcuts

All available keyboard shortcuts on the **Meldrift Free Board** are listed below.

> Canvas shortcuts (`1`, `2`, `m`, `i`, `t`, `d`, `Shift + ,`, `Shift + .`) are active only when no card editor, text input, menu, or modal dialog is focused.
>
> Shortcuts follow the key position on a US layout, so they also work while typing in Korean, Japanese, or other non-Latin input modes (for example, the `M` key creates a Memo even when it types `ㅡ`).

## Global & Dialogs

| Shortcut | Action | Notes |
| --- | --- | --- |
| `Ctrl + Shift + P` / `Cmd + Shift + P` | Open Help modal | Works globally, including while editing a memo |
| `Esc` | Close active dialog or menu | Closes Help, About, Markdown Preview, or Help quick actions |

## Canvas Modes, Card Creation & Memo Navigation

| Key | Action | Notes |
| --- | --- | --- |
| `1` | Toggle Selection mode | Press again to return to Panning mode |
| `2` | Toggle Freehand Drawing mode | Press again to return to Panning mode |
| `m` | Create a Memo card | Disabled while drawing or multi-selecting |
| `i` | Open Image upload picker | Disabled while drawing or multi-selecting |
| `t` | Create a Table card | Disabled while drawing or multi-selecting |
| `d` | Create a Mermaid diagram card | Disabled while drawing or multi-selecting |
| `Shift + ,` (`<`) | Select the memo before the selected memo | With no memo selected, jumps to the first memo. Not while editing |
| `Shift + .` (`>`) | Select the memo after the selected memo | With no memo selected, jumps to the last memo. Not while editing |

## Trackpad, Mouse & Touch

| Gesture | Action | Notes |
| --- | --- | --- |
| Two-finger swipe (trackpad) / Mouse wheel | Pan the board | Over a selected or editing card, scrolls the card's contents instead |
| `Shift` + Mouse wheel | Pan the board horizontally | |
| Pinch (trackpad) / `Ctrl` + Mouse wheel | Zoom in / out around the pointer | Same as pinching on a touch screen |
| One-finger drag / Two-finger pinch (touch screen) | Pan / Zoom in / out | |

## Selected Card

Active when a card is selected, not while editing its contents.

| Action | macOS | Windows / Linux | Notes |
| --- | --- | --- | --- |
| Delete the selected card | `Ctrl + D` | `Delete` | Opens the same confirmation as the toolbar's Delete button |

## Memo Markdown Editor

Active when editing inside a Memo card.

### Inline Formatting

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Bold | `Cmd + B` | `Ctrl + B` |
| Italic | `Cmd + I` | `Ctrl + I` |
| Underline | `Cmd + U` | `Ctrl + U` |
| Insert / Edit Link | `Cmd + K` | `Ctrl + K` |
| Highlight | `Cmd + Shift + H` | `Ctrl + Shift + H` |
| Inline Code | ``Cmd + Shift + ` `` or ``Ctrl + ` `` | ``Ctrl + Shift + ` `` |
| Strikethrough | `Ctrl + T` | `Alt + Shift + 5` |
| Clear Formatting | `Cmd + \` | `Ctrl + \` |
| Undo (Editor) | `Cmd + Z` | `Ctrl + Z` |

### Headings, Lists & Blocks

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Heading 1 – 6 | `Ctrl + 1`..`6` or `Cmd + Option + 1`..`6` | `Ctrl + Alt + 1`..`6` |
| Paragraph | `Ctrl + 0` or `Cmd + Option + 0` | `Ctrl + Alt + 0` |
| Increase / Decrease Heading | `Ctrl + W` / `Ctrl + E` | `Ctrl + =` / `Ctrl + -` |
| Blockquote | `Ctrl + Q` | `Ctrl + Shift + Q` |
| Code Block | `Ctrl + C` | `Ctrl + Shift + K` |
| Ordered List | `Ctrl + O` | `Ctrl + Shift + [` |
| Bullet List | `Ctrl + U` | `Ctrl + Shift + ]` |
| Task List | `Ctrl + X` | `Ctrl + Shift + X` |
| Horizontal Rule | `Cmd + Option + -` | `Ctrl + Shift + -` |
| Indent / Outdent List | `Tab` / `Shift + Tab` (`Cmd + ]` / `[`) | `Tab` / `Shift + Tab` (`Ctrl + ]` / `[`) |
| Soft Line Break | `Shift + Enter` | `Shift + Enter` |
| Exit Quote / Code / Delimiter | `Esc` | `Esc` |

## Table Card Grid

Active when editing a Table card.

| Shortcut | Action |
| --- | --- |
| `Arrow Keys` | Move focus across cells (`Cmd/Ctrl` jumps to edge, `Shift` extends range) |
| `Tab` / `Shift + Tab` | Move to next / previous cell (commits current cell edit) |
| `Home` / `End` | Jump to start / end of row (`Cmd/Ctrl` jumps to first / last cell) |
| `Enter` or `F2` | Edit focused cell; `Enter` commits edit and moves down |
| `Alt + Enter` | Insert newline inside a table cell |
| Inline Formatting keys | While editing a cell, the same keys as the Memo editor's Inline Formatting (no block shortcuts) |
| `Esc` | Keep the cell's text and clear the cell selection. With no cell selected, `Esc` goes to select mode, then deselects the card, like a Memo |
| `Delete` / `Backspace` | Clear selected cells |
| `Cmd + A` / `Ctrl + A` | Select all cells |
| `Cmd/Ctrl + C` / `X` / `V` | Copy, cut, and paste cells (TSV format) |
