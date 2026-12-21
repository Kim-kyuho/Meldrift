import { parseCanvasFile } from "@meldrift/board-data/board-canvas-json";
import {
    findMarkdownImageLinks,
    importMarkdownToBoard,
    maxMarkdownImportBytes,
    readMarkdownSource,
    type ResolvedMarkdownImage,
} from "@meldrift/board-data/board-markdown-import";
import { createEmptyBoardSnapshot, parseBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import { imageBytesToBlob, maxStoredImageBytes } from "@meldrift/board-data/image-file";
import { normalizeExplorerName } from "../explorer/explorer-name";
import type { GithubClient, GithubHead, GithubRepository, GithubTreeEntry } from "./github-api";
import {
    readCachedBlob, writeCachedBlob, type GithubChange, type GithubCodeChange, type GithubMarkdownChange, type GithubOrigin,
} from "./github-changes";
import {
    baseName, canvasPathFor, directoryOf, imageMimeTypeFor, isCodePath, isInternalPath, isMarkdownPath, joinPath, resolveLink,
} from "./github-paths";

export const maxCanvasFileBytes = 20 * 1024 * 1024;

/** 브랜치 head의 트리. 저장소가 커서 GitHub이 잘라 보내면(complete=false) 폴더를 펼칠 때마다 하위 트리를 받는다. */
export type GithubRepositoryTree = {
    head: GithubHead;
    entries: Map<string, GithubTreeEntry>;
    loadedDirectories: Set<string>;
    complete: boolean;
};

export type OpenedGithubDocument = {
    snapshot: BoardSnapshot;
    origin: GithubOrigin;
    incompleteImport: boolean;
    canvasReplaced: boolean;
};

export async function loadRepositoryTree(
    client: GithubClient,
    repository: GithubRepository,
    branch: string,
): Promise<GithubRepositoryTree> {
    const head = await client.head(repository, branch);
    const recursive = await client.tree(repository, head.treeSha, true);
    if (!recursive.truncated) {
        const entries = new Map(recursive.entries.map((entry) => [entry.path, entry]));
        const loadedDirectories = new Set([""]);
        for (const entry of recursive.entries) {
            if (entry.type === "tree") {
                loadedDirectories.add(entry.path);
            }
        }
        return { head, entries, loadedDirectories, complete: true };
    }

    const root = await client.tree(repository, head.treeSha, false);
    return {
        head,
        entries: new Map(root.entries.map((entry) => [entry.path, entry])),
        loadedDirectories: new Set([""]),
        complete: false,
    };
}

export async function loadTreeDirectory(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    directory: string,
): Promise<GithubRepositoryTree> {
    const folder = tree.entries.get(directory);
    if (tree.loadedDirectories.has(directory) || folder?.type !== "tree") {
        return tree;
    }

    const children = await client.tree(repository, folder.sha, false);
    const entries = new Map(tree.entries);
    for (const entry of children.entries) {
        const path = joinPath(directory, entry.path);
        entries.set(path, { ...entry, path });
    }
    return { ...tree, entries, loadedDirectories: new Set(tree.loadedDirectories).add(directory) };
}

/** 지정한 트리에서 경로마다 항목을 찾는다. 없는 경로는 null이다. 잘린 트리면 폴더를 따라 내려가며 찾는다. */
export async function readTreeEntries(client: GithubClient, repository: GithubRepository, treeSha: string, paths: string[]) {
    const found = new Map<string, GithubTreeEntry | null>();
    const recursive = await client.tree(repository, treeSha, true);
    if (!recursive.truncated) {
        const entries = new Map(recursive.entries.map((entry) => [entry.path, entry]));
        for (const path of paths) {
            found.set(path, entries.get(path) ?? null);
        }
        return found;
    }

    const directories = new Map<string, Promise<Map<string, GithubTreeEntry>>>();
    const readDirectory = (sha: string) => {
        if (!directories.has(sha)) {
            directories.set(sha, client.tree(repository, sha, false).then((tree) => {
                return new Map(tree.entries.map((entry) => [entry.path, entry]));
            }));
        }
        return directories.get(sha)!;
    };

    for (const path of paths) {
        let sha: string | null = treeSha;
        let entry: GithubTreeEntry | null = null;
        for (const name of path.split("/")) {
            const children: Map<string, GithubTreeEntry> | null = sha ? await readDirectory(sha) : null;
            const child: GithubTreeEntry | null = children?.get(name) ?? null;
            entry = child && { ...child, path };
            sha = child?.type === "tree" ? child.sha : null;
        }
        found.set(path, entry);
    }
    return found;
}

export async function findTreeEntries(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    paths: string[],
) {
    if (tree.complete) {
        return new Map(paths.map((path) => [path, tree.entries.get(path) ?? null]));
    }
    return readTreeEntries(client, repository, tree.head.treeSha, paths);
}

/** 같은 sha의 blob은 내용이 바뀌지 않으므로 IndexedDB에 계속 캐시한다. 캐시가 안 되면 매번 받는다. */
export async function readBlob(client: GithubClient, repository: GithubRepository, entry: Pick<GithubTreeEntry, "sha" | "size">, maxBytes: number) {
    if (entry.size !== undefined && entry.size > maxBytes) {
        throw new Error("The GitHub file is too large to open.");
    }

    const cached = await readCachedBlob(entry.sha).catch(() => undefined);
    if (cached) {
        return cached;
    }
    const bytes = await client.blob(repository, entry.sha, maxBytes);
    await writeCachedBlob(entry.sha, bytes).catch(() => undefined);
    return bytes;
}

export function decodeMarkdown(bytes: Uint8Array) {
    try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        throw new Error("The Markdown file must be valid UTF-8 text.");
    }
}

