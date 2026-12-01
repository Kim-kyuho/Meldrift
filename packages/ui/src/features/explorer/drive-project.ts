import { buildBoardDocumentSections, renderBoardMarkdownSections } from "@meldrift/board-data/board-markdown";
import { importMarkdownToBoard, maxMarkdownImportBytes } from "@meldrift/board-data/board-markdown-import";
import { createEmptyBoardSnapshot, parseBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import type { BoardDatabaseClient } from "@meldrift/board-data/browser-db/client";
import { isSupportedImageMimeType, maxStoredImageBytes, type SupportedImageMimeType } from "@meldrift/board-data/image-file";
import { DriveError, driveFolderMimeType, driveParent, driveProperty, type DriveClient, type DriveFile } from "./drive-api";
import type { DriveDraft } from "./drive-drafts";

export const markdownMimeType = "text/markdown";
export const isDriveMarkdown = (file: DriveFile) => /\.(md|markdown)$/i.test(file.name)
    && !file.mimeType.startsWith("application/vnd.google-apps.");
const sqliteMimeType = "application/vnd.sqlite3";
const maxExplorerCanvasBytes = 50 * 1024 * 1024;
const extensions: Record<SupportedImageMimeType, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
};
const linkedImagePattern = /\]\(\.\/image\/(image-([a-zA-Z0-9_-]{1,96})\.(?:jpg|png|webp))\)/g;
const directoryQuery = `mimeType = '${driveFolderMimeType}'`;

type Codec = Pick<BoardDatabaseClient, "encode" | "decode">;
export type DriveWorkspace = { root: DriveFile; canvases: DriveFile };
export type OpenDriveDocument = {
    file: DriveFile;
    draft: DriveDraft;
    previousCanvas?: DriveFile;
};

async function digest(bytes: ArrayBuffer) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function storedDigest(client: DriveClient, file: DriveFile, maxBytes: number) {
    return file.sha256Checksum ?? await digest(await client.download(file, maxBytes));
}

function revision(file: DriveFile) {
    const value = file.headRevisionId ?? file.sha256Checksum ?? file.version;
    if (!value) {
        throw new Error("Google Drive did not return the file revision.");
    }
    return value;
}

const conflict = () => new Error("The Drive file changed. Download the local draft or reload the Drive version.");

function unique(files: DriveFile[]) {
    if (files.length > 1) {
        throw new Error("Multiple matching Meldrift files were found in Google Drive.");
    }
    return files[0];
}

async function recoverCreate(client: DriveClient, id: string, create: () => Promise<DriveFile>) {
    try {
        return await create();
    } catch (error) {
        if (error instanceof DriveError && error.status < 500 && error.status !== 409) {
            throw error;
        }
        const existing = await client.get(id).catch(() => null);
        if (!existing || existing.trashed) {
            throw error;
        }
        return existing;
    }
}

async function findDirectory(client: DriveClient, parent: string, role: string) {
    const query = `${directoryQuery} and ${driveParent(parent)} and ${driveProperty("meldriftRole", role)}`;
    return unique(await client.list(query));
}

async function directory(client: DriveClient, name: string, parent: string, role: string) {
    const existing = await findDirectory(client, parent, role);
    if (existing) {
        return existing;
    }

    const id = await client.newId();
    return recoverCreate(client, id, () => client.metadata(null, {
        id,
        name,
        parents: [parent],
        mimeType: driveFolderMimeType,
        appProperties: { meldriftRole: role },
    }));
}

export async function openDriveWorkspace(client: DriveClient): Promise<DriveWorkspace> {
    const root = await directory(client, "Meldrift", "root", "workspace");
    const internal = await directory(client, ".meldrift", root.id, "metadata");
    const canvases = await directory(client, "canvases", internal.id, "canvases");
    return { root, canvases };
}

export type DriveSortBy = "name" | "kind";
export type DriveSortOrder = "asc" | "desc";
export type DriveSort = { by: DriveSortBy; order: DriveSortOrder };

