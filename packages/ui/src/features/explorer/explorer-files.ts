import { maxMarkdownImportBytes } from "@meldrift/board-data/board-markdown-import";

const settingsDirectory = ".meldrift";
const canvasesDirectory = "canvases";
export const explorerCanvasFileName = "canvas.sqlite";
export const maxExplorerCanvasBytes = 50 * 1024 * 1024;

type FolderPermission = { mode: "read" | "readwrite" };

export type ExplorerDirectory = FileSystemDirectoryHandle & {
    values(): AsyncIterable<FileSystemHandle>;
    queryPermission?(options: FolderPermission): Promise<PermissionState>;
    requestPermission?(options: FolderPermission): Promise<PermissionState>;
};

type FolderPickerWindow = Window & {
    showDirectoryPicker?(options?: { mode: "read" }): Promise<ExplorerDirectory>;
};

export type ExplorerEntry =
    | { name: string; path: string; kind: "directory"; children: string[] }
    | { name: string; path: string; kind: "markdown"; read: () => Promise<File> };

export type ExplorerTree = { name: string; entries: Map<string, ExplorerEntry> };
export type ExplorerMarkdown = Extract<ExplorerEntry, { kind: "markdown" }>;

const validPart = (part: string) => Boolean(part) && part !== "." && part !== ".." && !/[\\\u0000]/.test(part);

export function explorerCanvasPath(documentPath: string) {
    const parts = documentPath.split("/");
    if (!parts.every(validPart) || !markdown(parts.at(-1)!)) {
        throw new Error("The document path is invalid.");
    }
    const fileName = parts.pop()!;
    return [settingsDirectory, canvasesDirectory, ...parts, `${fileName}.sqlite`];
}

export function canPickExplorerDirectory() {
    return typeof (window as FolderPickerWindow).showDirectoryPicker === "function";
}

export function pickExplorerDirectory() {
    const host: FolderPickerWindow = window;
    if (!host.showDirectoryPicker) {
        throw new Error("Direct folder access is not available in this browser.");
    }
    return host.showDirectoryPicker({ mode: "read" });
}

export const isExplorerAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

const missing = (error: unknown) => error instanceof DOMException && error.name === "NotFoundError";
const markdown = (name: string) => /\.(md|markdown)$/i.test(name);
const skippedFolders = new Set([settingsDirectory, ".git", "node_modules"]);

function makeTree(name: string) {
    const entries = new Map<string, ExplorerEntry>([["", { name, path: "", kind: "directory", children: [] }]]);
    function add(parent: string, entry: ExplorerEntry) {
        const folder = entries.get(parent);
        if (folder?.kind !== "directory" || entries.has(entry.path)) {
            return;
        }
        folder.children.push(entry.path);
        entries.set(entry.path, entry);
    }
    function finish(): ExplorerTree {
        for (const node of entries.values()) {
            if (node.kind === "directory") {
                node.children.sort((a, b) => {
                    const left = entries.get(a)!;
                    const right = entries.get(b)!;
                    return (left.kind === right.kind ? 0 : left.kind === "directory" ? -1 : 1)
                        || left.name.localeCompare(right.name, undefined, { numeric: true });
                });
            }
        }
        return { name, entries };
    }
    return { add, finish };
}

export async function indexExplorerDirectory(directory: ExplorerDirectory): Promise<ExplorerTree> {
    const tree = makeTree(directory.name);
    const pending = [{ directory, path: "" }];
    while (pending.length > 0) {
        const current = pending.pop()!;
        for await (const handle of current.directory.values()) {
            const path = current.path ? `${current.path}/${handle.name}` : handle.name;
            if (handle.kind === "directory" && !skippedFolders.has(handle.name)) {
                tree.add(current.path, { name: handle.name, path, kind: "directory", children: [] });
                pending.push({ directory: handle as ExplorerDirectory, path });
            } else if (handle.kind === "file" && markdown(handle.name)) {
                tree.add(current.path, { name: handle.name, path, kind: "markdown", read: () => (handle as FileSystemFileHandle).getFile() });
            }
        }
    }
    return tree.finish();
}

