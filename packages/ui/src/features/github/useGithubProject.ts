import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import { maxStoredImageBytes } from "@meldrift/board-data/image-file";
import type { BoardWorkspaceState } from "../board/BoardWorkspace";
import {
    GithubError,
    type GithubBranch,
    type GithubClient,
    type GithubRepository,
    type GithubUser,
} from "./github-api";
import {
    deleteGithubChange,
    listGithubChanges,
    moveGithubChanges,
    writeGithubChange,
    type GithubBranchKey,
    type GithubChange,
    type GithubOrigin,
} from "./github-changes";
import {
    commitDocuments,
    prepareCommit,
    type CommitMessage,
    type CommitPlan,
    type CommitResult,
    type RemovedImage,
} from "./github-commit";
import {
    createdChange,
    findTreeEntries,
    loadRepositoryTree,
    loadTreeDirectory,
    newMarkdownPath,
    openGithubDocument,
    readBlob,
    renamedMarkdownPath,
    type GithubRepositoryTree,
} from "./github-project";
import { disconnectGithubSession, resumeGithubClient, startGithubSession } from "./github-session";

type Session = { user: GithubUser; client: GithubClient };
type Location = { repository: GithubRepository; branch: string };
type BranchView = { tree: GithubRepositoryTree; changes: GithubChange[] };
type BranchContext = Session & Location & BranchView & { key: GithubBranchKey };
type Active = {
    path: string;
    origin: GithubOrigin | null;
    incompleteImport: boolean;
    initial: BoardSnapshot;
    checkpoint: BoardSnapshot | null;
};
type StoredLocation = { account: number; repository: number; branch: string };

const locationStorageKey = "meldrift:github-location";

function sameSnapshot(left: BoardSnapshot, right: BoardSnapshot) {
    return left.board === right.board
        && left.memos === right.memos
        && left.images === right.images
        && left.tables === right.tables
        && left.mermaids === right.mermaids
        && left.strokes === right.strokes;
}

function readStoredLocation(): StoredLocation | null {
    try {
        const value = JSON.parse(window.localStorage.getItem(locationStorageKey) ?? "null") as StoredLocation | null;
        return value && typeof value.repository === "number" && typeof value.branch === "string" ? value : null;
    } catch {
        return null;
    }
}

function writeStoredLocation(location: StoredLocation) {
    try {
        window.localStorage.setItem(locationStorageKey, JSON.stringify(location));
    } catch {
        // Private mode or a full quota only loses the remembered repository.
    }
}

