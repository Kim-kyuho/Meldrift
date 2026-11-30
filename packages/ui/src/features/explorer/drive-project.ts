import { buildBoardDocumentSections, renderBoardMarkdownSections } from "@meldrift/board-data/board-markdown";
import { importMarkdownToBoard, maxMarkdownImportBytes } from "@meldrift/board-data/board-markdown-import";
import { createEmptyBoardSnapshot, parseBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import type { BoardDatabaseClient } from "@meldrift/board-data/browser-db/client";
import { isSupportedImageMimeType, maxStoredImageBytes, type SupportedImageMimeType } from "@meldrift/board-data/image-file";
import { DriveError, driveFolderMimeType, driveParent, driveProperty, type DriveClient, type DriveFile } from "./drive-api";
import type { DriveDraft } from "./drive-drafts";
import { maxExplorerCanvasBytes } from "./explorer-files";

export const markdownMimeType = "text/markdown";
export const isDriveMarkdown = (file: DriveFile) => /\.(md|markdown)$/i.test(file.name)
    && !file.mimeType.startsWith("application/vnd.google-apps.");
const sqliteMimeType = "application/vnd.sqlite3";
const extensions: Record<SupportedImageMimeType, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};
type Codec = Pick<BoardDatabaseClient, "encode" | "decode">;
export type DriveWorkspace = { root: DriveFile; canvases: DriveFile };
export type OpenDriveDocument = {
    file: DriveFile;
    draft: DriveDraft;
    previousCanvas?: DriveFile;
};

const digest = async (bytes: ArrayBuffer) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

function revision(file: DriveFile) {
    const value = file.headRevisionId ?? file.sha256Checksum ?? file.version;
    if (!value) { throw new Error("Google Drive did not return the file revision."); }
    return value;
}

const conflict = () => new Error("The Drive file changed. Download the local draft or reload the Drive version.");

function unique(files: DriveFile[]) {
    if (files.length > 1) { throw new Error("Multiple matching Meldrift files were found in Google Drive."); }
    return files[0];
}

const directoryQuery = `mimeType = '${driveFolderMimeType}'`;

async function findDirectory(client: DriveClient, parent: string, role: string) {
    return unique(await client.list(`${directoryQuery} and ${driveParent(parent)} and ${driveProperty("meldriftRole", role)}`));
}

async function directory(client: DriveClient, name: string, parent: string, role: string) {
    const existing = await findDirectory(client, parent, role);
    if (existing) { return existing; }
    const id = await client.newId();
    return recoverCreate(client, id, () => client.metadata(null, {
        id, name, parents: [parent], mimeType: driveFolderMimeType, appProperties: { meldriftRole: role },
    }));
}

export async function openDriveWorkspace(client: DriveClient): Promise<DriveWorkspace> {
    const root = await directory(client, "Meldrift", "root", "workspace");
    const internal = await directory(client, ".meldrift", root.id, "metadata");
    const canvases = await directory(client, "canvases", internal.id, "canvases");
    return { root, canvases };
}

