import type { BoardSnapshot } from "@meldrift/board-data/board-state";

export type DriveDraft = {
    snapshot: BoardSnapshot;
    markdownRevision: string;
    canvasRevision: string | null;
    incompleteImport?: boolean;
    attempt?: { markdownDigest: string; canvasDigest?: string; removedAssetIds?: string[] };
};

let database: Promise<IDBDatabase> | undefined;

function draftsDatabase() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("meldrift-drive-explorer", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("drafts");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    }).catch((error) => {
        database = undefined;
        throw error;
    });
    return database;
}

async function withDraft<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await draftsDatabase();
    return new Promise<T>((resolve, reject) => {
        const transaction = db.transaction("drafts", mode);
        const request = action(transaction.objectStore("drafts"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error ?? new Error("The local Drive draft could not be saved."));
    });
}

export const readDriveDraft = (account: string, file: string): Promise<DriveDraft | undefined> =>
    withDraft("readonly", (store) => store.get([account, file]));
export const writeDriveDraft = (account: string, file: string, draft: DriveDraft) =>
    withDraft("readwrite", (store) => store.put(draft, [account, file]));
export const clearDriveDraft = (account: string, file: string) =>
    withDraft("readwrite", (store) => store.delete([account, file]));