async function readImageSize(data: Uint8Array, mimeType: string) {
    try {
        const bitmap = await createImageBitmap(imageBytesToBlob(data, mimeType));
        const size = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return size.width > 0 && size.height > 0 ? size : null;
    } catch {
        return null;
    }
}

async function readRepositoryImages(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
    targets: string[],
) {
    const repositoryPaths = new Map<string, string>();
    for (const target of targets) {
        const resolved = resolveLink(path, target);
        if (resolved && imageMimeTypeFor(resolved)) {
            repositoryPaths.set(target, resolved);
        }
    }

    const entries = await findTreeEntries(client, repository, tree, [...new Set(repositoryPaths.values())]);
    const images = new Map<string, ResolvedMarkdownImage>();
    for (const [target, repositoryPath] of repositoryPaths) {
        const entry = entries.get(repositoryPath);
        const mimeType = imageMimeTypeFor(repositoryPath);
        if (entry?.type !== "blob" || !mimeType || (entry.size ?? 0) > maxStoredImageBytes) {
            continue;
        }

        const data = await readBlob(client, repository, entry, maxStoredImageBytes);
        const size = await readImageSize(data, mimeType);
        if (size) {
            images.set(target, { data, mimeType, ...size });
        }
    }
    return images;
}

async function readCanvas(client: GithubClient, repository: GithubRepository, entry: GithubTreeEntry | null) {
    if (entry?.type !== "blob") {
        return null;
    }
    try {
        return parseCanvasFile(decodeMarkdown(await readBlob(client, repository, entry, maxCanvasFileBytes)));
    } catch {
        return null;
    }
}

async function restoreCanvasImages(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
    snapshot: BoardSnapshot,
    imageLinks: Record<string, string>,
) {
    const missing = snapshot.images.filter((image) => !image.data && image.assetId);
    const targets = [...new Set(missing.map((image) => imageLinks[image.assetId]).filter(Boolean))];
    const images = await readRepositoryImages(client, repository, tree, path, targets);
    if (missing.some((image) => !images.has(imageLinks[image.assetId]))) {
        return null;
    }

    return parseBoardSnapshot({
        ...snapshot,
        images: snapshot.images.map((image) => {
            const resolved = image.data ? null : images.get(imageLinks[image.assetId]);
            return resolved ? { ...image, data: resolved.data, mimeType: resolved.mimeType } : image;
        }),
    });
}

