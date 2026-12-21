"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
    ArrowLeft, CloudOff, FilePlus2, FileUp, Folder, GitCommitHorizontal, PanelLeftClose, Pencil, RefreshCw, Trash2, Undo2,
} from "lucide-react";
import ExplorerDialog from "../explorer/ExplorerDialog";
import ExplorerTree, { type ExplorerTreeEntry } from "../explorer/ExplorerTree";
import ExplorerWorkspace from "../explorer/ExplorerWorkspace";
import { explorerActionTone as tone, explorerIconButton } from "../explorer/explorer-action-style";
import type { GithubTreeEntry } from "./github-api";
import { changeKind, type GithubChange } from "./github-changes";
import type { CommitConflict, CommitPlan } from "./github-commit";
import { baseName, directoryOf, imageMimeTypeFor, isCodePath, isInternalPath, isMarkdownPath } from "./github-paths";
import type { GithubRepositoryTree } from "./github-project";
import GithubBranchMenu from "./GithubBranchMenu";
import GithubCodeWorkspace from "./GithubCodeWorkspace";
import GithubCommitDialog, { type CommitSelection } from "./GithubCommitDialog";
import GithubImageView from "./GithubImageView";
import { useGithubProject } from "./useGithubProject";

type GithubExplorerProps = {
    homeHref: string;
    sessionEndpoint?: string;
    appSlug?: string;
    /** 코드 캔버스의 tree-sitter wasm을 받을 경로. 앱의 public/code-engine에 복사해 둔다. */
    codeAssetsPath?: string;
};

type GithubTreeFile = { path: string; change: GithubChange | null };
type TreeEntry = ExplorerTreeEntry<GithubTreeFile>;
type PathAction = "rename" | "delete" | "discard";
type Prompt = { action: "file" | "branch" } | { action: PathAction; path: string };

const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 text-sm font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40";
const connectButton = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-sm font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";
const iconButton = `${explorerIconButton} ${tone.sky}`;
const smallIconButton = "grid size-7 shrink-0 place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-40";
const overlaySidebar = "absolute inset-y-0 left-0 z-10 flex w-[min(17rem,82vw)] shrink-0 flex-col border-r border-neutral-200 bg-white shadow-md md:relative md:w-64 md:shadow-none";
const fullSidebar = "flex h-full w-full shrink-0 flex-col border-r border-neutral-200 bg-white md:w-64";
const floatingMessageMs = 3500;
const floatingMessage = "pointer-events-none absolute left-1/2 top-20 z-20 max-w-[calc(100%-2rem)] -translate-x-1/2 wrap-break-word rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm shadow-sm";
const prompts: Record<Prompt["action"], string> = {
    file: "New file",
    branch: "New branch",
    rename: "Rename",
    delete: "Delete",
    discard: "Discard changes",
};
const statusTitles = {
    A: "Added",
    M: "Modified",
    R: "Renamed",
    D: "Deleted",
};

function compareEntries(entries: Map<string, TreeEntry>) {
    return (left: string, right: string) => {
        const leftFolder = entries.get(left)?.kind === "directory" ? 0 : 1;
        const rightFolder = entries.get(right)?.kind === "directory" ? 0 : 1;
        return leftFolder - rightFolder || baseName(left).localeCompare(baseName(right), undefined, { numeric: true });
    };
}

// 바이너리 가운데 열 수 있는 것은 이미지뿐이다(보기만).
function documentKindOf(path: string) {
    if (isMarkdownPath(path)) {
        return "markdown";
    }
    if (imageMimeTypeFor(path)) {
        return "image";
    }
    return isCodePath(path) ? "code" : null;
}

function fileEntry(path: string, remote: GithubTreeEntry | null, change: GithubChange | null): TreeEntry {
    const kind = change ? changeKind(change) : undefined;
    const title = kind === "R" && change?.origin ? `${path} (renamed from ${change.origin.path})` : kind ? `${path} (${statusTitles[kind]})` : path;
    const status = { badge: kind, deleted: kind === "D", muted: isInternalPath(path), title };
    const regularFile = !remote || (remote.type === "blob" && remote.mode !== "120000");
    const documentKind = documentKindOf(path);
    if (!documentKind || isInternalPath(path) || !regularFile) {
        return { name: baseName(path), path, kind: "file", status };
    }
    return { name: baseName(path), path, kind: documentKind, file: { path, change }, status };
}