export const defaultDriveSort: DriveSort = { by: "name", order: "asc" };

const kindRank = (file: DriveFile) => (file.mimeType === driveFolderMimeType ? 0 : 1);

export function sortDriveFiles(files: readonly DriveFile[], sort: DriveSort = defaultDriveSort) {
    const factor = sort.order === "desc" ? -1 : 1;
    return [...files].sort((a, b) => {
        const nameDiff = a.name.localeCompare(b.name, undefined, { numeric: true });
        const kindDiff = kindRank(a) - kindRank(b);
        const primary = sort.by === "kind" ? (kindDiff || nameDiff) : (nameDiff || kindDiff);
        if (primary !== 0) {
            return primary * factor;
        }
        return a.id.localeCompare(b.id) * factor;
    });
}

export async function listDriveChildren(client: DriveClient, parent: string) {
    const files = await client.list(driveParent(parent));
    const visible = files.filter((file) => {
        const userFolder = file.mimeType === driveFolderMimeType && !file.appProperties?.meldriftRole;
        return userFolder || isDriveMarkdown(file);
    });
    return sortDriveFiles(visible);
}

async function canvasFor(client: DriveClient, workspace: DriveWorkspace, documentId: string) {
    const query = `${driveParent(workspace.canvases.id)} and ${driveProperty("documentId", documentId)}`;
    return unique(await client.list(query));
}

export async function restoreDriveCanvas(client: DriveClient, codec: Codec, document: DriveFile, canvas: DriveFile) {
    const snapshot = await codec.decode(await client.download(canvas, maxExplorerCanvasBytes), undefined, "references");
    const missing = snapshot.images.filter((image) => !image.data && image.assetId && image.mimeType);
    if (!missing.length) {
        return snapshot;
    }

    const parent = document.parents?.[0];
    const folder = parent && await findDirectory(client, parent, "images");
    if (!folder) {
        throw new Error("The Drive image folder is missing.");
    }

    const files = await client.list(driveParent(folder.id));
    const byId = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const image of missing) {
        if (byId.has(image.assetId)) {
            continue;
        }
        const file = unique(files.filter((item) => item.appProperties?.assetId === image.assetId));
        if (!file || file.mimeType !== image.mimeType) {
            throw new Error("A Drive image is missing or has changed.");
        }
        byId.set(image.assetId, new Uint8Array(await client.download(file, maxStoredImageBytes)));
    }

    const images = snapshot.images.map((image) => {
        return image.data ? image : { ...image, data: byId.get(image.assetId) ?? null };
    });
    return parseBoardSnapshot({ ...snapshot, images });
}

export async function openDriveDocument(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    document: DriveFile,
): Promise<OpenDriveDocument> {
    const [file, canvas] = await Promise.all([
        client.get(document.id),
        canvasFor(client, workspace, document.id),
    ]);
    if (file.trashed || !isDriveMarkdown(file)) {
        throw new Error("This Markdown file is no longer available.");
    }

    const markdownRevision = revision(file);
    const canvasRevision = canvas ? revision(canvas) : null;
    if (canvas?.appProperties?.markdownRevision === markdownRevision) {
        const snapshot = await restoreDriveCanvas(client, codec, file, canvas);
        return {
            file,
            draft: {
                snapshot,
                markdownRevision,
                canvasRevision,
                incompleteImport: canvas.appProperties.incompleteImport === "true",
            },
        };
    }

    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(await client.download(file, maxMarkdownImportBytes));
    if (revision(await client.get(file.id)) !== markdownRevision) {
        throw conflict();
    }

    const empty = createEmptyBoardSnapshot();
    const board = { ...empty.board, title: file.name };
    const imported = markdown.trim() ? importMarkdownToBoard(markdown, board) : null;
    return {
        file,
        previousCanvas: canvas,
        draft: {
            snapshot: imported?.snapshot ?? { ...empty, board },
            markdownRevision,
            canvasRevision,
            incompleteImport: Boolean(imported?.droppedSections),
        },
    };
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
    const details = {
        id,
        name: normalizeDriveName(name, markdown),
        parents: [parent],
        mimeType: markdown ? markdownMimeType : driveFolderMimeType,
    };
    return recoverCreate(client, id, () => {
        if (markdown) {
            return client.upload(null, new Blob([], { type: markdownMimeType }), details);
        }
        return client.metadata(null, details);
    });
}

