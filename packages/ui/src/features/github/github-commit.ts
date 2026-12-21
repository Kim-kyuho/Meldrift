import { serializeCanvasFile } from "@meldrift/board-data/board-canvas-json";
import { boardMarkdownImagePath, buildBoardDocumentSections, renderBoardMarkdownWithSource } from "@meldrift/board-data/board-markdown";
import { maxMarkdownImportBytes, readMarkdownSource } from "@meldrift/board-data/board-markdown-import";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import {
    gitBlobSha,
    GithubCommitError,
    type GithubClient,
    type GithubFileAddition,
    type GithubRepository,
} from "./github-api";
import {
    changeKind,
    readCachedBlob,
    type GithubChange,
    type GithubChangeKind,
    type GithubCodeChange,
    type GithubImageChange,
    type GithubMarkdownChange,
} from "./github-changes";
import { decodeMarkdown, maxCanvasFileBytes, readBlob, readTreeEntries, type GithubRepositoryTree } from "./github-project";
import {
    baseName, canvasPathFor, imageMimeTypeFor, isInternalPath, isMarkdownPath, isScreenshotPath, relativeLink, resolveLink,
    screenshotPathFor,
} from "./github-paths";

export const maxUncheckedReferenceFiles = 300;

export type CommitImage = { path: string; mimeType: string; data: Uint8Array };

export type RemovedImage = { path: string; sha: string; mimeType: string; checked: boolean };

/**
 * 커밋할 문서. md는 원문과 배치 파일을, 코드 파일은 원문만 바꾼다(canvas 항목은 null).
 * 올린 이미지는 image에 내용을 두고 글 항목은 비운다. addedImages는 md가 screenshot/에 더하는 이미지다.
 */
export type CommitDocument = {
    path: string;
    kind: GithubChangeKind;
    origin: { path: string; sha: string; canvasSha: string | null } | null;
    textBefore: string;
    textAfter: string | null;
    textChanged: boolean;
    canvasBefore: string | null;
    canvasAfter: string | null;
    canvasChanged: boolean;
    image: Pick<CommitImage, "mimeType" | "data"> | null;
    addedImages: CommitImage[];
    removedImages: RemovedImage[];
    blocked: string | null;
};

export type CommitPlan = {
    documents: CommitDocument[];
    referencesChecked: boolean;
};

export type CommitConflict = { path: string; reason: string };

export type CommitResult = {
    oid: string;
    committed: string[];
    conflicts: CommitConflict[];
};

export type CommitMessage = { headline: string; body: string };

type RenderedDocument = {
    markdown: string;
    canvas: string;
    addedImages: CommitImage[];
    keptImagePaths: Set<string>;
};

const encoder = new TextEncoder();
const lfsImagePattern = /\.(png|jpe?g|webp)\b|\*\s/i;

/**
 * 현재 보드로 md와 배치 파일을 만든다. 저장소에서 온 이미지는 원래 링크를 쓰고, 새 이미지는 screenshot/에 올린다.
 * 원격 원문이 없는 올린 md는 올린 원문을 기준으로 삼는다.
 */
async function renderDocument(change: GithubMarkdownChange, snapshot: BoardSnapshot): Promise<RenderedDocument> {
    const base = change.origin ?? change.uploaded;
    const imageLinks: Record<string, string> = {};
    const imagePaths = new Map<string, string>();
    const addedImages = new Map<string, CommitImage>();
    const keptImagePaths = new Set<string>();

    for (const image of snapshot.images) {
        if (!image.data || !image.mimeType || !image.assetId) {
            continue;
        }

        let target = base?.imageLinks[image.assetId];
        if (!target) {
            const path = screenshotPathFor(image.assetId, image.mimeType);
            target = relativeLink(change.path, path);
            addedImages.set(path, { path, mimeType: image.mimeType, data: image.data });
        }
        imageLinks[image.assetId] = target;
        imagePaths.set(`./${boardMarkdownImagePath(image.imageId)}`, target);
        const repositoryPath = resolveLink(change.path, target);
        if (repositoryPath) {
            keptImagePaths.add(repositoryPath);
        }
    }

    const { sections } = buildBoardDocumentSections(snapshot);
    const markdown = renderBoardMarkdownWithSource(sections, base?.source ?? readMarkdownSource(""), imagePaths);
    const markdownBytes = encoder.encode(markdown);
    if (markdownBytes.byteLength > maxMarkdownImportBytes) {
        throw new Error(`${change.path} is larger than 2 MiB.`);
    }

    const canvas = serializeCanvasFile({ markdownSha: await gitBlobSha(markdownBytes), imageLinks, snapshot });
    return { markdown, canvas, addedImages: [...addedImages.values()], keptImagePaths };
}

