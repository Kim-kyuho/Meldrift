import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import type { BoardDatabaseClient } from "@meldrift/board-data/browser-db/client";
import type { BoardWorkspaceState } from "../board/BoardWorkspace";
import { createDriveClient, DriveError, driveFolderMimeType, type DriveClient, type DriveFile } from "./drive-api";
import { loadDriveIdentity, requestDriveToken } from "./drive-auth";
import { disconnectDriveSession, resumeDriveClient, startDriveSession } from "./drive-session";
import { clearDriveDraft, readDriveDraft, writeDriveDraft, type DriveDraft } from "./drive-drafts";
import {
    createDriveEntry, listDriveChildren, moveDriveEntry, normalizeDriveName, openDriveDocument, openDriveWorkspace,
    restoreDriveCanvas, saveDriveDocument, sortDriveFiles, uploadDriveMarkdown, type DriveWorkspace, type OpenDriveDocument,
} from "./drive-project";

type Codec = Pick<BoardDatabaseClient, "encode" | "decode">;
type Session = { id: string; name?: string; client: DriveClient; storage: DriveWorkspace };
type Active = OpenDriveDocument & { initial: BoardSnapshot; checkpoint: BoardSnapshot | null };

function sameSnapshot(left: BoardSnapshot, right: BoardSnapshot) {
    return left.board === right.board
        && left.memos === right.memos
        && left.images === right.images
        && left.tables === right.tables
        && left.mermaids === right.mermaids
        && left.strokes === right.strokes;
}