export async function uploadDriveMarkdown(client: DriveClient, parent: string, file: File) {
    const trimmedName = file.name.trim();
    if (!/\.(md|markdown)$/i.test(trimmedName)) {
        throw new Error("Only Markdown (.md, .markdown) files can be uploaded.");
    }
    if (file.size > maxMarkdownImportBytes) {
        throw new Error("The Markdown file must be 2 MiB or smaller.");
    }

    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > maxMarkdownImportBytes) {
        throw new Error("The Markdown file must be 2 MiB or smaller.");
    }
    try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        throw new Error("The Markdown file must be valid UTF-8 text.");
    }

    const id = await client.newId();
    const details = {
        id,
        name: normalizeDriveName(trimmedName, true),
        parents: [parent],
        mimeType: markdownMimeType,
    };
    return recoverCreate(client, id, () => client.upload(null, new Blob([bytes], { type: markdownMimeType }), details));
}

async function copyDocumentImages(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    file: DriveFile,
    destination: string,
) {
    const [canvas, markdown] = await Promise.all([
        canvasFor(client, workspace, file.id),
        client.download(file, maxMarkdownImportBytes),
    ]);
    const linkedImages = new TextDecoder().decode(markdown).matchAll(linkedImagePattern);
    const imageNames = new Set(Array.from(linkedImages, ([, name]) => name));
    if (canvas) {
        const snapshot = await codec.decode(await client.download(canvas, maxExplorerCanvasBytes), undefined, "references");
        for (const { assetId, mimeType } of snapshot.images) {
            if (assetId && mimeType && isSupportedImageMimeType(mimeType)) {
                imageNames.add(`image-${assetId}.${extensions[mimeType]}`);
            }
        }
    }
    if (!imageNames.size) {
        return;
    }

    const source = file.parents?.[0] && await findDirectory(client, file.parents[0], "images");
    if (!source) {
        throw new Error("The Drive image folder is missing.");
    }
    const fromFiles = await client.list(driveParent(source.id));
    const target = await directory(client, "image", destination, "images");
    if (target.name !== "image") {
        throw new Error("The destination image folder must be named image.");
    }
    const toFiles = await client.list(driveParent(target.id));

    for (const name of imageNames) {
        const original = unique(fromFiles.filter((image) => image.name === name));
        const assetId = original?.appProperties?.assetId;
        if (!original || !assetId) {
            throw new Error("An attached image could not be found on Drive.");
        }

        const existing = unique(toFiles.filter((image) => image.name === name || image.appProperties?.assetId === assetId));
        if (!existing) {
            await client.copy(original.id, { name, parents: [target.id], appProperties: { assetId } });
            continue;
        }

        const conflicting = existing.name !== name
            || existing.appProperties?.assetId !== assetId
            || existing.mimeType !== original.mimeType
            || await storedDigest(client, existing, maxStoredImageBytes) !== await storedDigest(client, original, maxStoredImageBytes);
        if (conflicting) {
            throw new Error("An image in the destination conflicts with this document.");
        }
    }
}