export async function listDriveChildren(client: DriveClient, parent: string) {
    return (await client.list(driveParent(parent)))
        .filter((file) => (file.mimeType === driveFolderMimeType && !file.appProperties?.meldriftRole) || isDriveMarkdown(file))
        .sort((a, b) => Number(b.mimeType === driveFolderMimeType) - Number(a.mimeType === driveFolderMimeType)
            || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

async function canvasFor(client: DriveClient, workspace: DriveWorkspace, documentId: string) {
    return unique(await client.list(`${driveParent(workspace.canvases.id)} and ${driveProperty("documentId", documentId)}`));
}

export async function restoreDriveCanvas(client: DriveClient, codec: Codec, document: DriveFile, canvas: DriveFile) {
    const snapshot = await codec.decode(await client.download(canvas, maxExplorerCanvasBytes), undefined, "references");
    const missing = snapshot.images.filter((image) => !image.data && image.assetId && image.mimeType);
    if (!missing.length) { return snapshot; }
    const parent = document.parents?.[0];
    const folder = parent && await findDirectory(client, parent, "images");
    if (!folder) { throw new Error("The Drive image folder is missing."); }
    const files = await client.list(driveParent(folder.id));
    const byId = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const image of missing) {
        if (byId.has(image.assetId)) { continue; }
        const file = unique(files.filter((item) => item.appProperties?.assetId === image.assetId));
        if (!file || file.mimeType !== image.mimeType) { throw new Error("A Drive image is missing or has changed."); }
        byId.set(image.assetId, new Uint8Array(await client.download(file, maxStoredImageBytes)));
    }
    return parseBoardSnapshot({
        ...snapshot, images: snapshot.images.map((image) => image.data ? image : { ...image, data: byId.get(image.assetId) ?? null }),
    });
}

export async function openDriveDocument(client: DriveClient, workspace: DriveWorkspace, codec: Codec, document: DriveFile): Promise<OpenDriveDocument> {
    const [file, canvas] = await Promise.all([client.get(document.id), canvasFor(client, workspace, document.id)]);
    if (file.trashed || !isDriveMarkdown(file)) { throw new Error("This Markdown file is no longer available."); }
    const markdownRevision = revision(file);
    const canvasRevision = canvas ? revision(canvas) : null;
    if (canvas?.appProperties?.markdownRevision === markdownRevision) {
        const snapshot = await restoreDriveCanvas(client, codec, file, canvas);
        return { file, draft: { snapshot, markdownRevision, canvasRevision, incompleteImport: canvas.appProperties.incompleteImport === "true" } };
    }
    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(await client.download(file, maxMarkdownImportBytes));
    if (revision(await client.get(file.id)) !== markdownRevision) { throw conflict(); }
    const empty = createEmptyBoardSnapshot();
    const board = { ...empty.board, title: file.name };
    const imported = markdown.trim() ? importMarkdownToBoard(markdown, board) : null;
    return {
        file, previousCanvas: canvas,
        draft: {
            snapshot: imported?.snapshot ?? { ...empty, board },
            markdownRevision, canvasRevision,
            incompleteImport: Boolean(imported?.droppedSections),
        },
    };
}

async function recoverCreate(client: DriveClient, id: string, create: () => Promise<DriveFile>) {
    try {
        return await create();
    } catch (error) {
        if (error instanceof DriveError && error.status < 500 && error.status !== 409) { throw error; }
        const existing = await client.get(id).catch(() => null);
        if (!existing || existing.trashed) { throw error; }
        return existing;
    }
}

export function normalizeDriveName(value: string, markdown: boolean) {
    const name = value.trim();
    if (!name || name === "." || name === ".." || /[/\\\u0000-\u001f]/u.test(name)
        || (!markdown && [".meldrift", "image"].includes(name.toLowerCase()))) {
        throw new Error("Enter a valid file or folder name.");
    }
    return markdown && !/\.(md|markdown)$/i.test(name) ? `${name}.md` : name;
}

export async function createDriveEntry(client: DriveClient, parent: string, name: string, markdown: boolean) {
    const id = await client.newId();
    const details = { id, name: normalizeDriveName(name, markdown), parents: [parent], mimeType: markdown ? markdownMimeType : driveFolderMimeType };
    return recoverCreate(client, id, () => markdown
        ? client.upload(null, new Blob([], { type: markdownMimeType }), details)
        : client.metadata(null, details));
}

async function pushImages(client: DriveClient, parentId: string, snapshot: BoardSnapshot) {
    const paths = new Map<string, string>();
    const binary = snapshot.images.filter((image) => image.data);
    if (!binary.length) { return paths; }
    const folder = await directory(client, "image", parentId, "images");
    if (folder.name !== "image") {
        throw new Error("The Drive image folder was renamed. Restore its name to image before saving.");
    }
    const files = await client.list(driveParent(folder.id));
    for (const image of binary) {
        const { assetId, mimeType } = image;
        if (!/^[a-zA-Z0-9_-]{1,96}$/.test(assetId) || !mimeType || !isSupportedImageMimeType(mimeType)
            || !image.data?.byteLength || image.data.byteLength > maxStoredImageBytes) {
            throw new Error("An image cannot be saved to Drive.");
        }
        const name = `image-${assetId}.${extensions[mimeType]}`;
        const bytes = new Uint8Array(image.data).buffer;
        const checksum = await digest(bytes);
        let file = unique(files.filter((item) => item.appProperties?.assetId === assetId));
        if (!file) {
            const id = await client.newId();
            file = await recoverCreate(client, id, () => client.upload(null, new Blob([bytes], { type: mimeType }), {
                id, name, mimeType, parents: [folder.id], appProperties: { assetId },
            }));
            files.push(file);
        }
        const storedDigest = file.sha256Checksum ?? await digest(await client.download(file, maxStoredImageBytes));
        if (storedDigest !== checksum || file.name !== name) { throw new Error("An image changed on Drive."); }
        paths.set(`./images/image-${image.imageId}.png`, `./image/${name}`);
    }
    return paths;
}

export class PendingDriveCanvasError extends Error {
    constructor() {
        super("Markdown saved; canvas pending. Save again to retry.");
    }
}

export async function saveDriveDocument(
    client: DriveClient, workspace: DriveWorkspace, codec: Codec, document: DriveFile, draft: DriveDraft,
    checkpoint: (draft: DriveDraft) => Promise<unknown>, canvasOnly = false,
) {
    if (draft.incompleteImport && !canvasOnly) { throw new Error("Some Markdown could not be imported. The original was not overwritten."); }
    const [file, canvas, bytes] = await Promise.all([
        client.get(document.id), canvasFor(client, workspace, document.id),
        codec.encode({ ...draft.snapshot, images: draft.snapshot.images.map((image) => ({ ...image, data: null })) }, "references"),
    ]);
    const fileRevision = revision(file);
    const recoveredMarkdown = fileRevision !== draft.markdownRevision && draft.attempt?.markdownDigest
        && (file.sha256Checksum ?? await digest(await client.download(file, maxMarkdownImportBytes))) === draft.attempt.markdownDigest;
    if (file.trashed || !isDriveMarkdown(file) || (fileRevision !== draft.markdownRevision && !recoveredMarkdown)) { throw conflict(); }
    const canvasRevision = canvas ? revision(canvas) : null;
    if (canvasRevision !== draft.canvasRevision && (!canvas || !draft.attempt?.canvasDigest
        || (canvas.sha256Checksum ?? await digest(await client.download(canvas, maxExplorerCanvasBytes))) !== draft.attempt.canvasDigest)) {
        throw conflict();
    }
    if (bytes.byteLength > maxExplorerCanvasBytes) { throw new Error("The canvas file must be 50 MiB or smaller."); }
    const parent = file.parents?.[0];
    if (!parent || parent !== document.parents?.[0]) { throw conflict(); }
    if (!canvasOnly && file.capabilities?.canModifyContent !== true) { throw new Error("This Markdown file is read-only."); }
    const paths = await pushImages(client, parent, draft.snapshot);
    const latest = await client.get(file.id);
    if (latest.trashed || latest.parents?.[0] !== parent || revision(latest) !== fileRevision) {
        throw conflict();
    }
    let current = { ...draft, markdownRevision: fileRevision, canvasRevision };
    let markdownWritten = false;
    if (!canvasOnly) {
        const { sections } = buildBoardDocumentSections(draft.snapshot);
        const markdown = renderBoardMarkdownSections(sections, paths);
        const body = new TextEncoder().encode(markdown ? `${markdown}\n` : "").buffer;
        if (body.byteLength > maxMarkdownImportBytes) { throw new Error("The Markdown file must be 2 MiB or smaller."); }
        const markdownDigest = await digest(body);
        const storedDigest = latest.sha256Checksum ?? await digest(await client.download(latest, maxMarkdownImportBytes));
        if (markdownDigest !== storedDigest) {
            current = { ...current, attempt: { markdownDigest } };
            await checkpoint(current);
            const updated = await client.upload(file.id, new Blob([body], { type: markdownMimeType }));
            current = { ...current, markdownRevision: revision(updated) };
            markdownWritten = true;
        }
    }
    try {
        if (canvas && revision(await client.get(canvas.id)) !== canvasRevision) { throw conflict(); }
        const canvasDigest = await digest(bytes);
        if (canvas?.sha256Checksum === canvasDigest && canvas.appProperties?.markdownRevision === current.markdownRevision) {
            return { ...current, attempt: undefined };
        }
        current = { ...current, attempt: { markdownDigest: current.attempt?.markdownDigest ?? "", canvasDigest } };
        await checkpoint(current);
        const body = new Blob([bytes], { type: sqliteMimeType });
        const appProperties = { documentId: file.id, markdownRevision: current.markdownRevision, incompleteImport: String(Boolean(draft.incompleteImport)) };
        let updated;
        if (canvas) {
            updated = await client.upload(canvas.id, body, { appProperties });
        } else {
            const id = await client.newId();
            updated = await recoverCreate(client, id, () => client.upload(null, body, {
                id, name: `${file.id}.sqlite`, parents: [workspace.canvases.id], mimeType: sqliteMimeType, appProperties,
            }));
        }
        return { ...current, canvasRevision: revision(updated), attempt: undefined };
    } catch (error) {
        if (markdownWritten && !(error instanceof DriveError && error.status === 401)) { throw new PendingDriveCanvasError(); }
        throw error;
    }
}