/**
 * 원격 md를 연다. 배치 파일의 markdownSha가 md의 sha와 같으면 배치를 복원하고, 아니면 md를 가져와 새로 배치한다.
 * 어느 쪽이든 고치지 않은 섹션을 원문대로 쓰도록 md의 섹션 원문을 기록한다.
 */
export async function openGithubDocument(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
): Promise<OpenedGithubDocument> {
    const canvasPath = canvasPathFor(path);
    const entries = await findTreeEntries(client, repository, tree, [path, canvasPath]);
    const entry = entries.get(path);
    if (entry?.type !== "blob" || !isMarkdownPath(path) || isInternalPath(path)) {
        throw new Error("This Markdown file is no longer available.");
    }

    const markdown = decodeMarkdown(await readBlob(client, repository, entry, maxMarkdownImportBytes));
    const canvasEntry = entries.get(canvasPath) ?? null;
    const canvas = await readCanvas(client, repository, canvasEntry);
    const originFor = (imageLinks: Record<string, string>, targets: ReadonlySet<string>): GithubOrigin => ({
        path,
        commitSha: tree.head.commitSha,
        markdownSha: entry.sha,
        canvasSha: canvasEntry?.type === "blob" ? canvasEntry.sha : null,
        markdown,
        source: readMarkdownSource(markdown, (link) => targets.has(link.target)),
        imageLinks,
    });

    if (canvas?.markdownSha === entry.sha) {
        const snapshot = await restoreCanvasImages(client, repository, tree, path, canvas.snapshot, canvas.imageLinks);
        if (snapshot) {
            return {
                snapshot,
                origin: originFor(canvas.imageLinks, new Set(Object.values(canvas.imageLinks))),
                incompleteImport: false,
                canvasReplaced: false,
            };
        }
    }

    const imported = await importGithubMarkdown(client, repository, tree, path, markdown);
    return {
        snapshot: imported.snapshot,
        origin: originFor(imported.imageLinks, imported.targets),
        incompleteImport: imported.incompleteImport,
        canvasReplaced: Boolean(canvasEntry),
    };
}

/** 저장소의 이미지를 보기 위해 받는다. 보드에 넣는 이미지와 같은 크기까지만 받는다. */
export async function openGithubImage(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
) {
    const entry = (await findTreeEntries(client, repository, tree, [path])).get(path);
    const mimeType = imageMimeTypeFor(path);
    if (entry?.type !== "blob" || entry.mode === "120000" || !mimeType || isInternalPath(path)) {
        throw new Error("This image is no longer available.");
    }
    return { mimeType, data: await readBlob(client, repository, entry, maxStoredImageBytes) };
}

/** md를 새 보드로 가져온다. 이미지는 path 위치에서 본 상대 링크로 저장소에서 찾는다. */
async function importGithubMarkdown(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
    markdown: string,
) {
    const empty = createEmptyBoardSnapshot();
    const board = { ...empty.board, title: baseName(path) };
    if (!markdown.trim()) {
        return { snapshot: { ...empty, board }, imageLinks: {}, targets: new Set<string>(), incompleteImport: false };
    }

    const targets = [...new Set(findMarkdownImageLinks(markdown).map((link) => link.target))];
    const images = await readRepositoryImages(client, repository, tree, path, targets);
    const imported = importMarkdownToBoard(markdown, board, images);
    return {
        snapshot: imported.snapshot,
        imageLinks: imported.imageLinks,
        targets: new Set(images.keys()),
        incompleteImport: imported.droppedSections > 0,
    };
}

/** 올린 md를 path에 둘 새 기록으로 만든다. 원격 md를 열 때와 같이 가져오고, 커밋할 때 원문을 지키도록 섹션 원문을 남긴다. */
export async function uploadedMarkdownChange(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
    markdown: string,
): Promise<GithubMarkdownChange> {
    const imported = await importGithubMarkdown(client, repository, tree, path, markdown);
    return {
        path,
        origin: null,
        deleted: false,
        snapshot: imported.snapshot,
        incompleteImport: imported.incompleteImport,
        uploaded: {
            source: readMarkdownSource(markdown, (link) => imported.targets.has(link.target)),
            imageLinks: imported.imageLinks,
        },
        updatedAt: Date.now(),
    };
}