export async function moveDriveEntry(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    id: string,
    parentId: string,
) {
    const [file, destination] = await Promise.all([client.get(id), client.get(parentId)]);
    const root = workspace.root.id;
    const folder = file.mimeType === driveFolderMimeType;
    const movable = id !== root
        && !file.trashed
        && !file.appProperties?.meldriftRole
        && file.capabilities?.canMoveItemWithinDrive === true
        && (folder || isDriveMarkdown(file));
    const acceptsChildren = !destination.trashed
        && destination.mimeType === driveFolderMimeType
        && destination.capabilities?.canAddChildren === true
        && (parentId === root || !destination.appProperties?.meldriftRole);
    if (!movable || !acceptsChildren) {
        throw new Error("This item cannot be moved to the selected folder.");
    }
    if (file.parents?.includes(parentId)) {
        return file;
    }

    const visited = new Set([id]);
    let ancestor = destination;
    while (ancestor.id !== root) {
        const parent = ancestor.parents?.[0];
        if (ancestor.trashed || !parent || visited.has(ancestor.id)) {
            throw new Error(`Choose another folder within ${workspace.root.name}.`);
        }
        visited.add(ancestor.id);
        if (parent === root) {
            break;
        }
        ancestor = await client.get(parent);
    }
    if (folder) {
        return client.move(file, parentId);
    }

    await copyDocumentImages(client, workspace, codec, file, parentId);
    const latest = await client.get(id);
    if (latest.trashed || latest.parents?.[0] !== file.parents?.[0] || revision(latest) !== revision(file)) {
        throw conflict();
    }
    return client.move(latest, parentId);
}

async function pushImages(client: DriveClient, parentId: string, snapshot: BoardSnapshot) {
    const paths = new Map<string, string>();
    const binary = snapshot.images.filter((image) => image.data);
    if (!binary.length) {
        return paths;
    }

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
                id,
                name,
                mimeType,
                parents: [folder.id],
                appProperties: { assetId },
            }));
            files.push(file);
        }

        if (await storedDigest(client, file, maxStoredImageBytes) !== checksum || file.name !== name) {
            throw new Error("An image changed on Drive.");
        }
        paths.set(`./images/image-${image.imageId}.png`, `./image/${name}`);
    }
    return paths;
}

function snapshotAssetIds(snapshot: BoardSnapshot) {
    return new Set(snapshot.images.map((image) => image.assetId).filter(Boolean));
}

function markdownAssetIds(markdown: string) {
    return new Set(Array.from(markdown.matchAll(linkedImagePattern), ([, , assetId]) => assetId));
}

async function siblingReferencedAssetIds(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    parentId: string,
    documentId: string,
    targetAssetIds: Set<string>,
) {
    const referenced = new Set<string>();
    const siblings = (await client.list(driveParent(parentId)))
        .filter((item) => item.id !== documentId && isDriveMarkdown(item));
    if (!siblings.length) {
        return referenced;
    }

    for (const sibling of siblings) {
        const markdown = new TextDecoder().decode(await client.download(sibling, maxMarkdownImportBytes));
        for (const assetId of markdownAssetIds(markdown)) {
            if (targetAssetIds.has(assetId)) {
                referenced.add(assetId);
            }
        }
        if (referenced.size === targetAssetIds.size) {
            return referenced;
        }
    }

    const siblingIds = new Set(siblings.map((sibling) => sibling.id));
    const canvases = (await client.list(driveParent(workspace.canvases.id)))
        .filter((canvas) => {
            const ownerId = canvas.appProperties?.documentId;
            return Boolean(ownerId && siblingIds.has(ownerId));
        });
    for (const siblingCanvas of canvases) {
        const snapshot = await codec.decode(
            await client.download(siblingCanvas, maxExplorerCanvasBytes),
            undefined,
            "references",
        );
        for (const assetId of snapshotAssetIds(snapshot)) {
            if (targetAssetIds.has(assetId)) {
                referenced.add(assetId);
            }
        }
        if (referenced.size === targetAssetIds.size) {
            return referenced;
        }
    }

    return referenced;
}

