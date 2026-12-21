# Welcome to Meldrift!

Meldrift is a **spatial Markdown workspace** where you arrange drifting ideas on a freeform canvas, connect visual cards, and compile everything into a single clean Markdown document.

## How Meldrift Works

Start with a **Memo** for each section of your document. Add an Image, Table, or Mermaid card wherever a section needs more context.

```mermaid
%%{init: {"look": "handDrawn"}}%%
flowchart LR
    A["Write Memo Cards"] --> B["Add Image, Table & Mermaid"]
```

For example, drag a comparison table within **75px** of a Memo corner. Meldrift attaches the table to that Memo so it appears in the same section when you compile the document.

```mermaid
%%{init: {"look": "handDrawn"}}%%
flowchart LR
    C["Link Cards to Memos"] --> D["Reorder & Compile Markdown"]
```

## Card Types Overview

| Card | Purpose | How to Create | Compiled Markdown Output |
| --- | --- | --- | --- |
| **Memo** | Rich Markdown notes & document sections | Memo button or `m` | Ordered headings & body sections |
| **Image** | Visual screenshots & diagrams | Camera button, `i`, or drag & drop | Embedded asset (`./screenshot/...` in ZIP) |
| **Table** | Structured grids & comparisons. Cells format inline Markdown such as **bold**, `code` and links as you type, like a Memo | Table button or `t` | GitHub-Flavored Markdown table |
| **Mermaid** | Flowcharts, sequences & architecture | Mermaid button or `d` | Fenced `mermaid` code block |

> **Card Controls:** Click or tap any card once to select it — drag anywhere on the card to move it or pull its edges to resize. Double-click or double-tap a **Memo**, **Table**, or **Mermaid** card to edit its contents.

## 75px Spatial Linking & Compilation

Any **Image**, **Table**, or **Mermaid** card placed within **75px** of one of a Memo's four corners automatically attaches to that Memo:

| Spatial State | Visual Line | Included in Compile? |
| --- | --- | --- |
| Within `75px` (non-overlapping) | Black dashed elbow connector | Yes |
| Within `75px` (overlapping Memo) | Hidden to reduce clutter | Yes |
| Beyond `75px` from all corners | None | Not attached to a Memo |

The dashed connector starts at the Memo corner, bends at right angles, and ends at the nearest edge midpoint of the attached card — the top, bottom, left, or right point where a cross through the card's center meets its border. Only edges facing the Memo corner are used, so the line never passes through the card or the Memo.

![Meldrift board and Markdown Editor](/plus/help/readme.png)

Open the top-right **`...`** menu to use **Reorder Memos** (change section order `#1`, `#2`, ...) and **Markdown Editor** (edit the document and download it as a `.zip` with the `.md` file and its `screenshot` folder).

> **Interactive Tutorial:** Closing this Help window opens **`Tutorial`** and **`Close (Esc)`** at the top of the canvas. Try **Tutorial** anytime to walk through every feature in an isolated sandbox without affecting your board. Reopen Help with the **`?`** button below the **`...`** menu or with `Ctrl`/`⌘` + `Shift` + `P`.

## Meldrift+ Storage

With Meldrift+, your boards are saved to your account and synced to the server. Edits are kept in this browser first and sent to the server a few seconds later, so you can open the same board on other devices. Use **Export** in the **`...`** menu to save a `.sqlite` backup at any time.

## Connections: GitHub & Google Drive

Use **Connect Google Drive** or **Connect GitHub** at the top of the board list to work with Markdown files stored outside your browser. Each connection opens an explorer on the left where you pick a Markdown file to open as a board.

| Connection | What you can do | How changes are saved |
| --- | --- | --- |
| **Google Drive** | Create, open, rename, and edit Markdown documents in your Drive, and move documents to Drive Trash | Choose **Save to Google Drive** in the **`...`** menu or press `Ctrl`/`⌘` + `S` |
| **GitHub** | Open Markdown as a board, create or upload Markdown and text files, preview or upload images, and switch or create branches | Review file changes and **Commit**. Until then, changes stay in this browser |

- **Google Drive** asks only for the `drive.file` permission, so Meldrift can reach only the files it creates or that you open with it. Images are saved in a `screenshot` folder next to the document.
- **GitHub** works on repositories where the Meldrift GitHub App is installed. Sections you did not edit keep their original text. Board layouts are committed to `meldrift/canvases/` and new board images to `screenshot/`. Files added with **Upload files** go into the selected folder instead. When you commit, board images eligible for removal from `screenshot/` appear in the change list.

## Meldrift-code <span class="help-beta-label">beta</span>

**Optional GitHub-only add-on.** Meldrift-code is available only inside the GitHub connection and does not affect Meldrift+ boards or Google Drive documents.

Connect GitHub, choose a repository and branch, then open a supported source file. The **Canvas** shows relationships such as function calls, references, and imports, while the **Source** view lets you inspect and edit the code alongside it before committing. Code canvas layouts stay in this browser and are not committed to your repository.

Meldrift-code is in beta and still under development.

[![Meldrift-code showing a GitHub file tree, a relationship canvas, and the corresponding source code](/plus/help/meldrift-code.png)](/plus/help/meldrift-code.png)

| Language | File extensions | Analysis |
| --- | --- | --- |
| TypeScript / JavaScript | `.ts` `.tsx` `.mts` `.cts` `.js` `.jsx` `.mjs` `.cjs` | TypeScript compiler |
| Java | `.java` | Tree-sitter |
| C# | `.cs` | Tree-sitter |
| Python | `.py` | Tree-sitter |

## Syntax References

- [Markdown syntax](https://commonmark.org/help/)
- [Mermaid diagram syntax](https://mermaid.js.org/intro/syntax-reference.html)