function filePath(directory: string, name: string, markdown: boolean) {
    const path = joinPath(directory, normalizeExplorerName(name, markdown));
    if (isInternalPath(path)) {
        throw new Error("Files cannot be created in the meldrift folder.");
    }
    return path;
}

// 이름을 바꾼 파일의 원래 경로도 차지한 것으로 본다. 커밋하면 그 경로를 지우기 때문이다.
function occupiedPaths(remotePaths: Iterable<string>, changes: GithubChange[]) {
    const occupied = new Set(remotePaths);
    for (const change of changes) {
        occupied.add(change.path);
        if (change.origin) {
            occupied.add(change.origin.path);
        }
    }
    return occupied;
}

/**
 * 새 파일 경로. 이름 그대로 쓰므로 .md는 md 문서가 되고, 나머지는 코드 파일이 된다.
 * 삭제 표시한 경로는 다시 만들 수 있고, 그러면 원격 파일을 새 내용으로 덮는 수정이 된다.
 */
export function newFilePath(directory: string, name: string, remotePaths: Iterable<string>, changes: GithubChange[]) {
    const path = filePath(directory, name, false);
    if (!isMarkdownPath(path) && !isCodePath(path)) {
        throw new Error("A binary file cannot be created. Upload it instead.");
    }
    const deleted = changes.some((change) => change.deleted && change.path === path);
    if (!deleted && occupiedPaths(remotePaths, changes).has(path)) {
        throw new Error("A file with this name already exists.");
    }
    return path;
}

/** 올릴 파일 경로. 이미 있는 파일은 삭제 표시를 했더라도 덮지 않는다. */
export function uploadPath(directory: string, name: string, remotePaths: Iterable<string>, changes: GithubChange[]) {
    const path = filePath(directory, name, false);
    if (occupiedPaths(remotePaths, changes).has(path)) {
        throw new Error("A file with this name already exists.");
    }
    return path;
}

function renamedPath(change: Pick<GithubChange, "path" | "origin">, path: string, remotePaths: Iterable<string>, changes: GithubChange[]) {
    if (path === change.path || path === change.origin?.path) {
        return path;
    }
    if (occupiedPaths(remotePaths, changes).has(path)) {
        throw new Error("A file with this name already exists.");
    }
    return path;
}

/** 같은 폴더 안에서만 이름을 바꾼다. 폴더가 같아야 md 안의 상대 이미지 링크가 그대로 맞는다. */
export function renamedMarkdownPath(
    change: Pick<GithubChange, "path" | "origin">,
    name: string,
    remotePaths: Iterable<string>,
    changes: GithubChange[],
) {
    return renamedPath(change, filePath(directoryOf(change.path), name, true), remotePaths, changes);
}

/** 코드 파일도 같은 폴더 안에서만 바꾼다. md나 바이너리 확장자로 바꾸면 코드 화면으로 다시 열 수 없다. */
export function renamedCodePath(
    change: Pick<GithubChange, "path" | "origin">,
    name: string,
    remotePaths: Iterable<string>,
    changes: GithubChange[],
) {
    const path = joinPath(directoryOf(change.path), normalizeExplorerName(name, false));
    if (!isCodePath(path)) {
        throw new Error("A code file cannot be renamed to a Markdown or binary file.");
    }
    return renamedPath(change, path, remotePaths, changes);
}

export function createdMarkdownChange(path: string, deleted: GithubChange | undefined): GithubMarkdownChange {
    const empty = createEmptyBoardSnapshot();
    return {
        path,
        origin: deleted?.kind === "code" ? null : deleted?.origin ?? null,
        deleted: false,
        snapshot: { ...empty, board: { ...empty.board, title: baseName(path) } },
        incompleteImport: false,
        updatedAt: Date.now(),
    };
}

export function createdCodeChange(path: string, deleted: GithubChange | undefined): GithubCodeChange {
    return {
        kind: "code",
        path,
        origin: deleted?.kind === "code" ? deleted.origin : null,
        deleted: false,
        text: "",
        updatedAt: Date.now(),
    };
}
