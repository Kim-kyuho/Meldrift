# Meldrift Beta 4.0

Meldrift is a personal project for organizing ideas on a visual board and compiling them into Markdown documents.

## Concept

Ideas do not always begin in a clear order. Meldrift allows memos, images, tables, diagrams, and drawings to be placed freely before their contents are organized into a Markdown document.

![Meldrift screenshot1](screenshot/ReadMe.png)

## Features

- **Google Drive Integration**: Open Markdown files from your own Google Drive as canvases and save them back, from the Free board menu or the Plus board list. Meldrift requests only the `drive.file` permission, saves board images in a `screenshot` folder beside the document, saves only when you choose to, preserves unsaved changes as local drafts, detects changes made elsewhere in Drive, and can reconnect automatically.
- **GitHub Explorer**: Open Markdown as a board, create and edit text files, and upload files or preview images in a connected repository. Review changes before committing them to the selected branch or a new one.
- **Live Collaboration Board**: Collaborate in real time with live presence, cursors, card locks, and drag previews over peer-to-peer WebRTC — available in both Free (invite link, host approval, up to 8 participants) and Plus (shared collaborative boards with automatic host election).
- **Markdown Import**: Import `.md` / `.markdown` files directly from the unified Import menu, automatically splitting `#`–`######` headings into memo cards and extracting tables and Mermaid diagrams into corner-linked Table and Mermaid cards. Sections are placed freely, each one near the previous section, and Table cards are sized so every column and row is visible.
- Create and manage multiple boards in Plus, or use a single local board in Free.
- Write rich text memo cards.
- Write memos with the Meldrift Markdown Engine, which replaces TipTap and turns Markdown syntax into formatting as you type.
- Edit tables with the Meldrift Table Engine, which replaces TanStack Table.
- Add image, Mermaid, and table cards.
- Drag and drop images onto the board while preserving transparent backgrounds.
- Choose Mermaid diagram types and edit them with contextual code completion, existing-node suggestions, and a hand-drawn rendering option.
- Edit table cells, manage rows and columns, and resize cards while keeping each row's minimum height.
- Move, resize, and change the layer order of cards.
- Select multiple cards to move or delete them together.
- Draw with a mouse, touch input, or Apple Pencil.
- Search memos and navigate through them in order.
- Reorder memos by dragging, which sets both the navigation sequence and the Markdown output order.
- Zoom and pan across the board.
- Pinch to zoom on touch devices and trackpads, and pan with a two-finger trackpad swipe or the mouse wheel.
- Undo and redo card and drawing changes, including Import and Reset, from the bottom-center toolbar.
- Use keyboard shortcuts to switch modes and create cards.
- Compile board contents into Markdown and download the result.
- Export SQLite save files containing the complete board and image data, and import either SQLite save files or Markdown documents from the unified Import menu.
- Use an AI assistant to create, edit, delete, and arrange cards after reviewing its proposed changes.

## Optional Add-on (GitHub)

- \[New\] **Meldrift-code (beta)**: An optional, experimental add-on available only inside the GitHub connection. Open a supported source file (TypeScript, JavaScript, Java, C#, or Python) from a connected repository to inspect its calls, references, and imports on a canvas alongside the code, and make edits and commits when needed. Local boards, Google Drive documents, and the core Markdown workflow are unaffected, and code canvas layouts stay in your browser rather than the repository.

![스크린샷 2026-12-20 23.37.05.png](screenshot/image-e7611ef0-7b63-4548-a6d4-fb9548f3ff17.jpg)

## Structure

Meldrift is an npm workspace monorepo.

- `apps/free`: browser-storage edition served from `/`
- `apps/plus`: local-first edition with authentication and server synchronization, served from `/plus`
- `packages/core`: framework-free rules and schemas shared by both editions
- `packages/ui`: React components and hooks shared by both editions
- `packages/board-data`: board data, browser SQLite and IndexedDB storage, image processing, change tracking, remote patching, and Markdown compilation & import
- `packages/ai`: the assistant body shared by both editions
- `packages/drive-auth`: server-side Google Drive OAuth, token refresh, and encrypted session cookies shared by both editions
- `packages/github-auth`: server-side GitHub App user authorization and token refresh shared by both editions
- `packages/session-cookie`: server-side cookie and OAuth state helpers shared by both integrations

Both editions use the same board editor and local storage flow. Free keeps its board in browser storage without requiring an account. Plus adds board management, role-based permissions, and Neon-based authentication, then synchronizes changed fields, board previews, and new image assets after local saves. Both editions also support peer-to-peer WebRTC live collaboration and can open and save Markdown documents in Google Drive.

Undo/Redo history is kept in memory for the latest 50 operations and resets when the page is reloaded. Plus file export requires login, while Import and Reset also require editing permission.

The design documents and source map are maintained in the separate [Meldrift-docs repository](https://github.com/Kim-kyuho/Meldrift-docs) (repository access required).

## Development

Meldrift is currently under development.
