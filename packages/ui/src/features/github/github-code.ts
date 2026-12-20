import { CodeProject, type CanvasLayout, type CardPosition, type CodeLanguage } from "@meldrift/code-engine";
import { GithubError, type GithubClient, type GithubRepository, type GithubTreeEntry } from "./github-api";
import type { GithubChange, GithubCodeOrigin } from "./github-changes";
import { baseName, isCodePath, isInternalPath } from "./github-paths";
import { findTreeEntries, readBlob, type GithubRepositoryTree } from "./github-project";

export const maxCodeFileBytes = 1024 * 1024;
export const maxIndexedCodeFiles = 1000;

const readConcurrency = 6;
// 엔진의 import 색인이 건너뛰는 폴더. 색인하지 않을 파일은 받지 않는다.
const excludedFolders = ["node_modules", "dist", "out", "build", "coverage", ".next", ".git", ".vscode-test"];
const layoutStoragePrefix = "meldrift:github-code-layout";

export type OpenedGithubCode = { origin: GithubCodeOrigin; text: string };

export type CodeIndexProgress = { loaded: number; total: number };

/** 트리가 잘렸거나 같은 언어 파일이 상한보다 많으면 색인하지 않고, 열린 파일만 분석한다. */
export type CodeIndexResult = "indexed" | "incomplete-tree" | "too-many-files" | "stopped";

/** 엔진 프로젝트의 경로는 "/"로 시작한다. */
export const projectPathOf = (path: string) => `/${path}`;
export const repositoryPathOf = (projectPath: string) => projectPath.replace(/^\/+/, "");

function decodeCode(bytes: Uint8Array) {
    try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        throw new Error("The code file must be valid UTF-8 text.");
    }
}