export function useDriveProject(clientId: string | undefined, codec: Codec, sessionEndpoint?: string) {
    const [identityReady, setIdentityReady] = useState(false);
    const [session, setSession] = useState<Session | null>(null);
    const [expired, setExpired] = useState(false);
    const [children, setChildren] = useState(() => new Map<string, DriveFile[]>());
    const [folderId, setFolderId] = useState("");
    const [active, setActive] = useState<Active | null>(null);
    const [workspace, setWorkspace] = useState<BoardWorkspaceState | null>(null);
    const [canvasKey, setCanvasKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const running = useRef(false);
    const loadingFolders = useRef(new Set<string>());
    const sessionRef = useRef<Session | null>(null);
    const accountEpoch = useRef(0);
    const leavingForDrive = useRef(false);
    const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const workspaceRef = useRef<BoardWorkspaceState | null>(null);
    const snapshot = workspace?.snapshot ?? active?.initial;
    const dirty = Boolean(active && snapshot && (!active.checkpoint || !sameSnapshot(snapshot, active.checkpoint)));
    const blocked = workspace?.blocked ?? false;

    useEffect(() => {
        if (!clientId || sessionEndpoint) {
            return;
        }

        let live = true;
        void loadDriveIdentity()
            .then(() => {
                if (live) {
                    setIdentityReady(true);
                }
            })
            .catch((cause: Error) => {
                if (live) {
                    setError(cause.message);
                }
            });
        return () => {
            live = false;
        };
    }, [clientId, sessionEndpoint]);

    const preserve = useEffectEvent(async () => {
        if (session && active && snapshot && dirty && !blocked && !running.current) {
            await writeDriveDraft(session.id, active.file.id, { ...active.draft, snapshot });
        }
    });
    useEffect(() => {
        if (!dirty || blocked || busy) {
            return;
        }

        draftTimer.current = setTimeout(() => {
            void preserve().catch(() => setError("The local draft could not be saved."));
        }, 150);
        return () => {
            if (draftTimer.current) {
                clearTimeout(draftTimer.current);
            }
        };
    }, [dirty, blocked, busy, snapshot, active]);

    useEffect(() => {
        if (!dirty && !busy && !blocked) {
            return;
        }

        const warn = (event: BeforeUnloadEvent) => {
            if (leavingForDrive.current) {
                return;
            }
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty, busy, blocked]);

    function report(cause: unknown) {
        if (cause instanceof DriveError && cause.status === 401) {
            setExpired(true);
        }
        setError(cause instanceof Error ? cause.message : "The Google Drive operation could not be completed.");
    }

    function dismissMessage() {
        setError("");
        setNotice("");
    }

    function run(task: () => Promise<void>) {
        if (running.current) {
            return Promise.resolve(false);
        }
        if (draftTimer.current) {
            clearTimeout(draftTimer.current);
        }

        running.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        return task()
            .then(
                () => true,
                (cause: unknown) => {
                    report(cause);
                    return false;
                },
            )
            .finally(() => {
                running.current = false;
                setBusy(false);
            });
    }

    // 캔버스 내용이 바뀌면 지난 작업 알림을 지워 Local changes가 보이게 한다.
    const updateWorkspace = useCallback((next: BoardWorkspaceState) => {
        const previous = workspaceRef.current;
        workspaceRef.current = next;
        if (previous && !sameSnapshot(previous.snapshot, next.snapshot)) {
            setNotice("");
        }
        setWorkspace(next);
    }, []);

    function activate(next: Active | null) {
        setActive(next);
        workspaceRef.current = null;
        setWorkspace(null);
        setCanvasKey((key) => key + 1);
    }

    function requireSession() {
        if (!session || expired) {
            throw new Error("Connect to Google Drive first.");
        }
        return session;
    }

    function ensureCommitted() {
        if (blocked) {
            throw new Error("Finish editing before opening or saving a document.");
        }
    }

    async function keepDraft() {
        ensureCommitted();
        if (session && active && snapshot && dirty) {
            await writeDriveDraft(session.id, active.file.id, { ...active.draft, snapshot });
        }
    }

    async function readFolder(current: Session, id: string) {
        const files = await listDriveChildren(current.client, id);
        if (sessionRef.current === current) {
            setChildren((previous) => new Map(previous).set(id, files));
        }
    }

    async function attach(client: DriveClient) {
        const account = await client.account();
        const sameAccount = session?.id === account.permissionId;
        const storage = sameAccount ? session.storage : await openDriveWorkspace(client);
        const next = { id: account.permissionId, name: account.displayName, client, storage };
        const rootFiles = await listDriveChildren(client, storage.root.id);
        accountEpoch.current += 1;
        sessionRef.current = next;
        setSession(next);
        setExpired(false);

        if (!sameAccount) {
            activate(null);
            setChildren(new Map([[storage.root.id, rootFiles]]));
            setFolderId(storage.root.id);
        } else {
            setChildren((previous) => new Map(previous).set(storage.root.id, rootFiles));
        }
    }

    const resumeOnLoad = useEffectEvent((endpoint: string) => {
        const url = new URL(window.location.href);
        const result = url.searchParams.get("drive");
        if (result) {
            url.searchParams.delete("drive");
            window.history.replaceState(window.history.state, "", url);
        }

        void run(async () => {
            const client = await resumeDriveClient(endpoint);
            if (client) {
                await attach(client);
            }
            if (result) {
                setError(result === "denied"
                    ? "Google Drive connection cancelled."
                    : "Google Drive could not be connected. Try connecting again.");
            }
        });
    });
    useEffect(() => {
        if (sessionEndpoint) {
            resumeOnLoad(sessionEndpoint);
        }
    }, [sessionEndpoint]);

    function connect() {
        if (sessionEndpoint) {
            void run(async () => {
                await keepDraft();
                const url = await startDriveSession(sessionEndpoint);
                leavingForDrive.current = true;
                try {
                    window.location.assign(url);
                } catch (error) {
                    leavingForDrive.current = false;
                    throw error;
                }
            });
        } else if (clientId && identityReady) {
            void run(async () => {
                ensureCommitted();
                const pendingToken = requestDriveToken(clientId);
                const [token] = await Promise.all([pendingToken, keepDraft()]);
                await attach(createDriveClient(token));
            });
        }
    }

    function disconnect() {
        return run(async () => {
            await keepDraft();
            if (sessionEndpoint) {
                await disconnectDriveSession(sessionEndpoint);
            }
            accountEpoch.current += 1;
            sessionRef.current = null;
            setSession(null);
            setExpired(false);
            setChildren(new Map());
            activate(null);
        });
    }

    function expandFolder(id: string) {
        if (!session || expired || children.has(id) || loadingFolders.current.has(id)) {
            return;
        }

        const epoch = accountEpoch.current;
        loadingFolders.current.add(id);
        void readFolder(session, id)
            .catch((cause) => {
                if (epoch === accountEpoch.current) {
                    report(cause);
                }
            })
            .finally(() => {
                loadingFolders.current.delete(id);
            });
    }

    async function openFile(current: Session, file: DriveFile, reload: boolean) {
        const local = reload ? undefined : await readDriveDraft(current.id, file.id);
        if (local) {
            const fresh = await current.client.get(file.id);
            if (fresh.trashed) {
                throw new Error("This Markdown file is in Google Drive Trash.");
            }
            activate({ file: fresh, draft: local, initial: local.snapshot, checkpoint: null });
            setNotice("Local draft restored");
            return;
        }

        const opened = await openDriveDocument(current.client, current.storage, codec, file);
        if (reload) {
            await clearDriveDraft(current.id, file.id);
        }
        activate({ ...opened, initial: opened.draft.snapshot, checkpoint: opened.draft.snapshot });
        if (opened.previousCanvas) {
            setNotice("The Markdown changed on Drive. The previous canvas was not loaded.");
        }
        if (opened.draft.incompleteImport) {
            setNotice("Some Markdown could not be imported. Original saving is disabled.");
        }
    }

    function openDocument(file: DriveFile, reload = false) {
        if (!reload && active?.file.id === file.id) {
            return Promise.resolve(false);
        }

        return run(async () => {
            ensureCommitted();
            if (!reload) {
                await keepDraft();
            }
            await openFile(requireSession(), file, reload);
        });
    }

    function create(name: string, markdown: boolean) {
        return run(async () => {
            await keepDraft();
            const current = requireSession();
            const created = await createDriveEntry(current.client, folderId, name, markdown);
            await readFolder(current, folderId);
            if (markdown) {
                await openFile(current, created, false);
            }
        });
    }

    function uploadMarkdownFiles(files: File[]) {
        if (!files.length) {
            return Promise.resolve(false);
        }

        return run(async () => {
            await keepDraft();
            const current = requireSession();
            const uploaded: DriveFile[] = [];
            try {
                for (const file of files) {
                    uploaded.push(await uploadDriveMarkdown(current.client, folderId, file));
                }
            } finally {
                if (uploaded.length > 0) {
                    await readFolder(current, folderId).catch(() => {});
                }
            }

            if (uploaded.length === 1) {
                await openFile(current, uploaded[0], false);
            } else if (uploaded.length > 1) {
                setNotice(`Uploaded ${uploaded.length} Markdown files`);
            }
        });
    }

    function rename(id: string, name: string) {
        return run(async () => {
            await keepDraft();
            const current = requireSession();
            const fresh = await current.client.get(id);
            const isRoot = id === current.storage.root.id;
            const isFolder = fresh.mimeType === driveFolderMimeType;
            const allowedRole = isRoot
                ? fresh.appProperties?.meldriftRole === "workspace"
                : !fresh.appProperties?.meldriftRole;
            const renamable = allowedRole
                && !fresh.trashed
                && fresh.capabilities?.canRename === true
                && (isFolder || active?.file.id === id);
            if (!renamable) {
                throw new Error("This item cannot be renamed.");
            }

            const nextName = normalizeDriveName(name, !isFolder);
            if (nextName === fresh.name) {
                if (isRoot && fresh.name !== current.storage.root.name) {
                    const updated = { ...current, storage: { ...current.storage, root: fresh } };
                    sessionRef.current = updated;
                    setSession(updated);
                }
                return;
            }

            const renamed = await current.client.metadata(id, { name: nextName });
            if (isRoot) {
                const updated = { ...current, storage: { ...current.storage, root: renamed } };
                sessionRef.current = updated;
                setSession(updated);
                return;
            }
            if (active?.file.id === id) {
                setActive({ ...active, file: renamed });
            }
            if (renamed.parents?.[0]) {
                await readFolder(current, renamed.parents[0]);
            }
        });
    }

    function trash(id: string) {
        return run(async () => {
            if (active?.file.id !== id) {
                return;
            }

            ensureCommitted();
            const current = requireSession();
            const fresh = await current.client.get(active.file.id);
            if (fresh.capabilities?.canTrash !== true) {
                throw new Error("This file cannot be moved to Trash.");
            }
            if (!fresh.trashed) {
                await current.client.metadata(fresh.id, { trashed: true });
            }

            activate(null);
            setChildren((previous) => new Map([...previous].map(([parent, files]) => {
                return [parent, files.filter((file) => file.id !== fresh.id)];
            })));
            await clearDriveDraft(current.id, fresh.id);
            setNotice("Moved to Google Drive Trash");
        });
    }

    function move(id: string, parentId: string) {
        return run(async () => {
            await keepDraft();
            const current = requireSession();
            const moved = await moveDriveEntry(current.client, current.storage, codec, id, parentId);
            if (active?.file.id === id) {
                setActive({ ...active, file: moved });
            }

            setChildren((previous) => {
                const updated = new Map([...previous].map(([parent, files]) => {
                    return [parent, files.filter((file) => file.id !== id)];
                }));
                const siblings = updated.get(parentId) ?? [];
                updated.set(parentId, sortDriveFiles([...siblings, moved]));
                return updated;
            });
            await readFolder(current, parentId);
        });
    }

    function trashFolder(id: string) {
        return run(async () => {
            await keepDraft();
            const current = requireSession();
            const root = current.storage.root.id;
            const fresh = await current.client.get(id);
            const trashable = id !== root
                && fresh.mimeType === driveFolderMimeType
                && !fresh.appProperties?.meldriftRole
                && fresh.capabilities?.canTrash === true;
            if (!trashable) {
                throw new Error("This folder cannot be moved to Trash.");
            }
            if (!fresh.trashed) {
                await current.client.metadata(id, { trashed: true });
            }

            const removed = new Set([id]);
            for (const parent of removed) {
                for (const file of children.get(parent) ?? []) {
                    removed.add(file.id);
                }
            }

            const activeRemoved = active
                && (removed.has(active.file.id) || active.file.parents?.some((parent) => removed.has(parent)));
            if (activeRemoved) {
                activate(null);
            }
            setChildren((previous) => new Map([...previous]
                .filter(([parent]) => !removed.has(parent))
                .map(([parent, files]) => [parent, files.filter((file) => !removed.has(file.id))])));

            const parent = fresh.parents?.[0];
            setFolderId(parent && children.has(parent) && !removed.has(parent) ? parent : root);
            setNotice("Moved to Google Drive Trash");
        });
    }

    function save(canvasOnly = false) {
        return run(async () => {
            if (!active || !snapshot) {
                return;
            }

            ensureCommitted();
            const current = requireSession();
            const draft = { ...active.draft, snapshot };
            const checkpoint = async (updated: DriveDraft) => {
                await writeDriveDraft(current.id, active.file.id, updated);
                setActive((value) => value && { ...value, draft: updated });
            };
            await checkpoint(draft);

            const saved = await saveDriveDocument(current.client, current.storage, codec, active.file, draft, checkpoint, canvasOnly);
            await clearDriveDraft(current.id, active.file.id);
            setActive({ ...active, previousCanvas: undefined, draft: saved, checkpoint: snapshot });
            setNotice(canvasOnly ? "Canvas saved to Google Drive" : "Saved to Google Drive");
        });
    }

    function restorePreviousCanvas() {
        return run(async () => {
            if (!active?.previousCanvas) {
                return;
            }

            await keepDraft();
            const { id, client } = requireSession();
            const restored = await restoreDriveCanvas(client, codec, active.file, active.previousCanvas);
            await writeDriveDraft(id, active.file.id, { ...active.draft, snapshot: restored });
            activate({ ...active, draft: { ...active.draft, snapshot: restored }, initial: restored, checkpoint: null });
        });
    }

    function refresh() {
        return run(async () => {
            const current = requireSession();
            if (folderId === current.storage.root.id) {
                const freshRoot = await current.client.get(current.storage.root.id);
                if (!freshRoot.trashed && freshRoot.name !== current.storage.root.name) {
                    const updated = { ...current, storage: { ...current.storage, root: freshRoot } };
                    sessionRef.current = updated;
                    setSession(updated);
                    await readFolder(updated, folderId);
                    return;
                }
            }
            await readFolder(current, folderId);
        });
    }

    function download() {
        return run(async () => {
            if (!active || !snapshot) {
                return;
            }

            ensureCommitted();
            const bytes = await codec.encode(snapshot);
            const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.sqlite3" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = `${active.file.name}.sqlite`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
    }

    return {
        session,
        children,
        folderId,
        setFolderId,
        expandFolder,
        active,
        canvasKey,
        updateWorkspace,
        blocked,
        busy,
        error,
        notice,
        dismissMessage,
        dirty,
        expired,
        identityReady,
        connect,
        disconnect,
        refresh,
        openDocument,
        create,
        uploadMarkdownFiles,
        rename,
        move,
        trash,
        trashFolder,
        save,
        restorePreviousCanvas,
        download,
    };
}
