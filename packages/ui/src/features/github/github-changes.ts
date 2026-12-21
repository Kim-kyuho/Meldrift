import type { MarkdownSource } from "@meldrift/board-data/board-markdown";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import type { SupportedImageMimeType } from "@meldrift/board-data/image-file";

/** 기록을 처음 만들 때의 원격 문서. diff 기준, 충돌 확인, 원문 보존, 이미지 삭제 후보 계산에 쓴다. */
export type GithubOrigin = {
    path: string;
    commitSha: string;
    markdownSha: string;
    canvasSha: string | null;
    markdown: string;
    source: MarkdownSource;
    imageLinks: Record<string, string>;
};

/** 코드 파일 기록을 처음 만들 때의 원격 파일. diff 기준과 충돌 확인에 쓴다. */
export type GithubCodeOrigin = {
    path: string;
    commitSha: string;
    sha: string;
    text: string;
};

/** 올린 md의 원문. 원격 원문이 없는 새 파일도 고치지 않은 섹션과 저장소 이미지 링크를 그대로 쓴다. */
export type GithubUploadedMarkdown = Pick<GithubOrigin, "source" | "imageLinks">;

/**
 * 커밋 전의 로컬 변경 기록. origin이 null이면 새 파일이고, 삭제면 path는 원래 경로다.
 * md 기록은 코드 파일을 다루기 전에 저장한 것도 있어 kind가 없을 수 있다.
 */
export type GithubMarkdownChange = {
    kind?: "markdown";
    path: string;
    origin: GithubOrigin | null;
    deleted: boolean;
    snapshot: BoardSnapshot | null;
    incompleteImport: boolean;
    uploaded?: GithubUploadedMarkdown;
    updatedAt: number;
};

export type GithubCodeChange = {
    kind: "code";
    path: string;
    origin: GithubCodeOrigin | null;
    deleted: boolean;
    text: string | null;
    updatedAt: number;
};

/** 올린 이미지. 저장소의 이미지는 보기만 하므로 새 파일 기록만 있다. */
export type GithubImageChange = {
    kind: "image";
    path: string;
    origin: null;
    deleted: false;
    data: Uint8Array;
    mimeType: SupportedImageMimeType;
    updatedAt: number;
};

export type GithubChange = GithubMarkdownChange | GithubCodeChange | GithubImageChange;

export type GithubChangeKind = "A" | "M" | "R" | "D";

export type GithubBranchKey = { account: string; repository: string; branch: string };

const changesStore = "changes";
const blobsStore = "blobs";
let database: Promise<IDBDatabase> | undefined;

export function changeKind(change: GithubChange): GithubChangeKind {
    if (change.deleted) {
        return "D";
    }
    if (!change.origin) {
        return "A";
    }
    return change.origin.path === change.path ? "M" : "R";
}

function changesDatabase() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("meldrift-github-explorer", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(changesStore);
            request.result.createObjectStore(blobsStore);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    }).catch((error) => {
        database = undefined;
        throw error;
    });
    return database;
}

async function withStore<T>(name: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void) {
    const db = await changesDatabase();
    return new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(name, mode);
        const request = action(transaction.objectStore(name));
        transaction.oncomplete = () => resolve(request ? request.result : undefined as T);
        transaction.onabort = () => reject(transaction.error ?? new Error("The local GitHub changes could not be saved."));
    });
}

const changeKey = ({ account, repository, branch }: GithubBranchKey, path: string) => [account, repository, branch, path];

// IndexedDB 키 순서에서 배열은 문자열보다 뒤에 오므로 [a, r, b, []]가 그 브랜치의 모든 경로보다 크다.
const branchRange = ({ account, repository, branch }: GithubBranchKey) => {
    return IDBKeyRange.bound([account, repository, branch], [account, repository, branch, []]);
};

export function listGithubChanges(key: GithubBranchKey) {
    return withStore<GithubChange[]>(changesStore, "readonly", (store) => store.getAll(branchRange(key)));
}

export function readGithubChange(key: GithubBranchKey, path: string) {
    return withStore<GithubChange | undefined>(changesStore, "readonly", (store) => store.get(changeKey(key, path)));
}

export function writeGithubChange(key: GithubBranchKey, change: GithubChange, previousPath?: string) {
    return withStore(changesStore, "readwrite", (store) => {
        if (previousPath && previousPath !== change.path) {
            store.delete(changeKey(key, previousPath));
        }
        return store.put(change, changeKey(key, change.path));
    });
}

export function deleteGithubChange(key: GithubBranchKey, path: string) {
    return withStore(changesStore, "readwrite", (store) => store.delete(changeKey(key, path)));
}

/** 새 브랜치는 같은 head에서 시작하므로 기록을 그대로 옮겨도 맞다. */
export function moveGithubChanges(from: GithubBranchKey, to: GithubBranchKey, changes: GithubChange[]) {
    return withStore(changesStore, "readwrite", (store) => {
        for (const change of changes) {
            store.put(change, changeKey(to, change.path));
            store.delete(changeKey(from, change.path));
        }
    });
}

export function readCachedBlob(sha: string) {
    return withStore<Uint8Array | undefined>(blobsStore, "readonly", (store) => store.get(sha));
}

export function writeCachedBlob(sha: string, bytes: Uint8Array) {
    return withStore(blobsStore, "readwrite", (store) => store.put(bytes, sha));
}