function originImagePaths(change: GithubMarkdownChange) {
    const paths = new Set<string>();
    if (!change.origin) {
        return paths;
    }
    for (const target of Object.values(change.origin.imageLinks)) {
        const path = resolveLink(change.origin.path, target);
        if (path && isScreenshotPath(path)) {
            paths.add(path);
        }
    }
    return paths;
}

async function readOriginCanvas(client: GithubClient, repository: GithubRepository, change: GithubMarkdownChange) {
    if (!change.origin?.canvasSha) {
        return null;
    }
    try {
        return decodeMarkdown(await readBlob(client, repository, { sha: change.origin.canvasSha }, maxCanvasFileBytes));
    } catch {
        return null;
    }
}

function blockedReason(change: GithubMarkdownChange, addedImages: CommitImage[], lfsImages: boolean) {
    if (change.incompleteImport && !change.deleted) {
        return "Some Markdown could not be imported, so this document cannot be committed.";
    }
    if (addedImages.length && lfsImages) {
        return "This repository stores images with Git LFS. Remove the new images to commit this document.";
    }
    return null;
}

function planCodeDocument(change: GithubCodeChange): CommitDocument | null {
    const kind = changeKind(change);
    if (!change.deleted && change.text === null) {
        return null;
    }

    const textBefore = change.origin?.text ?? "";
    const textChanged = !change.origin || kind === "R" || (change.text !== null && change.text !== textBefore);
    if (kind === "M" && !textChanged) {
        return null;
    }

    return {
        path: change.path,
        kind,
        origin: change.origin && { path: change.origin.path, sha: change.origin.sha, canvasSha: null },
        textBefore,
        textAfter: change.text,
        textChanged,
        canvasBefore: null,
        canvasAfter: null,
        canvasChanged: false,
        image: null,
        addedImages: [],
        removedImages: [],
        blocked: null,
    };
}

// 올린 이미지는 배치 파일 없이 이미지 파일 하나만 더한다.
function planImageDocument(change: GithubImageChange, lfsImages: boolean): CommitDocument {
    return {
        path: change.path,
        kind: "A",
        origin: null,
        textBefore: "",
        textAfter: null,
        textChanged: false,
        canvasBefore: null,
        canvasAfter: null,
        canvasChanged: false,
        image: { mimeType: change.mimeType, data: change.data },
        addedImages: [],
        removedImages: [],
        blocked: lfsImages ? "This repository stores images with Git LFS. Images cannot be uploaded." : null,
    };
}

async function planDocument(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    change: GithubChange,
    lfsImages: boolean,
): Promise<CommitDocument | null> {
    if (change.kind === "code") {
        return planCodeDocument(change);
    }
    if (change.kind === "image") {
        return planImageDocument(change, lfsImages);
    }

    const kind = changeKind(change);
    const canvasBefore = await readOriginCanvas(client, repository, change);
    const removedPaths = originImagePaths(change);
    let rendered: RenderedDocument | null = null;
    if (!change.deleted) {
        if (!change.snapshot) {
            return null;
        }
        rendered = await renderDocument(change, change.snapshot);
        for (const path of rendered.keptImagePaths) {
            removedPaths.delete(path);
        }
    }

    const renamed = kind === "R";
    const textBefore = change.origin?.markdown ?? "";
    const textChanged = !change.origin || renamed || (rendered !== null && rendered.markdown !== textBefore);
    const canvasSha = rendered ? await gitBlobSha(encoder.encode(rendered.canvas)) : null;
    const canvasChanged = !change.origin || renamed || (rendered !== null && canvasSha !== change.origin.canvasSha);
    const removedImages = [...removedPaths].flatMap((path) => {
        const entry = tree.entries.get(path);
        const mimeType = imageMimeTypeFor(path);
        return entry?.type === "blob" && mimeType ? [{ path, sha: entry.sha, mimeType, checked: true }] : [];
    });

    if (kind === "M" && !textChanged && !canvasChanged && !removedImages.length) {
        return null;
    }

    const addedImages = rendered?.addedImages ?? [];
    return {
        path: change.path,
        kind,
        origin: change.origin && {
            path: change.origin.path,
            sha: change.origin.markdownSha,
            canvasSha: change.origin.canvasSha,
        },
        textBefore,
        textAfter: rendered?.markdown ?? null,
        textChanged,
        canvasBefore,
        canvasAfter: rendered?.canvas ?? null,
        canvasChanged,
        image: null,
        addedImages,
        removedImages,
        blocked: blockedReason(change, addedImages, lfsImages),
    };
}

