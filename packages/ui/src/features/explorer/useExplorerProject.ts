import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { createEmptyBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import { importMarkdownToBoard } from "@meldrift/board-data/board-markdown-import";
import type { BoardDatabaseClient } from "@meldrift/board-data/browser-db/client";
import type { BoardWorkspaceState } from "../board/BoardWorkspace";
import {
    explorerCanvasFileName, explorerCanvasPath, indexExplorerDirectory, indexExplorerFiles, isExplorerAbort,
    maxExplorerCanvasBytes, pickExplorerDirectory, readExplorerCanvas, readExplorerDisk, readExplorerMarkdown,
    requireExplorerWritePermission, writeExplorerDisk, type ExplorerDirectory, type ExplorerMarkdown,
} from "./explorer-files";

type Codec = Pick<BoardDatabaseClient, "encode" | "decode">;
type Folder = ReturnType<typeof indexExplorerFiles> & { directory?: ExplorerDirectory };
type Canvas = {
    document?: ExplorerMarkdown;
    name: string;
    initial: BoardSnapshot;
    checkpoint: BoardSnapshot;
    diskVersion: string | null;
    savedTo: "folder" | "copy" | "download" | null;
};
type PendingChange = { apply: () => Promise<void>; allowSave: boolean; otherDrafts: boolean };

export function sameSnapshot(left: BoardSnapshot, right: BoardSnapshot) {
    return left.board === right.board && left.memos === right.memos && left.images === right.images
        && left.tables === right.tables && left.mermaids === right.mermaids && left.strokes === right.strokes;
}

function createCanvas(name: string, snapshot: BoardSnapshot, savedTo: Canvas["savedTo"] = null): Canvas {
    return { name, initial: snapshot, checkpoint: snapshot, diskVersion: null, savedTo };
}

function download(name: string, bytes: ArrayBuffer) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.sqlite3" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useExplorerProject(codec: Codec) {
    const [folder, setFolder] = useState<Folder | null>(null);
    const [active, setActive] = useState<Canvas | null>(null);
    const [canvasKey, setCanvasKey] = useState(0);
    const [treeKey, setTreeKey] = useState(0);
    const [workspace, setWorkspace] = useState<BoardWorkspaceState | null>(null);
    const [session, setSession] = useState<Map<string, Canvas>>(() => new Map());
    const [busy, setBusy] = useState(false);
    const [pending, setPending] = useState<PendingChange | null>(null);
    const [failedSwitch, setFailedSwitch] = useState<PendingChange | null>(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const running = useRef(false);
    const current = workspace?.snapshot ?? active?.initial;
    const activePath = active?.document?.path;
    const dirty = Boolean(current && active && !sameSnapshot(current, active.checkpoint));
    const blocked = workspace?.blocked ?? false;
    const canWrite = Boolean(folder?.directory && active?.document);
    const hasOtherDrafts = [...session.values()].some((draft) => !sameSnapshot(draft.initial, draft.checkpoint));

    useEffect(() => {
        if (!dirty && !hasOtherDrafts && !blocked && !busy) {
            return;
        }
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty, hasOtherDrafts, blocked, busy]);

    async function run(task: () => Promise<void>) {
        if (running.current) {
            return;
        }
        running.current = true;
        setBusy(true);
        setNotice("");
        setError("");
        setFailedSwitch(null);
        try {
            await task();
        } catch (cause) {
            if (!isExplorerAbort(cause)) {
                setError(cause instanceof Error ? cause.message : "The operation could not be completed.");
            }
        } finally {
            running.current = false;
            setBusy(false);
        }
    }

    function activate(next: Canvas | null) {
        setWorkspace(null);
        setActive(next);
        setCanvasKey((key) => key + 1);
    }

    function ensureCommitted() {
        if (blocked) {
            throw new Error("Finish editing before opening or saving a document.");
        }
    }

    async function loadDocument(entry: ExplorerMarkdown, diskOnly = false) {
        if (!folder) {
            throw new Error("Open a folder or Markdown files first.");
        }
        const disk = folder.directory ? await readExplorerDisk(folder.directory, entry.path) : null;
        if (disk) {
            return { ...createCanvas(entry.name, await codec.decode(disk.bytes), "folder"), document: entry, diskVersion: disk.version };
        }
        if (diskOnly) {
            throw new Error("No saved canvas was found for this document.");
        }
        const sidecar = folder.sidecars.get(explorerCanvasPath(entry.path).join("/"));
        if (sidecar) {
            return { ...createCanvas(entry.name, await codec.decode(await readExplorerCanvas(sidecar)), "copy"), document: entry };
        }
        const text = await readExplorerMarkdown(entry);
        const empty = createEmptyBoardSnapshot();
        const board = { ...empty.board, title: entry.name.trim() };
        if (!text.trim()) {
            return { ...createCanvas(entry.name, { ...empty, board }), document: entry };
        }
        const imported = importMarkdownToBoard(text, board);
        if (imported.droppedSections) {
            setNotice(`${imported.droppedSections} sections could not be imported.`);
        }
        return { ...createCanvas(entry.name, imported.snapshot), document: entry };
    }

    async function saveToFolder() {
        if (!current || !folder?.directory || !active?.document) {
            throw new Error("This canvas has no writable folder.");
        }
        await requireExplorerWritePermission(folder.directory);
        const bytes = await codec.encode(current);
        const diskVersion = await writeExplorerDisk(folder.directory, active.document.path, active.diskVersion, bytes);
        setActive({ ...active, checkpoint: current, diskVersion, savedTo: "folder" });
    }

    async function downloadCanvas() {
        if (!current || !active) {
            return;
        }
        const bytes = await codec.encode(current);
        if (bytes.byteLength > maxExplorerCanvasBytes) {
            throw new Error("The canvas file must be 50 MiB or smaller.");
        }
        download(active.document ? `${active.document.name}.sqlite` : explorerCanvasFileName, bytes);
        if (!canWrite) {
            setActive({ ...active, checkpoint: current, savedTo: "download" });
        } else {
            setNotice("Canvas copy downloaded");
        }
    }

    function openDocument(entry: ExplorerMarkdown) {
        if (pending || entry.path === activePath) {
            return;
        }
        void run(async () => {
            ensureCommitted();
            const open = async () => {
                const next = session.get(entry.path) ?? await loadDocument(entry);
                setSession((previous) => {
                    const updated = new Map(previous);
                    if (!canWrite && active?.document && current && (dirty || active.savedTo !== null)) {
                        updated.set(active.document.path, { ...active, initial: current });
                    }
                    updated.delete(entry.path);
                    return updated;
                });
                activate(next);
            };
            if (canWrite && dirty) {
                try {
                    await saveToFolder();
                } catch (cause) {
                    setFailedSwitch({ apply: open, allowSave: true, otherDrafts: false });
                    throw cause;
                }
            }
            if (active && !active.document && dirty) {
                setPending({ apply: open, allowSave: true, otherDrafts: false });
                return;
            }
            await open();
        });
    }

    async function requestChange(apply: () => Promise<void>, options: { allowSave?: boolean; replaceFolder?: boolean } = {}) {
        ensureCommitted();
        const otherDrafts = Boolean(options.replaceFolder && hasOtherDrafts);
        if (dirty || otherDrafts) {
            setPending({ apply, allowSave: options.allowSave !== false && !otherDrafts, otherDrafts });
        } else {
            await apply();
        }
    }

    function setRoot(next: Folder) {
        setSession(new Map());
        setFolder(next);
        setTreeKey((key) => key + 1);
        activate(null);
    }

    function openFolder() {
        void run(async () => {
            const directory = await pickExplorerDirectory();
            await requestChange(async () => {
                setRoot({ tree: await indexExplorerDirectory(directory), sidecars: new Map(), directory });
            }, { replaceFolder: true });
        });
    }

    function selectFiles(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (files.length) {
            void run(() => requestChange(async () => { setRoot(indexExplorerFiles(files)); }, { replaceFolder: true }));
        }
    }

    function selectCopy(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) {
            return;
        }
        const target = !folder?.directory ? active?.document : undefined;
        void run(() => requestChange(async () => {
            const restored = createCanvas(target?.name ?? file.name, await codec.decode(await readExplorerCanvas(file)), "copy");
            activate({ ...restored, document: target });
        }, { allowSave: !target }));
    }

    function reloadCanvas() {
        if (canWrite && active?.document) {
            const entry = active.document;
            void run(() => requestChange(async () => { activate(await loadDocument(entry, true)); }, { allowSave: false }));
        }
    }

    function refreshFiles() {
        if (folder?.directory) {
            const { directory } = folder;
            void run(async () => {
                setFolder({ ...folder, tree: await indexExplorerDirectory(directory) });
                setTreeKey((key) => key + 1);
            });
        }
    }

    function confirmChange(save: boolean) {
        if (pending && !blocked) {
            void run(async () => {
                if (save) {
                    if (canWrite) {
                        await saveToFolder();
                    } else {
                        await downloadCanvas();
                    }
                }
                await pending.apply();
                setPending(null);
            });
        }
    }

    return {
        folder, active, activePath, treeKey, canvasKey, snapshot: current, dirty, blocked, busy, pending, error, notice,
        canWrite, hasOtherDrafts, setWorkspace, openDocument, openFolder, selectFiles, selectCopy, reloadCanvas,
        refreshFiles, confirmChange,
        canDiscardFailedSwitch: Boolean(failedSwitch),
        requestDiscardFailedSwitch: () => setPending(failedSwitch),
        cancelChange: () => { if (!running.current) { setPending(null); } },
        save: () => void run(async () => { ensureCommitted(); await saveToFolder(); }),
        download: () => void run(async () => { ensureCommitted(); await downloadCanvas(); }),
    };
}