async function trashUnusedImages(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    parentId: string,
    documentId: string,
    removedAssetIds: string[],
) {
    if (!removedAssetIds.length) {
        return;
    }

    try {
        const folder = await findDirectory(client, parentId, "images");
        if (!folder) {
            return;
        }

        const removedSet = new Set(removedAssetIds);
        const imageFiles = await client.list(driveParent(folder.id));
        const trashable = imageFiles.filter((item) => {
            const assetId = item.appProperties?.assetId;
            return Boolean(
                assetId
                && removedSet.has(assetId)
                && !item.trashed
                && item.capabilities?.canTrash === true,
            );
        });
        if (!trashable.length) {
            return;
        }

        const targetAssetIds = new Set(trashable.map((item) => item.appProperties!.assetId));
        const referencedElsewhere = await siblingReferencedAssetIds(
            client,
            workspace,
            codec,
            parentId,
            documentId,
            targetAssetIds,
        );

        for (const imageFile of trashable) {
            const assetId = imageFile.appProperties?.assetId;
            if (!assetId || referencedElsewhere.has(assetId)) {
                continue;
            }
            try {
                await client.metadata(imageFile.id, { trashed: true });
            } catch (error) {
                if (error instanceof DriveError && error.status === 404) {
                    continue;
                }
            }
        }
    } catch {
        // Document and canvas are already saved; skip cleanup rather than failing a committed save.
    }
}

export class PendingDriveCanvasError extends Error {
    constructor() {
        super("Markdown saved; canvas pending. Save again to retry.");
    }
}