async function readsLfsImages(client: GithubClient, repository: GithubRepository, tree: GithubRepositoryTree) {
    const attributes = tree.entries.get(".gitattributes");
    if (attributes?.type !== "blob") {
        return false;
    }
    const text = decodeMarkdown(await readBlob(client, repository, attributes, 1024 * 1024));
    return text.split("\n").some((line) => line.includes("filter=lfs") && lfsImagePattern.test(line));
}

/**
 * 지울 이미지를 다른 문서가 쓰는지 확인한다. 로컬에서 고친 문서는 새 내용을 본다.
 * 처음 받아야 할 md가 maxUncheckedReferenceFiles를 넘거나 트리가 잘렸으면 확인하지 않고 false를 돌려준다.
 */
async function checkImageReferences(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    documents: CommitDocument[],
    changes: GithubChange[],
) {
    const candidates = documents.flatMap((document) => document.removedImages);
    if (!candidates.length) {
        return true;
    }
    if (!tree.complete) {
        return false;
    }

    const localPaths = new Set(changes.flatMap((change) => change.origin ? [change.path, change.origin.path] : [change.path]));
    const remoteMarkdown = [...tree.entries.values()].filter((entry) => {
        return entry.type === "blob" && isMarkdownPath(entry.path) && !isInternalPath(entry.path) && !localPaths.has(entry.path);
    });
    const cached = await Promise.all(remoteMarkdown.map((entry) => readCachedBlob(entry.sha).catch(() => undefined)));
    if (cached.filter((bytes) => !bytes).length > maxUncheckedReferenceFiles) {
        return false;
    }

    const texts = documents.flatMap((document) => isMarkdownPath(document.path) ? document.textAfter ?? [] : []);
    for (const change of changes) {
        if (change.kind === "code") {
            continue;
        }
        if (!documents.some((document) => document.path === change.path) && change.origin && !change.deleted) {
            texts.push(change.origin.markdown);
        }
    }
    for (const entry of remoteMarkdown) {
        texts.push(decodeMarkdown(await readBlob(client, repository, entry, maxMarkdownImportBytes)));
    }

    for (const document of documents) {
        document.removedImages = document.removedImages.filter((image) => {
            const name = baseName(image.path);
            return !texts.some((text) => text.includes(name));
        });
    }
    return true;
}

export async function prepareCommit(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    changes: GithubChange[],
): Promise<CommitPlan> {
    const lfsImages = await readsLfsImages(client, repository, tree);
    const documents: CommitDocument[] = [];
    for (const change of changes) {
        const document = await planDocument(client, repository, tree, change, lfsImages);
        if (document) {
            documents.push(document);
        }
    }

    const referencesChecked = await checkImageReferences(client, repository, tree, documents, changes);
    if (!referencesChecked) {
        for (const document of documents) {
            document.removedImages = document.removedImages.map((image) => ({ ...image, checked: false }));
        }
    }
    documents.sort((left, right) => left.path.localeCompare(right.path));
    return { documents, referencesChecked };
}