export function indexExplorerFiles(files: File[]) {
    const firstPath = files[0]?.webkitRelativePath ?? "";
    const root = firstPath.includes("/") ? firstPath.split("/")[0] : null;
    const tree = makeTree(root ?? "Local files");
    const sidecars = new Map<string, File>();
    for (const file of files) {
        const segments = file.webkitRelativePath ? file.webkitRelativePath.split("/") : null;
        if (segments && (segments[0] !== root || !segments.every(validPart))) {
            continue;
        }
        const relative = segments ? segments.slice(1) : [file.name];
        if (root && relative[0] === settingsDirectory && relative[1] === canvasesDirectory) {
            sidecars.set(relative.join("/"), file);
            continue;
        }
        if (!markdown(file.name)) {
            continue;
        }
        if (!relative.every(validPart) || relative.slice(0, -1).some((part) => skippedFolders.has(part))) {
            continue;
        }
        let parent = "";
        for (const segment of relative.slice(0, -1)) {
            const path = parent ? `${parent}/${segment}` : segment;
            tree.add(parent, { name: segment, path, kind: "directory", children: [] });
            parent = path;
        }
        tree.add(parent, { name: file.name, path: relative.join("/"), kind: "markdown", read: async () => file });
    }
    return { tree: tree.finish(), sidecars };
}

export async function readExplorerMarkdown(entry: ExplorerMarkdown) {
    const file = await entry.read();
    if (file.size > maxMarkdownImportBytes) {
        throw new Error("The Markdown file must be 2 MiB or smaller.");
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}

export async function readExplorerCanvas(file: File) {
    if (file.size > maxExplorerCanvasBytes) {
        throw new Error("The canvas file must be 50 MiB or smaller.");
    }
    return file.arrayBuffer();
}

async function canvasHandle(directory: ExplorerDirectory, path: string[], create: boolean) {
    let parent: FileSystemDirectoryHandle = directory;
    for (const name of path.slice(0, -1)) {
        parent = await parent.getDirectoryHandle(name, { create });
    }
    return parent.getFileHandle(path.at(-1)!, { create });
}

async function openCanvasFile(directory: ExplorerDirectory, path: string[]) {
    try {
        return await canvasHandle(directory, path, false);
    } catch (error) {
        if (!missing(error)) {
            throw error;
        }
        return null;
    }
}

async function fingerprint(bytes: ArrayBuffer) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readExplorerDisk(directory: ExplorerDirectory, documentPath: string) {
    const handle = await openCanvasFile(directory, explorerCanvasPath(documentPath));
    if (!handle) {
        return null;
    }
    const bytes = await readExplorerCanvas(await handle.getFile());
    return { bytes, version: await fingerprint(bytes) };
}

export async function requireExplorerWritePermission(directory: ExplorerDirectory) {
    if (directory.requestPermission && await directory.requestPermission({ mode: "readwrite" }) !== "granted") {
        throw new Error("Write access was not granted. You can download a canvas copy.");
    }
}

export async function writeExplorerDisk(directory: ExplorerDirectory, documentPath: string, expectedVersion: string | null, bytes: ArrayBuffer) {
    if (bytes.byteLength > maxExplorerCanvasBytes) {
        throw new Error("The canvas file must be 50 MiB or smaller.");
    }
    const conflict = () => new Error("The canvas changed on disk. Download a copy or reload the disk version.");
    const version = await fingerprint(bytes);
    const path = explorerCanvasPath(documentPath);
    const existing = await openCanvasFile(directory, path);
    if ((existing === null) !== (expectedVersion === null)) {
        throw conflict();
    }
    const handle = existing ?? await canvasHandle(directory, path, true);
    const options = { mode: "exclusive", keepExistingData: false } as const;
    const stream = await handle.createWritable(options);
    try {
        const file = await handle.getFile();
        const diskVersion = !existing && file.size === 0 ? null : await fingerprint(await readExplorerCanvas(file));
        if (diskVersion !== expectedVersion) {
            throw conflict();
        }
        await stream.write(bytes);
        await stream.close();
    } catch (error) {
        await stream.abort().catch(() => undefined);
        throw error;
    }
    return version;
}