// git ref 규칙 가운데 흔히 틀리는 것만 먼저 막는다. 나머지는 GitHub이 422로 거절한다.
function normalizeBranchName(value: string) {
    const name = value.trim();
    const invalid = !name
        || name.length > 200
        || /[\s~^:?*[\\\u0000-\u001f\u007f]/u.test(name)
        || name.startsWith("/") || name.endsWith("/") || name.endsWith(".") || name.endsWith(".lock")
        || name.includes("..") || name.includes("//") || name.includes("@{") || name === "@"
        || name.split("/").some((part) => part.startsWith("."));
    if (invalid) {
        throw new Error("Enter a valid branch name.");
    }
    return name;
}

export function useGithubProject(sessionEndpoint?: string) {
    const [session, setSession] = useState<Session | null>(null);
    const [expired, setExpired] = useState(false);
    const [repositories, setRepositories] = useState<GithubRepository[]>([]);
    const [location, setLocation] = useState<Location | null>(null);
    const [branches, setBranches] = useState<GithubBranch[]>([]);
    const [tree, setTree] = useState<GithubRepositoryTree | null>(null);
    const [changes, setChanges] = useState<GithubChange[]>([]);
    const [active, setActive] = useState<Active | null>(null);
    const [workspace, setWorkspace] = useState<BoardWorkspaceState | null>(null);
    const [canvasKey, setCanvasKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const running = useRef(false);
    const leavingForGithub = useRef(false);
    const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const workspaceRef = useRef<BoardWorkspaceState | null>(null);
    const loadingFolders = useRef(new Set<string>());
    const snapshot = workspace?.snapshot ?? active?.initial;
    const dirty = Boolean(active && snapshot && (!active.checkpoint || !sameSnapshot(snapshot, active.checkpoint)));
    const blocked = workspace?.blocked ?? false;
    const branchKey: GithubBranchKey | null = session && location
        ? { account: String(session.user.id), repository: String(location.repository.id), branch: location.branch }
        : null;

    function changeFor(path: string) {
        return changes.find((change) => change.path === path);
    }

    async function storeChange(key: GithubBranchKey, change: GithubChange, previousPath?: string) {
        await writeGithubChange(key, change, previousPath);
        setChanges((previous) => [
            ...previous.filter((item) => item.path !== change.path && item.path !== previousPath),
            change,
        ]);
    }

    async function removeChange(key: GithubBranchKey, path: string) {
        await deleteGithubChange(key, path);
        setChanges((previous) => previous.filter((item) => item.path !== path));
    }

    // 원격 문서는 처음 고칠 때 기록을 만든다. 기록이 있으면 새 보드로 덮는다.
    async function preserveActive() {
        if (!branchKey || !active || !snapshot || !dirty || blocked) {
            return;
        }
        const existing = changeFor(active.path);
        const change: GithubChange = {
            path: active.path,
            origin: existing ? existing.origin : active.origin,
            deleted: false,
            snapshot,
            incompleteImport: existing?.incompleteImport ?? active.incompleteImport,
            updatedAt: Date.now(),
        };
        await storeChange(branchKey, change);
        setActive((value) => value && value.path === change.path ? { ...value, checkpoint: snapshot } : value);
    }

    const preserve = useEffectEvent(async () => {
        if (!running.current) {
            await preserveActive();
        }
    });
    useEffect(() => {
        if (!dirty || blocked || busy) {
            return;
        }

        draftTimer.current = setTimeout(() => {
            void preserve().catch(() => setError("Local save failed. Commit your changes to keep them."));
        }, 150);
        return () => {
            if (draftTimer.current) {
                clearTimeout(draftTimer.current);
            }
        };
    }, [dirty, blocked, busy, snapshot, active]);

    const uncommitted = changes.length > 0;
    useEffect(() => {
        if (!dirty && !busy && !blocked && !uncommitted) {
            return;
        }

        const warn = (event: BeforeUnloadEvent) => {
            if (leavingForGithub.current) {
                return;
            }
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty, busy, blocked, uncommitted]);

    function report(cause: unknown) {
        if (cause instanceof GithubError && cause.status === 401) {
            setExpired(true);
        }
        setError(cause instanceof Error ? cause.message : "The GitHub operation could not be completed.");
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
            throw new Error("Connect to GitHub first.");
        }
        return session;
    }

    function requireBranch(): BranchContext {
        const current = requireSession();
        if (!location || !tree || !branchKey) {
            throw new Error("Choose a repository first.");
        }
        return { ...current, ...location, tree, changes, key: branchKey };
    }

    function ensureCommitted() {
        if (blocked) {
            throw new Error("Finish editing before changing files.");
        }
    }

    async function keepDraft() {
        ensureCommitted();
        await preserveActive();
    }

    async function showBranch(client: GithubClient, user: GithubUser, repository: GithubRepository, branch: string): Promise<BranchContext> {
        const key = { account: String(user.id), repository: String(repository.id), branch };
        const [nextTree, nextChanges] = await Promise.all([
            loadRepositoryTree(client, repository, branch),
            listGithubChanges(key),
        ]);
        loadingFolders.current.clear();
        setLocation({ repository, branch });
        setTree(nextTree);
        setChanges(nextChanges);
        writeStoredLocation({ account: user.id, repository: repository.id, branch });
        return { client, user, repository, branch, tree: nextTree, changes: nextChanges, key };
    }

    async function showRepository(client: GithubClient, user: GithubUser, repository: GithubRepository, preferredBranch?: string) {
        const list = await client.branches(repository);
        const branch = list.some((item) => item.name === preferredBranch) ? preferredBranch! : repository.defaultBranch;
        setBranches(list);
        await showBranch(client, user, repository, branch);
    }

    async function attach(client: GithubClient) {
        const user = await client.user();
        const list = await client.repositories();
        setSession({ user, client });
        setExpired(false);
        setRepositories(list);
        if (session?.user.id === user.id && location) {
            await showBranch(client, user, location.repository, location.branch);
            return;
        }

        activate(null);
        const stored = readStoredLocation();
        const remembered = stored?.account === user.id ? list.find((item) => item.id === stored.repository) : undefined;
        const repository = remembered ?? (list.length === 1 ? list[0] : undefined);
        if (repository) {
            await showRepository(client, user, repository, remembered ? stored?.branch : undefined);
        } else {
            setLocation(null);
            setTree(null);
            setChanges([]);
        }
    }

    const resumeOnLoad = useEffectEvent((endpoint: string) => {
        const url = new URL(window.location.href);
        const result = url.searchParams.get("github");
        if (result) {
            url.searchParams.delete("github");
            window.history.replaceState(window.history.state, "", url);
        }

        void run(async () => {
            const client = await resumeGithubClient(endpoint);
            if (client) {
                await attach(client);
            }
            if (result) {
                setError(result === "denied"
                    ? "GitHub connection cancelled."
                    : "GitHub could not be connected. Try connecting again.");
            }
        });
    });
    useEffect(() => {
        if (sessionEndpoint) {
            resumeOnLoad(sessionEndpoint);
        }
    }, [sessionEndpoint]);

    function connect() {
        if (!sessionEndpoint) {
            return;
        }
        void run(async () => {
            await keepDraft();
            const url = await startGithubSession(sessionEndpoint);
            leavingForGithub.current = true;
            try {
                window.location.assign(url);
            } catch (cause) {
                leavingForGithub.current = false;
                throw cause;
            }
        });
    }

    function disconnect() {
        return run(async () => {
            await keepDraft();
            if (sessionEndpoint) {
                await disconnectGithubSession(sessionEndpoint);
            }
            setSession(null);
            setExpired(false);
            setRepositories([]);
            setLocation(null);
            setBranches([]);
            setTree(null);
            setChanges([]);
            activate(null);
        });
    }

    function selectRepository(id: number) {
        return run(async () => {
            await keepDraft();
            const { client, user } = requireSession();
            const repository = repositories.find((item) => item.id === id);
            if (!repository) {
                throw new Error("Choose a repository first.");
            }
            activate(null);
            await showRepository(client, user, repository);
        });
    }

    function selectBranch(branch: string) {
        return run(async () => {
            await keepDraft();
            const { client, user } = requireSession();
            if (!location) {
                throw new Error("Choose a repository first.");
            }
            activate(null);
            await showBranch(client, user, location.repository, branch);
        });
    }

    function createBranch(value: string, moveChanges: boolean) {
        return run(async () => {
            await keepDraft();
            const { client, user, repository, key } = requireBranch();
            const name = normalizeBranchName(value);
            const head = await client.head(repository, key.branch);
            await client.createBranch(repository, name, head.commitSha);
            if (moveChanges && changes.length) {
                await moveGithubChanges(key, { ...key, branch: name }, changes);
            }
            setBranches(await client.branches(repository));
            const reopen = moveChanges ? active?.path : undefined;
            activate(null);
            const context = await showBranch(client, user, repository, name);
            if (reopen) {
                await openPath(context, reopen);
            }
            setNotice(`Switched to ${name}`);
        });
    }

    function refresh() {
        return run(async () => {
            await keepDraft();
            const { client, user, repository, branch } = requireBranch();
            setBranches(await client.branches(repository));
            await showBranch(client, user, repository, branch);
        });
    }

    function expandFolder(directory: string) {
        if (!session || !location || !tree || tree.complete || tree.loadedDirectories.has(directory)
            || loadingFolders.current.has(directory)) {
            return;
        }

        loadingFolders.current.add(directory);
        void loadTreeDirectory(session.client, location.repository, tree, directory)
            .then((next) => {
                setTree((current) => {
                    if (current?.head.commitSha !== next.head.commitSha) {
                        return current;
                    }
                    const entries = new Map([...current.entries, ...next.entries]);
                    return { ...current, entries, loadedDirectories: new Set([...current.loadedDirectories, directory]) };
                });
            })
            .catch(report)
            .finally(() => {
                loadingFolders.current.delete(directory);
            });
    }

    async function openPath({ client, repository, tree: current, changes: records }: BranchContext, path: string) {
        const local = records.find((change) => change.path === path);
        if (local && !local.deleted && local.snapshot) {
            activate({
                path,
                origin: local.origin,
                incompleteImport: local.incompleteImport,
                initial: local.snapshot,
                checkpoint: local.snapshot,
            });
            const remote = local.origin ? (await findTreeEntries(client, repository, current, [local.origin.path])).get(local.origin.path) : null;
            if (local.origin && remote?.sha !== local.origin.markdownSha) {
                setNotice("The file changed on GitHub. Your local changes will be checked for conflicts when you commit.");
            } else {
                setNotice("Local changes restored");
            }
            return;
        }

        const opened = await openGithubDocument(client, repository, current, path);
        activate({
            path,
            origin: opened.origin,
            incompleteImport: opened.incompleteImport,
            initial: opened.snapshot,
            checkpoint: opened.snapshot,
        });
        if (opened.incompleteImport) {
            setNotice("Some Markdown could not be imported. This document cannot be committed.");
        } else if (opened.canvasReplaced) {
            setNotice("The Markdown changed outside Meldrift, so the canvas was rebuilt.");
        }
    }

    function openDocument(path: string) {
        if (active?.path === path) {
            return Promise.resolve(false);
        }
        return run(async () => {
            await keepDraft();
            await openPath(requireBranch(), path);
        });
    }

    function createMarkdown(directory: string, name: string) {
        return run(async () => {
            await keepDraft();
            const { tree: current, key } = requireBranch();
            const path = newMarkdownPath(directory, name, current.entries.keys(), changes);
            const deleted = changes.find((change) => change.deleted && change.path === path);
            const change = createdChange(path, deleted);
            await storeChange(key, change);
            activate({ path, origin: change.origin, incompleteImport: false, initial: change.snapshot!, checkpoint: change.snapshot });
        });
    }

    // 삭제나 이름 바꾸기만 해도 diff와 이미지 삭제 후보를 계산하도록 원격 원문을 받아 기록을 만든다.
    // 열린 문서는 아직 상태에 반영되지 않았을 수 있는 최신 보드를 쓴다.
    async function recordFor(path: string): Promise<GithubChange> {
        const openSnapshot = active?.path === path ? snapshot ?? active.initial : null;
        const local = changeFor(path);
        if (local) {
            return openSnapshot && !local.deleted ? { ...local, snapshot: openSnapshot } : local;
        }
        const { client, repository, tree: current } = requireBranch();
        const opened = openSnapshot && active?.origin
            ? { origin: active.origin, snapshot: openSnapshot, incompleteImport: active.incompleteImport }
            : await openGithubDocument(client, repository, current, path);
        return {
            path,
            origin: opened.origin,
            deleted: false,
            snapshot: opened.snapshot,
            incompleteImport: opened.incompleteImport,
            updatedAt: Date.now(),
        };
    }

    function deleteFile(path: string) {
        return run(async () => {
            await keepDraft();
            const { key } = requireBranch();
            const change = await recordFor(path);
            if (!change.origin) {
                await removeChange(key, path);
            } else {
                const deleted = { ...change, path: change.origin.path, deleted: true, snapshot: null, updatedAt: Date.now() };
                await storeChange(key, deleted, path);
            }
            if (active?.path === path) {
                activate(null);
            }
        });
    }

    function renameFile(path: string, name: string) {
        return run(async () => {
            await keepDraft();
            const { tree: current, key } = requireBranch();
            const change = await recordFor(path);
            const nextPath = renamedMarkdownPath(change, name, current.entries.keys(), changes);
            if (nextPath === path) {
                return;
            }
            await storeChange(key, { ...change, path: nextPath, updatedAt: Date.now() }, path);
            if (active?.path === path) {
                setActive({ ...active, path: nextPath });
            }
        });
    }

    function discardChange(path: string) {
        return run(async () => {
            await keepDraft();
            const { key } = requireBranch();
            const change = changeFor(path);
            if (!change) {
                return;
            }
            await removeChange(key, path);
            if (active?.path === path) {
                activate(null);
                if (change.origin && !change.deleted) {
                    const context = requireBranch();
                    await openPath({ ...context, changes: context.changes.filter((item) => item.path !== path) }, change.origin.path);
                }
            }
        });
    }

    function readImage(image: RemovedImage) {
        const { client, repository } = requireBranch();
        return readBlob(client, repository, image, maxStoredImageBytes);
    }

    async function loadCommitPlan(): Promise<CommitPlan | null> {
        let plan: CommitPlan | null = null;
        const prepared = await run(async () => {
            await keepDraft();
            const { client, repository, tree: current, key } = requireBranch();
            plan = await prepareCommit(client, repository, current, await listGithubChanges(key));
            if (!plan.documents.length) {
                setNotice("Nothing to commit");
            }
        });
        return prepared ? plan : null;
    }

    function commit(
        plan: CommitPlan,
        selected: ReadonlySet<string>,
        removedImages: ReadonlySet<string>,
        message: CommitMessage,
        newBranch?: string,
    ): Promise<CommitResult | null> {
        let result: CommitResult | null = null;
        return run(async () => {
            await keepDraft();
            const { client, user, repository, key } = requireBranch();
            const documents = plan.documents.filter((document) => selected.has(document.path) && !document.blocked);
            if (!documents.length) {
                throw new Error("Choose at least one document to commit.");
            }

            let target = key;
            if (newBranch !== undefined) {
                const name = normalizeBranchName(newBranch);
                const head = await client.head(repository, key.branch);
                await client.createBranch(repository, name, head.commitSha);
                target = { ...key, branch: name };
            }

            const committed = await commitDocuments(client, repository, target.branch, documents, removedImages, message);
            result = committed;
            for (const path of committed.committed) {
                await deleteGithubChange(key, path);
            }
            if (target.branch !== key.branch) {
                const remaining = (await listGithubChanges(key)).filter((change) => !committed.committed.includes(change.path));
                await moveGithubChanges(key, target, remaining);
                setBranches(await client.branches(repository));
            }

            const reopen = active && committed.committed.includes(active.path) ? active.path : null;
            if (reopen) {
                activate(null);
            }
            const context = await showBranch(client, user, repository, target.branch);
            if (reopen) {
                await openPath(context, reopen);
            }
            setNotice(committed.conflicts.length
                ? `Committed ${committed.committed.length} file(s). ${committed.conflicts.length} file(s) changed on GitHub and were not committed.`
                : `Committed to ${target.branch}`);
        }).then((ok) => ok ? result : null);
    }

    return {
        session,
        expired,
        repositories,
        location,
        branches,
        tree,
        changes,
        active,
        canvasKey,
        updateWorkspace,
        blocked,
        busy,
        error,
        notice,
        dismissMessage,
        dirty,
        connect,
        disconnect,
        selectRepository,
        selectBranch,
        createBranch,
        refresh,
        expandFolder,
        openDocument,
        createMarkdown,
        deleteFile,
        renameFile,
        discardChange,
        readImage,
        loadCommitPlan,
        commit,
    };
}