/** 원격 트리에 로컬 변경 기록을 겹친다. 이름을 바꾼 파일은 원래 자리에서 빼고, 삭제한 파일은 취소선으로 남긴다. */
function makeGithubTree(rootName: string, tree: GithubRepositoryTree | null, changes: GithubChange[]) {
    const entries = new Map<string, TreeEntry>();
    const children = new Map<string, string[]>();
    const listFor = (path: string) => {
        let list = children.get(path);
        if (!list) {
            list = [];
            children.set(path, list);
        }
        return list;
    };
    const ensureDirectory = (path: string) => {
        if (!path || entries.has(path)) {
            return;
        }
        entries.set(path, {
            name: baseName(path),
            path,
            kind: "directory",
            children: listFor(path),
            status: isInternalPath(path) ? { muted: true } : undefined,
        });
        ensureDirectory(directoryOf(path));
        listFor(directoryOf(path)).push(path);
    };
    const addFile = (entry: TreeEntry) => {
        entries.set(entry.path, entry);
        ensureDirectory(directoryOf(entry.path));
        listFor(directoryOf(entry.path)).push(entry.path);
    };

    const byPath = new Map(changes.map((change) => [change.path, change]));
    const renamedAway = new Set(changes.flatMap((change) => {
        return changeKind(change) === "R" && change.origin ? [change.origin.path] : [];
    }));
    for (const remote of tree?.entries.values() ?? []) {
        if (remote.type === "tree") {
            ensureDirectory(remote.path);
        } else if (!renamedAway.has(remote.path) || byPath.has(remote.path)) {
            addFile(fileEntry(remote.path, remote, byPath.get(remote.path) ?? null));
        }
    }
    for (const change of changes) {
        if (!entries.has(change.path)) {
            addFile(fileEntry(change.path, null, change));
        }
    }

    const compare = compareEntries(entries);
    for (const list of children.values()) {
        list.sort(compare);
    }
    entries.set("", { name: rootName, path: "", kind: "directory", children: listFor("") });
    return { entries };
}

function sidebarClassName(hidden: boolean, overlay: boolean) {
    if (hidden) {
        return "hidden";
    }
    return overlay ? overlaySidebar : fullSidebar;
}