export async function saveDriveDocument(
    client: DriveClient,
    workspace: DriveWorkspace,
    codec: Codec,
    document: DriveFile,
    draft: DriveDraft,
    checkpoint: (draft: DriveDraft) => Promise<unknown>,
    canvasOnly = false,
) {
    if (draft.incompleteImport && !canvasOnly) {
        throw new Error("Some Markdown could not be imported. The original was not overwritten.");
    }

    const imageReferences = draft.snapshot.images.map((image) => ({ ...image, data: null }));
    const [file, canvas, bytes] = await Promise.all([
        client.get(document.id),
        canvasFor(client, workspace, document.id),
        codec.encode({ ...draft.snapshot, images: imageReferences }, "references"),
    ]);

    const fileRevision = revision(file);
    const recoveredMarkdown = fileRevision !== draft.markdownRevision
        && draft.attempt?.markdownDigest
        && await storedDigest(client, file, maxMarkdownImportBytes) === draft.attempt.markdownDigest;
    if (file.trashed || !isDriveMarkdown(file) || (fileRevision !== draft.markdownRevision && !recoveredMarkdown)) {
        throw conflict();
    }

    const canvasRevision = canvas ? revision(canvas) : null;
    if (canvasRevision !== draft.canvasRevision) {
        const recoveredCanvas = canvas
            && draft.attempt?.canvasDigest
            && await storedDigest(client, canvas, maxExplorerCanvasBytes) === draft.attempt.canvasDigest;
        if (!recoveredCanvas) {
            throw conflict();
        }
    }

    if (bytes.byteLength > maxExplorerCanvasBytes) {
        throw new Error("The canvas file must be 50 MiB or smaller.");
    }
    const parent = file.parents?.[0];
    if (!parent || parent !== document.parents?.[0]) {
        throw conflict();
    }
    if (!canvasOnly && file.capabilities?.canModifyContent !== true) {
        throw new Error("This Markdown file is read-only.");
    }

    const paths = await pushImages(client, parent, draft.snapshot);
    const latest = await client.get(file.id);
    if (latest.trashed || latest.parents?.[0] !== parent || revision(latest) !== fileRevision) {
        throw conflict();
    }

    const previousAssetIds = new Set<string>(draft.attempt?.removedAssetIds ?? []);
    if (canvas) {
        try {
            const previous = await codec.decode(
                await client.download(canvas, maxExplorerCanvasBytes),
                undefined,
                "references",
            );
            for (const assetId of snapshotAssetIds(previous)) {
                previousAssetIds.add(assetId);
            }
        } catch (error) {
            if (error instanceof DriveError && error.status === 401) {
                throw error;
            }
        }
    }
    if (!canvasOnly && (!canvas || canvas.appProperties?.markdownRevision !== fileRevision)) {
        try {
            const previousMarkdown = new TextDecoder().decode(await client.download(latest, maxMarkdownImportBytes));
            for (const assetId of markdownAssetIds(previousMarkdown)) {
                previousAssetIds.add(assetId);
            }
        } catch (error) {
            if (error instanceof DriveError && error.status === 401) {
                throw error;
            }
        }
    }

    const keptAssetIds = snapshotAssetIds(draft.snapshot);
    let current = { ...draft, markdownRevision: fileRevision, canvasRevision };
    let markdownWritten = false;
    let markdownBody: ArrayBuffer | null = null;
    if (!canvasOnly) {
        const { sections } = buildBoardDocumentSections(draft.snapshot);
        const markdown = renderBoardMarkdownSections(sections, paths);
        markdownBody = new TextEncoder().encode(markdown ? `${markdown}\n` : "").buffer;
        if (markdownBody.byteLength > maxMarkdownImportBytes) {
            throw new Error("The Markdown file must be 2 MiB or smaller.");
        }
        for (const assetId of markdownAssetIds(markdown)) {
            keptAssetIds.add(assetId);
        }
    }

    let removedAssetIds = [...previousAssetIds].filter((assetId) => !keptAssetIds.has(assetId));
    if (canvasOnly && removedAssetIds.length) {
        try {
            const existingMarkdown = new TextDecoder().decode(await client.download(latest, maxMarkdownImportBytes));
            const markdownKept = markdownAssetIds(existingMarkdown);
            removedAssetIds = removedAssetIds.filter((assetId) => !markdownKept.has(assetId));
        } catch (error) {
            if (error instanceof DriveError && error.status === 401) {
                throw error;
            }
            removedAssetIds = [];
        }
    }

    if (!canvasOnly && markdownBody) {
        const markdownDigest = await digest(markdownBody);
        if (markdownDigest !== await storedDigest(client, latest, maxMarkdownImportBytes)) {
            current = {
                ...current,
                attempt: {
                    markdownDigest,
                    ...(removedAssetIds.length ? { removedAssetIds } : {}),
                },
            };
            await checkpoint(current);
            const updated = await client.upload(file.id, new Blob([markdownBody], { type: markdownMimeType }));
            current = { ...current, markdownRevision: revision(updated) };
            markdownWritten = true;
        }
    }

    let savedCanvasRevision = canvasRevision;
    try {
        if (canvas && revision(await client.get(canvas.id)) !== canvasRevision) {
            throw conflict();
        }

        const canvasDigest = await digest(bytes);
        if (!(canvas?.sha256Checksum === canvasDigest && canvas.appProperties?.markdownRevision === current.markdownRevision)) {
            current = {
                ...current,
                attempt: {
                    markdownDigest: current.attempt?.markdownDigest ?? "",
                    canvasDigest,
                    ...(removedAssetIds.length ? { removedAssetIds } : {}),
                },
            };
            await checkpoint(current);
            const body = new Blob([bytes], { type: sqliteMimeType });
            const appProperties = {
                documentId: file.id,
                markdownRevision: current.markdownRevision,
                incompleteImport: String(Boolean(draft.incompleteImport)),
            };

            let updated;
            if (canvas) {
                updated = await client.upload(canvas.id, body, { appProperties });
            } else {
                const id = await client.newId();
                updated = await recoverCreate(client, id, () => client.upload(null, body, {
                    id,
                    name: `${file.id}.sqlite`,
                    parents: [workspace.canvases.id],
                    mimeType: sqliteMimeType,
                    appProperties,
                }));
            }
            savedCanvasRevision = revision(updated);
        }
    } catch (error) {
        if (markdownWritten && !(error instanceof DriveError && error.status === 401)) {
            throw new PendingDriveCanvasError();
        }
        throw error;
    }

    if (removedAssetIds.length) {
        await trashUnusedImages(client, workspace, codec, parent, file.id, removedAssetIds);
    }
    return { ...current, canvasRevision: savedCanvasRevision, attempt: undefined };
}