function extensionOf(path: string) {
    const name = baseName(path);
    const dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

function isIndexedEntry(entry: GithubTreeEntry, language: CodeLanguage) {
    if (entry.type !== "blob" || entry.mode === "120000" || isInternalPath(entry.path)) {
        return false;
    }
    const folders = entry.path.split("/").slice(0, -1);
    if (folders.some((folder) => excludedFolders.includes(folder) || language.excludedFolders.includes(folder))) {
        return false;
    }
    return language.fileExtensions.includes(extensionOf(entry.path)) || Boolean(language.configFilePattern?.test(baseName(entry.path)));
}

export async function openGithubCode(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    path: string,
): Promise<OpenedGithubCode> {
    const entry = (await findTreeEntries(client, repository, tree, [path])).get(path);
    if (entry?.type !== "blob" || entry.mode === "120000" || !isCodePath(path) || isInternalPath(path)) {
        throw new Error("This code file is no longer available.");
    }

    const text = decodeCode(await readBlob(client, repository, entry, maxCodeFileBytes));
    return { text, origin: { path, commitSha: tree.head.commitSha, sha: entry.sha, text } };
}

/**
 * 한 브랜치 head의 코드 파일을 엔진 프로젝트에 모은다. import 연결과 importer 카드는 이 프로젝트의 파일로 찾는다.
 * 열린 파일과 로컬 기록이 원격 내용보다 먼저다.
 */
export class GithubCodeFiles {
    readonly project = new CodeProject();
    private readonly indexing = new Map<string, Promise<CodeIndexResult>>();
    private disposed = false;

    constructor(
        private readonly client: GithubClient,
        readonly repository: GithubRepository,
        readonly tree: GithubRepositoryTree,
    ) {}

    matches(repository: GithubRepository, tree: GithubRepositoryTree) {
        return !this.disposed && this.repository.id === repository.id && this.tree.head.commitSha === tree.head.commitSha;
    }

    read(path: string) {
        return this.project.readFile(projectPathOf(path));
    }

    write(path: string, text: string) {
        this.project.writeFile(projectPathOf(path), text);
    }

    remove(path: string) {
        this.project.deleteFile(projectPathOf(path));
    }

    /** 같은 언어 파일과 설정 파일(tsconfig 등)을 받는다. 언어마다 한 번만 받는다. */
    index(language: CodeLanguage, changes: GithubChange[], onProgress: (progress: CodeIndexProgress) => void) {
        let task = this.indexing.get(language.id);
        if (!task) {
            task = this.load(language, changes, onProgress);
            this.indexing.set(language.id, task);
        }
        return task;
    }

    dispose() {
        this.disposed = true;
        this.project.dispose();
    }

    private async load(language: CodeLanguage, changes: GithubChange[], onProgress: (progress: CodeIndexProgress) => void) {
        if (!this.tree.complete) {
            return "incomplete-tree";
        }

        const local = new Set<string>();
        for (const change of changes) {
            if (change.kind !== "code") {
                continue;
            }
            local.add(change.path);
            if (change.origin) {
                local.add(change.origin.path);
            }
            if (!change.deleted && change.text !== null && this.read(change.path) === null) {
                this.write(change.path, change.text);
            }
        }

        const entries = [...this.tree.entries.values()].filter((entry) => !local.has(entry.path) && isIndexedEntry(entry, language));
        const sources = entries.filter((entry) => language.fileExtensions.includes(extensionOf(entry.path)));
        if (sources.length > maxIndexedCodeFiles) {
            return "too-many-files";
        }

        const pending = entries.filter((entry) => this.read(entry.path) === null);
        const progress = { loaded: 0, total: pending.length };
        let next = 0;
        let failure: unknown = null;
        onProgress(progress);

        const readNext = async () => {
            while (next < pending.length && !this.disposed && !failure) {
                const entry = pending[next];
                next += 1;
                try {
                    const text = await this.readText(entry);
                    if (text !== null && !this.disposed && this.read(entry.path) === null) {
                        this.write(entry.path, text);
                    }
                } catch (error) {
                    failure = error;
                    return;
                }
                progress.loaded += 1;
                onProgress({ ...progress });
            }
        };
        await Promise.all(Array.from({ length: readConcurrency }, readNext));

        if (failure) {
            throw failure;
        }
        return this.disposed ? "stopped" : "indexed";
    }

    // 큰 파일과 UTF-8이 아닌 파일은 건너뛴다. 권한·요청 한도 오류는 색인을 멈춘다.
    private async readText(entry: GithubTreeEntry) {
        try {
            return decodeCode(await readBlob(this.client, this.repository, entry, maxCodeFileBytes));
        } catch (error) {
            if (error instanceof GithubError && error.status !== 404) {
                throw error;
            }
            return null;
        }
    }
}

function isPosition(value: unknown): value is CardPosition {
    const position = value as CardPosition | null;
    return typeof position === "object" && position !== null && Number.isFinite(position.x) && Number.isFinite(position.y);
}

/** 저장한 배치를 읽는다. 다른 버전이 저장했거나 깨진 값은 버리고, 그 파일은 기본 배치로 연다. */
export function parseCodeLayout(value: unknown): CanvasLayout | null {
    const layout = value as Partial<CanvasLayout> | null;
    if (typeof layout !== "object" || layout === null || typeof layout.positions !== "object" || layout.positions === null) {
        return null;
    }

    const positions = Object.fromEntries(Object.entries(layout.positions).filter(([, position]) => isPosition(position)));
    const viewport = layout.viewport;
    const validViewport = typeof viewport === "object" && viewport !== null
        && [viewport.zoom, viewport.scrollLeft, viewport.scrollTop].every(Number.isFinite);
    return { positions, viewport: validViewport ? viewport : null };
}

const layoutKey = (repositoryId: number, path: string) => `${layoutStoragePrefix}:${repositoryId}:${path}`;

export function readCodeLayout(repositoryId: number, path: string) {
    try {
        return parseCodeLayout(JSON.parse(window.localStorage.getItem(layoutKey(repositoryId, path)) ?? "null"));
    } catch {
        return null;
    }
}

export function writeCodeLayout(repositoryId: number, path: string, layout: CanvasLayout) {
    try {
        window.localStorage.setItem(layoutKey(repositoryId, path), JSON.stringify(layout));
    } catch {
        // Private mode or a full quota only loses the card positions.
    }
}