export default function GithubExplorer({ homeHref, sessionEndpoint, appSlug, codeAssetsPath = "/code-engine" }: GithubExplorerProps) {
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [selectedPath, setSelectedPath] = useState("");
    const [trackedActive, setTrackedActive] = useState<string | null>(null);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [name, setName] = useState("");
    const [moveChanges, setMoveChanges] = useState(true);
    const [plan, setPlan] = useState<CommitPlan | null>(null);
    const [conflicts, setConflicts] = useState<CommitConflict[] | null>(null);
    const uploadInput = useRef<HTMLInputElement>(null);
    const project = useGithubProject(sessionEndpoint);
    const active = project.active;
    const repository = project.location?.repository ?? null;
    const rootName = repository?.name ?? "Repository";
    const tree = useMemo(() => makeGithubTree(rootName, project.tree, project.changes), [rootName, project.tree, project.changes]);

    const activePath = active?.path ?? null;
    if (activePath !== trackedActive) {
        setTrackedActive(activePath);
        if (activePath) {
            setSelectedPath(activePath);
        }
    }

    const selectedEntry = tree.entries.get(selectedPath);
    const selectedFile = selectedEntry?.kind === "markdown" || selectedEntry?.kind === "code" || selectedEntry?.kind === "image"
        ? selectedEntry
        : undefined;
    const selectedChange = selectedFile?.file.change ?? null;
    const selectedKind = selectedChange ? changeKind(selectedChange) : null;
    // 저장소의 이미지는 보기만 하고, 올린 이미지는 지우기만 한다.
    const selectedImage = selectedFile?.kind === "image";
    const fileActions = Boolean(selectedFile) && (!selectedImage || Boolean(selectedChange));
    const folder = selectedEntry?.kind === "directory" ? selectedPath : directoryOf(selectedPath);
    const targetFolder = isInternalPath(folder) ? "" : folder;
    const connected = Boolean(project.session) && !project.expired;
    const locked = project.busy || Boolean(prompt) || Boolean(plan);
    const actionsBlocked = locked || project.blocked || project.expired;
    const action = prompt?.action;
    const promptPath = prompt && "path" in prompt ? prompt.path : "";

    const hideSidebar = Boolean(active) && !sidebarOpen;
    const floatingText = hideSidebar ? project.error || project.notice : "";
    const dismissMessage = useEffectEvent(() => project.dismissMessage());
    useEffect(() => {
        if (!floatingText) {
            return;
        }

        const timer = window.setTimeout(() => dismissMessage(), floatingMessageMs);
        return () => window.clearTimeout(timer);
    }, [floatingText]);

    function show(next: Prompt, initialName = "") {
        project.dismissMessage();
        setName(initialName);
        setMoveChanges(true);
        setPrompt(next);
    }

    function selectFolder(path: string) {
        setSelectedPath(path);
    }

    function selectFile(entry: Extract<TreeEntry, { kind: "markdown" | "code" | "image" }>) {
        setSelectedPath(entry.path);
        if (!entry.status?.deleted) {
            void project.openDocument(entry.path);
        }
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (project.busy || !action) {
            return;
        }

        let done: boolean;
        if (action === "file") {
            done = await project.createFile(targetFolder, name);
        } else if (action === "branch") {
            done = await project.createBranch(name, moveChanges);
        } else if (action === "rename") {
            done = await project.renameFile(promptPath, name);
        } else if (action === "delete") {
            done = await project.deleteFile(promptPath);
        } else {
            done = await project.discardChange(promptPath);
        }
        if (done) {
            setPrompt(null);
        }
    }

    async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (!files.length || actionsBlocked) {
            return;
        }
        await project.uploadFiles(targetFolder, files);
    }

    async function openCommit() {
        const next = await project.loadCommitPlan();
        if (next?.documents.length) {
            setConflicts(null);
            setPlan(next);
        }
    }

    async function commit(selection: CommitSelection) {
        if (!plan) {
            return;
        }
        const result = await project.commit(plan, selection.documents, selection.removedImages, selection.message, selection.newBranch);
        if (!result) {
            return;
        }
        if (result.conflicts.length) {
            setConflicts(result.conflicts);
        } else {
            setPlan(null);
        }
    }

    async function discardConflict(path: string) {
        if (!await project.discardChange(path)) {
            return;
        }
        const remaining = conflicts?.filter((conflict) => conflict.path !== path) ?? [];
        setConflicts(remaining);
        if (!remaining.length) {
            setPlan(null);
        }
    }

    const namePrompt = action === "file" || action === "branch" || action === "rename";
    const connectLabel = project.expired ? "Reconnect GitHub" : "Connect GitHub";
    const changeCount = project.changes.length;
    const codeIndex = project.codeIndex;
    const statusText = project.busy
        ? "Working..."
        : project.notice
            || (codeIndex ? `Reading code files for imports ${codeIndex.loaded}/${codeIndex.total}` : "")
            || (changeCount ? `${changeCount} uncommitted change${changeCount === 1 ? "" : "s"}` : "");
    const folderActions = [
        ["New file", FilePlus2, () => show({ action: "file" }), tone.emerald],
        ["Upload files", FileUp, () => uploadInput.current?.click(), tone.sky],
        ["Refresh files", RefreshCw, project.refresh, tone.sky],
        ["Disconnect GitHub", CloudOff, project.disconnect, tone.rose],
    ] as const;

    return (
        <div className="relative flex h-dvh w-full overflow-hidden bg-neutral-50">
            <aside
                id="meldrift-explorer"
                aria-label="GitHub Explorer"
                data-board-shortcuts="off"
                className={sidebarClassName(hideSidebar, Boolean(active))}
            >
                <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-2">
                    <a className={iconButton} href={homeHref} aria-label="Back to Meldrift" title="Back to Meldrift">
                        <ArrowLeft className="size-4" aria-hidden="true" />
                    </a>
                    <h1 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-black">
                        <span aria-hidden="true" className="github-mark size-4 shrink-0" />
                        <span className="truncate">GitHub</span>
                    </h1>
                    {active && (
                        <button
                            type="button"
                            className={iconButton}
                            aria-label="Hide files"
                            title="Hide files"
                            onClick={() => setSidebarOpen(false)}
                        >
                            <PanelLeftClose className="size-4" aria-hidden="true" />
                        </button>
                    )}
                </div>
                {!connected ? (
                    <div className="space-y-2 p-3">
                        <button
                            type="button"
                            title={connectLabel}
                            className={connectButton}
                            disabled={locked || !sessionEndpoint}
                            onClick={project.connect}
                        >
                            <span aria-hidden="true" className="github-mark size-4 shrink-0" />
                            {connectLabel}
                        </button>
                        {!sessionEndpoint && <p className="text-xs text-neutral-600">GitHub is not configured.</p>}
                    </div>
                ) : (
                    <>
                        <GithubBranchMenu
                            repositories={project.repositories}
                            repository={repository}
                            branches={project.branches}
                            branch={project.location?.branch ?? ""}
                            appSlug={appSlug}
                            disabled={actionsBlocked}
                            onRepository={(id) => {
                                setSelectedPath("");
                                void project.selectRepository(id);
                            }}
                            onBranch={(branch) => {
                                setSelectedPath("");
                                void project.selectBranch(branch);
                            }}
                            onNewBranch={() => show({ action: "branch" })}
                        />
                        {project.tree && (
                            <ExplorerTree
                                key={`${repository?.id}:${project.location?.branch}`}
                                label="Repository files"
                                data={tree}
                                activePath={active?.path}
                                busy={actionsBlocked}
                                selectedPath={selectedPath}
                                onFolder={selectFolder}
                                onExpand={project.expandFolder}
                                onOpen={selectFile}
                                renderToolbar={() => (
                                    <div className="flex items-center gap-0.5 border-b border-neutral-200 p-2">
                                        <input
                                            ref={uploadInput}
                                            type="file"
                                            multiple
                                            aria-label="Files to upload"
                                            className="hidden"
                                            onChange={(event) => {
                                                void handleUpload(event);
                                            }}
                                        />
                                        <button
                                            type="button"
                                            className={`${smallIconButton} ${tone.sky}`}
                                            aria-label={`Select ${rootName} folder`}
                                            title={`${rootName} folder`}
                                            disabled={actionsBlocked}
                                            onClick={() => selectFolder("")}
                                        >
                                            <Folder className="size-4" aria-hidden="true" />
                                        </button>
                                        <span className="min-w-0 flex-1 select-none truncate px-0.5 text-xs font-medium text-black" title={folder || rootName}>
                                            {folder ? baseName(folder) : rootName}
                                        </span>
                                        {folderActions.map(([label, Icon, onAction, color]) => (
                                            <button
                                                key={label}
                                                type="button"
                                                className={`${smallIconButton} ${color}`}
                                                aria-label={label}
                                                title={label}
                                                disabled={actionsBlocked}
                                                onClick={onAction}
                                            >
                                                <Icon className="size-4" aria-hidden="true" />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            />
                        )}
                        {!project.tree && (
                            <div className="flex-1 space-y-2 p-3 text-xs text-neutral-600">
                                <p>{project.repositories.length ? "Choose a repository." : "Install the Meldrift GitHub app on a repository to start."}</p>
                                <button type="button" className={button} disabled={actionsBlocked} onClick={project.disconnect}>
                                    <CloudOff className="size-4" aria-hidden="true" />
                                    Disconnect GitHub
                                </button>
                            </div>
                        )}
                    </>
                )}
                {connected && selectedFile && fileActions && (
                    <div className="flex flex-wrap items-center gap-1 border-t border-neutral-200 p-3">
                        {selectedKind !== "D" && (
                            <>
                                {!selectedImage && (
                                    <button
                                        type="button"
                                        className={`${explorerIconButton} ${tone.indigo}`}
                                        aria-label={prompts.rename}
                                        title={`Rename ${selectedFile.name}`}
                                        disabled={actionsBlocked}
                                        onClick={() => show({ action: "rename", path: selectedFile.path }, selectedFile.name)}
                                    >
                                        <Pencil className="size-4" aria-hidden="true" />
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className={`${explorerIconButton} ${tone.rose}`}
                                    aria-label={prompts.delete}
                                    title={`Delete ${selectedFile.name}`}
                                    disabled={actionsBlocked}
                                    onClick={() => show({ action: "delete", path: selectedFile.path })}
                                >
                                    <Trash2 className="size-4" aria-hidden="true" />
                                </button>
                            </>
                        )}
                        {selectedChange && selectedKind !== "A" && (
                            <button
                                type="button"
                                className={`${explorerIconButton} ${tone.sky}`}
                                aria-label={selectedKind === "D" ? "Restore" : prompts.discard}
                                title={selectedKind === "D" ? `Restore ${selectedFile.name}` : `Discard changes to ${selectedFile.name}`}
                                disabled={actionsBlocked}
                                onClick={() => show({ action: "discard", path: selectedFile.path })}
                            >
                                <Undo2 className="size-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}
                {connected && project.tree && (
                    <div className="border-t border-neutral-200 p-3">
                        <button
                            type="button"
                            className={`${button} w-full ${tone.emerald}`}
                            disabled={actionsBlocked || !changeCount}
                            onClick={() => {
                                void openCommit();
                            }}
                        >
                            <GitCommitHorizontal className="size-4" aria-hidden="true" />
                            Commit ({changeCount})
                        </button>
                    </div>
                )}
                {!hideSidebar && (project.error || project.notice || project.session) && (
                    <footer className="space-y-1 border-t border-neutral-200 p-3 text-xs text-neutral-600">
                        {project.session && <p className="truncate">@{project.session.user.login}</p>}
                        {project.error
                            ? <p role="alert" className="wrap-break-word text-rose-700">{project.error}</p>
                            : <p role="status">{statusText}</p>}
                    </footer>
                )}
            </aside>
            {floatingText && (
                <p role={project.error ? "alert" : "status"} className={floatingMessage}>
                    {floatingText}
                </p>
            )}
            {active?.kind === "code" ? (
                <GithubCodeWorkspace
                    files={active.files}
                    path={active.path}
                    focus={active.focus}
                    assetsPath={codeAssetsPath}
                    locked={locked}
                    sidebarHidden={hideSidebar}
                    onShowSidebar={() => setSidebarOpen(true)}
                    onEditor={project.attachCodeEditor}
                    onText={project.updateCodeText}
                    onOpenFile={(path, focus) => {
                        void project.openDocument(path, focus);
                    }}
                    onMessage={project.showNotice}
                />
            ) : active?.kind === "image" ? (
                <GithubImageView
                    key={active.path}
                    path={active.path}
                    mimeType={active.mimeType}
                    data={active.data}
                    locked={locked}
                    sidebarHidden={hideSidebar}
                    onShowSidebar={() => setSidebarOpen(true)}
                />
            ) : (
                <ExplorerWorkspace
                    active={active && { name: baseName(active.path), initial: active.initial }}
                    canvasKey={project.canvasKey}
                    locked={locked}
                    sidebarHidden={hideSidebar}
                    onShowSidebar={() => setSidebarOpen(true)}
                    onWorkspaceState={project.updateWorkspace}
                />
            )}
            {plan && (
                <GithubCommitDialog
                    plan={plan}
                    branch={project.location?.branch ?? ""}
                    busy={project.busy}
                    error={project.error}
                    conflicts={conflicts}
                    readImage={project.readImage}
                    onClose={() => {
                        if (!project.busy) {
                            setPlan(null);
                        }
                    }}
                    onCommit={(selection) => {
                        void commit(selection);
                    }}
                    onDiscard={(path) => {
                        void discardConflict(path);
                    }}
                />
            )}
            {action && (
                <ExplorerDialog title={prompts[action]} onClose={() => {
                    if (!project.busy) {
                        setPrompt(null);
                    }
                }}>
                    <form
                        className="space-y-4 p-4"
                        onSubmit={(event) => {
                            void submit(event);
                        }}
                    >
                        {namePrompt ? (
                            <label className="block space-y-1 text-sm">
                                <span>Name</span>
                                <input
                                    value={name}
                                    required
                                    maxLength={200}
                                    onChange={(event) => setName(event.target.value)}
                                    className="block w-full rounded-md border border-neutral-300 px-2.5 py-1.5"
                                />
                            </label>
                        ) : (
                            <p className="wrap-break-word text-sm text-neutral-700">
                                {action === "delete"
                                    ? `Delete ${baseName(promptPath)}? The file is removed from GitHub when you commit.`
                                    : `Discard local changes to ${baseName(promptPath)}?`}
                            </p>
                        )}
                        {action === "branch" && changeCount > 0 && (
                            <label className="flex items-center gap-1.5 text-sm">
                                <input type="checkbox" checked={moveChanges} onChange={(event) => setMoveChanges(event.target.checked)} />
                                Move local changes to the new branch
                            </label>
                        )}
                        {project.error && <p role="alert" className="wrap-break-word text-sm text-rose-700">{project.error}</p>}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={button} disabled={project.busy} onClick={() => setPrompt(null)}>
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className={`${button} ${action === "delete" || action === "discard" ? tone.rose : tone.sky}`}
                                disabled={project.busy || (namePrompt && !name.trim())}
                            >
                                {action === "file" || action === "branch" ? "Create" : prompts[action]}
                            </button>
                        </div>
                    </form>
                </ExplorerDialog>
            )}
        </div>
    );
}