function documentPaths(document: CommitDocument, removedImages: ReadonlySet<string>) {
    const paths = new Set([document.path, canvasPathFor(document.path)]);
    if (document.origin) {
        paths.add(document.origin.path);
        paths.add(canvasPathFor(document.origin.path));
    }
    for (const image of document.addedImages) {
        paths.add(image.path);
    }
    for (const image of document.removedImages) {
        if (removedImages.has(image.path)) {
            paths.add(image.path);
        }
    }
    return paths;
}

/** 브랜치 head가 움직였어도 이 문서가 건드리는 파일이 그대로면 통과한다. */
function conflictReason(document: CommitDocument, entries: Map<string, { sha: string } | null>) {
    const { origin } = document;
    if (origin) {
        if (entries.get(origin.path)?.sha !== origin.sha) {
            return isMarkdownPath(origin.path) ? "The Markdown file changed on GitHub." : "The file changed on GitHub.";
        }
        if ((entries.get(canvasPathFor(origin.path))?.sha ?? null) !== origin.canvasSha) {
            return "The canvas file changed on GitHub.";
        }
    }
    if ((document.kind === "A" || document.kind === "R") && entries.get(document.path)) {
        return "A file with this name was added on GitHub.";
    }
    if (document.addedImages.some((image) => entries.get(image.path))) {
        return "An image with the same name was added on GitHub.";
    }
    return null;
}

function fileChanges(documents: CommitDocument[], removedImages: ReadonlySet<string>, entries: Map<string, unknown>) {
    const additions = new Map<string, GithubFileAddition>();
    const deletions = new Set<string>();
    const add = (path: string, text: string) => additions.set(path, { path, contents: encoder.encode(text) });

    for (const document of documents) {
        if (document.textAfter !== null && document.textChanged) {
            add(document.path, document.textAfter);
        }
        if (document.canvasAfter !== null && document.canvasChanged) {
            add(canvasPathFor(document.path), document.canvasAfter);
        }
        if (document.image) {
            additions.set(document.path, { path: document.path, contents: document.image.data });
        }
        for (const image of document.addedImages) {
            additions.set(image.path, { path: image.path, contents: image.data });
        }
        if (document.origin && (document.kind === "R" || document.kind === "D")) {
            deletions.add(document.origin.path);
            if (document.origin.canvasSha) {
                deletions.add(canvasPathFor(document.origin.path));
            }
        }
        for (const image of document.removedImages) {
            if (removedImages.has(image.path) && entries.get(image.path)) {
                deletions.add(image.path);
            }
        }
    }

    for (const path of additions.keys()) {
        deletions.delete(path);
    }
    return { additions: [...additions.values()], deletions: [...deletions] };
}

/**
 * 고른 문서를 한 커밋으로 올린다. 충돌한 문서는 빼고, 이미 지워진 이미지는 삭제 목록에서 뺀다.
 * head가 그사이 다시 움직이면(STALE_DATA) 확인을 한 번 더 하고 재시도한다.
 */
export async function commitDocuments(
    client: GithubClient,
    repository: GithubRepository,
    branch: string,
    documents: CommitDocument[],
    removedImages: ReadonlySet<string>,
    message: CommitMessage,
): Promise<CommitResult> {
    for (let attempt = 0; ; attempt += 1) {
        const head = await client.head(repository, branch);
        const paths = new Set(documents.flatMap((document) => [...documentPaths(document, removedImages)]));
        const entries = await readTreeEntries(client, repository, head.treeSha, [...paths]);
        const conflicts: CommitConflict[] = [];
        const ready = documents.filter((document) => {
            const reason = conflictReason(document, entries);
            if (reason) {
                conflicts.push({ path: document.path, reason });
            }
            return !reason;
        });
        if (!ready.length) {
            return { oid: head.commitSha, committed: [], conflicts };
        }

        const { additions, deletions } = fileChanges(ready, removedImages, entries);
        try {
            const oid = await client.commit({
                repository,
                branch,
                expectedHeadOid: head.commitSha,
                headline: message.headline,
                body: message.body,
                additions,
                deletions,
            });
            return { oid, committed: ready.map((document) => document.path), conflicts };
        } catch (error) {
            if (!(error instanceof GithubCommitError && error.stale && attempt === 0)) {
                throw error;
            }
        }
    }
}
