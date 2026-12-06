"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
    ArrowDownWideNarrow, ArrowLeft, ArrowUpNarrowWide, CloudOff, Database, Download, FilePlus2, FileUp, Folder,
    FolderPlus, PanelLeftClose, Pencil, RefreshCw, Trash2,
} from "lucide-react";
import { defaultBoard } from "@meldrift/board-data/board-state";
import { createBoardDatabase } from "@meldrift/board-data/browser-db/client";
import { getShortcutKey } from "../../shared/shortcut-key";
import ExplorerDialog from "../explorer/ExplorerDialog";
import ExplorerTree, { type ExplorerMove, type ExplorerTreeEntry } from "../explorer/ExplorerTree";
import ExplorerWorkspace from "../explorer/ExplorerWorkspace";
import { explorerActionTone as tone, explorerIconButton } from "../explorer/explorer-action-style";
import { driveFolderMimeType, type DriveFile } from "./drive-api";
import { defaultDriveSort, sortDriveFiles, type DriveSort, type DriveSortBy, type DriveSortOrder } from "./drive-project";
import { useDriveProject } from "./useDriveProject";

type EditAction = "markdown" | "folder" | "reload" | "restore";
type TargetAction = "rename" | "trash";
type Prompt = { action: EditAction } | { action: TargetAction; target: DriveFile };

type DriveExplorerProps = {
    homeHref: string;
    clientId?: string;
    sessionEndpoint?: string;
};

const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border bg-white px-2.5 text-sm font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40";
const connectButton = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-sm font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";
const iconButton = `${explorerIconButton} ${tone.sky}`;
const overlaySidebar = "absolute inset-y-0 left-0 z-10 flex w-[min(17rem,82vw)] shrink-0 flex-col border-r border-neutral-200 bg-white shadow-md md:relative md:w-64 md:shadow-none";
const fullSidebar = "flex h-full w-full shrink-0 flex-col border-r border-neutral-200 bg-white md:w-64";
const floatingMessageMs = 3500;
const floatingMessage = "pointer-events-none absolute left-1/2 top-20 z-20 max-w-[calc(100%-2rem)] -translate-x-1/2 wrap-break-word rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm shadow-sm";
const prompts: Record<Prompt["action"], string> = {
    markdown: "New Markdown",
    folder: "New folder",
    rename: "Rename",
    trash: "Move to Trash",
    reload: "Reload Drive version",
    restore: "Restore previous canvas",
};

const sortStorageKey = "meldrift:drive-explorer-sort";
const sortOptions: readonly [DriveSortBy, string][] = [
    ["name", "Name"],
    ["kind", "Kind"],
];

function readStoredSort(): DriveSort {
    if (typeof window === "undefined") {
        return defaultDriveSort;
    }
    try {
        const raw = window.localStorage.getItem(sortStorageKey);
        if (!raw) {
            return defaultDriveSort;
        }
        const parsed = JSON.parse(raw) as Partial<DriveSort>;
        const by: DriveSortBy = parsed.by === "kind" ? "kind" : "name";
        const order: DriveSortOrder = parsed.order === "desc" ? "desc" : "asc";
        return { by, order };
    } catch {
        return defaultDriveSort;
    }
}

function writeStoredSort(sort: DriveSort) {
    if (typeof window === "undefined") {
        return;
    }
    try {
        window.localStorage.setItem(sortStorageKey, JSON.stringify(sort));
    } catch {
        // Ignore storage quota / private mode failures.
    }
}

function makeTree(root: string, rootName: string, folders: Map<string, DriveFile[]>, sort: DriveSort) {
    const entries = new Map<string, ExplorerTreeEntry<DriveFile>>();
    for (const files of folders.values()) {
        for (const file of files) {
            if (file.mimeType === driveFolderMimeType) {
                const folderFiles = folders.get(file.id);
                const children = folderFiles ? sortDriveFiles(folderFiles, sort).map((child) => child.id) : [];
                entries.set(file.id, { name: file.name, path: file.id, kind: "directory", file, children });
            } else {
                entries.set(file.id, { name: file.name, path: file.id, kind: "markdown", file });
            }
        }
    }

    const rootFiles = folders.get(root);
    const rootChildren = rootFiles ? sortDriveFiles(rootFiles, sort).map((file) => file.id) : [];
    entries.set("", { name: rootName, path: "", kind: "directory", children: rootChildren });
    return { entries };
}

function sidebarClassName(hidden: boolean, overlay: boolean) {
    if (hidden) {
        return "hidden";
    }
    return overlay ? overlaySidebar : fullSidebar;
}

function confirmationText(action: Prompt["action"], target: DriveFile | undefined) {
    if (target) {
        return target.mimeType === driveFolderMimeType
            ? `Move the folder ${target.name} and its contents to Google Drive Trash?`
            : `Move ${target.name} to Google Drive Trash?`;
    }
    if (action === "reload") {
        return "Reload the Drive version and discard local changes?";
    }
    return "Replace the open canvas with the previous saved canvas?";
}

export default function DriveExplorer({ homeHref, clientId, sessionEndpoint }: DriveExplorerProps) {
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [folderSelected, setFolderSelected] = useState(true);
    const [sort, setSort] = useState<DriveSort>(readStoredSort);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [name, setName] = useState("");
    const lastRootTapRef = useRef(0);
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const [codec] = useState(() => createBoardDatabase("meldrift-drive-codec", defaultBoard));
    useEffect(() => () => codec.close(), [codec]);

    const project = useDriveProject(clientId, codec, sessionEndpoint);
    const active = project.active;
    const rootFile = project.session?.storage.root;
    const root = rootFile?.id ?? "";
    const rootName = rootFile?.name ?? "Meldrift";
    const tree = useMemo(() => makeTree(root, rootName, project.children, sort), [root, rootName, project.children, sort]);

    function updateSort(next: DriveSort) {
        setSort(next);
        writeStoredSort(next);
    }
    const selectedEntry = tree.entries.get(project.folderId);
    const selectedFolder = project.folderId !== root && selectedEntry?.kind === "directory" ? selectedEntry.file : undefined;
    const selectedTarget = folderSelected ? selectedFolder : active?.file;
    const fileSelected = folderSelected ? null : active;
    const connected = Boolean(project.session) && !project.expired;
    const action = prompt?.action;
    const target = prompt && "target" in prompt ? prompt.target : undefined;
    const confirmingFolder = target?.mimeType === driveFolderMimeType;
    const locked = project.busy || Boolean(prompt);
    const actionsBlocked = locked || project.blocked || project.expired;
    const saveDisabled = actionsBlocked
        || active?.draft.incompleteImport
        || active?.file.capabilities?.canModifyContent !== true;

    const onSaveShortcut = useEffectEvent((event: KeyboardEvent) => {
        const saveKey = (event.metaKey || event.ctrlKey)
            && !event.shiftKey
            && !event.altKey
            && getShortcutKey(event).toLowerCase() === "s";
        if (!active || event.defaultPrevented || event.isComposing || !saveKey) {
            return;
        }

        event.preventDefault();
        if (!event.repeat && !saveDisabled && !document.querySelector('[aria-modal="true"], dialog[open]')) {
            void project.save();
        }
    });
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => onSaveShortcut(event);
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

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

    function show(action: EditAction) {
        setName("");
        setPrompt({ action });
    }

    function showTarget(action: TargetAction) {
        if (!selectedTarget) {
            return;
        }
        if (action === "rename") {
            setName(selectedTarget.name);
        }
        setPrompt({ action, target: selectedTarget });
    }

    const canRenameRoot = Boolean(rootFile && !actionsBlocked && rootFile.capabilities?.canRename === true);

    function openRootRename() {
        if (!canRenameRoot || !rootFile) {
            return;
        }
        setName(rootFile.name);
        setPrompt({ action: "rename", target: rootFile });
    }

    function handleRootTouchUp(pointerType: string) {
        if (pointerType === "mouse" || !canRenameRoot) {
            return;
        }
        const now = Date.now();
        if (now - lastRootTapRef.current <= 350) {
            lastRootTapRef.current = 0;
            openRootRename();
        } else {
            lastRootTapRef.current = now;
        }
    }

    function selectFolder(id: string) {
        setFolderSelected(true);
        project.setFolderId(id);
    }

    async function selectDocument(file: DriveFile) {
        if (active?.file.id !== file.id && !await project.openDocument(file)) {
            return;
        }
        if (file.parents?.[0]) {
            project.setFolderId(file.parents[0]);
        }
        setFolderSelected(false);
    }

    async function moveItem(id: string, parentId: string) {
        const moved = await project.move(id, parentId);
        if (moved && fileSelected?.file.id === id) {
            project.setFolderId(parentId);
        }
        return moved;
    }

    // 트리의 루트 항목에는 Drive 파일이 없으므로 작업 폴더를 대상으로 쓴다.
    const driveMove: ExplorerMove<DriveFile> | undefined = rootFile && {
        canMove: (entry) => entry.file?.capabilities?.canMoveItemWithinDrive === true,
        canDrop: (source, destination) => {
            const parent = destination.file ?? rootFile;
            return Boolean(source.file)
                && parent.capabilities?.canAddChildren === true
                && !source.file?.parents?.includes(parent.id)
                && source.file?.id !== parent.id;
        },
        onMove: (source, destination) => moveItem(source.path, (destination.file ?? rootFile).id),
    };

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (project.busy) {
            return;
        }

        if (action === "markdown" || action === "folder") {
            const created = await project.create(name, action === "markdown");
            if (created && action === "markdown") {
                setFolderSelected(false);
            }
        } else if (action === "rename" && target) {
            await project.rename(target.id, name);
        } else if (action === "trash" && target) {
            if (confirmingFolder) {
                await project.trashFolder(target.id);
            } else {
                await project.trash(target.id);
            }
        } else if (active) {
            if (action === "reload") {
                await project.openDocument(active.file, true);
            }
            if (action === "restore") {
                await project.restorePreviousCanvas();
            }
        }
        setPrompt(null);
    }

    function closePrompt() {
        if (!project.busy) {
            setPrompt(null);
        }
    }

    async function handleMarkdownUpload(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (!files.length || actionsBlocked) {
            return;
        }
        const uploaded = await project.uploadMarkdownFiles(files);
        if (uploaded && files.length === 1) {
            setFolderSelected(false);
        }
    }

    const namePrompt = action === "markdown" || action === "folder" || action === "rename";
    const folderName = project.folderId === root ? rootName : selectedEntry?.name;
    const connectLabel = project.expired ? "Reconnect Google Drive" : "Connect Google Drive";
    const connectDisabled = locked || project.blocked || !(sessionEndpoint || project.identityReady);
    const statusText = project.busy ? "Working..." : project.notice || (project.dirty ? "Local changes" : "");
    const folderActions = [
        ["New Markdown", FilePlus2, () => show("markdown"), tone.emerald],
        ["Upload Markdown", FileUp, () => uploadInputRef.current?.click(), tone.sky],
        ["New folder", FolderPlus, () => show("folder"), tone.indigo],
        ["Refresh files", RefreshCw, project.refresh, tone.sky],
        ["Disconnect Google Drive", CloudOff, project.disconnect, tone.rose],
    ] as const;
    const fileActions = [
        ["Reload Drive version", RefreshCw, () => show("reload"), actionsBlocked, tone.indigo],
        ["Download canvas copy", Download, project.download, locked || project.blocked, tone.sky],
        ["Save canvas", Database, () => project.save(true), actionsBlocked, tone.emerald],
    ] as const;

    return (
        <div className="relative flex h-dvh w-full overflow-hidden bg-neutral-50">
            <aside
                id="meldrift-explorer"
                aria-label="Google Drive Explorer"
                data-board-shortcuts="off"
                className={sidebarClassName(hideSidebar, Boolean(active))}
            >
                <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-2">
                    <a className={iconButton} href={homeHref} aria-label="Back to Meldrift" title="Back to Meldrift">
                        <ArrowLeft className="size-4" aria-hidden="true" />
                    </a>
                    <h1 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-black">
                        <span aria-hidden="true" className="google-drive-mark size-4 shrink-0" />
                        <span className="truncate">Google Drive</span>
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
                {!project.session || project.expired ? (
                    <div className="space-y-2 p-3">
                        <button
                            type="button"
                            title={connectLabel}
                            className={connectButton}
                            disabled={connectDisabled}
                            onClick={project.connect}
                        >
                            <span aria-hidden="true" className="google-drive-mark size-4 shrink-0" />
                            {connectLabel}
                        </button>
                        {!clientId && <p className="text-xs text-neutral-600">Google Drive is not configured.</p>}
                    </div>
                ) : (
                    <ExplorerTree
                        key={project.session.id}
                        label="Markdown files"
                        data={tree}
                        activePath={active?.file.id}
                        busy={actionsBlocked}
                        selectedPath={folderSelected ? project.folderId : active?.file.id}
                        onFolder={selectFolder}
                        onExpand={project.expandFolder}
                        move={driveMove}
                        onOpen={(entry) => {
                            void selectDocument(entry.file);
                        }}
                        renderToolbar={(rootDrop) => (
                            <div className="border-b border-neutral-200">
                                <input
                                    ref={uploadInputRef}
                                    type="file"
                                    accept=".md,.markdown,text/markdown"
                                    multiple
                                    aria-label="Upload Markdown files"
                                    className="hidden"
                                    onChange={(event) => {
                                        void handleMarkdownUpload(event);
                                    }}
                                />
                                <div className="flex items-center gap-0.5 p-2">
                                    <button
                                        {...rootDrop}
                                        type="button"
                                        className={`grid size-7 shrink-0 place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-40 ${tone.sky} data-drop-active:ring-2 data-drop-active:ring-sky-500`}
                                        aria-label={`Select ${rootName} folder`}
                                        title={canRenameRoot ? `${rootName} folder (double-click to rename)` : `${rootName} folder`}
                                        disabled={actionsBlocked}
                                        onClick={() => selectFolder(root)}
                                        onDoubleClick={openRootRename}
                                        onPointerUp={(event) => handleRootTouchUp(event.pointerType)}
                                    >
                                        <Folder className="size-4" aria-hidden="true" />
                                    </button>
                                    <span
                                        className={`min-w-0 flex-1 select-none truncate px-0.5 text-xs font-medium text-black ${
                                            project.folderId === root && canRenameRoot ? "cursor-pointer" : ""
                                        }`}
                                        title={project.folderId === root && canRenameRoot
                                            ? `${folderName} (double-click to rename)`
                                            : folderName}
                                        onDoubleClick={() => {
                                            if (project.folderId === root) {
                                                openRootRename();
                                            }
                                        }}
                                        onPointerUp={(event) => {
                                            if (project.folderId === root) {
                                                handleRootTouchUp(event.pointerType);
                                            }
                                        }}
                                    >
                                        {folderName}
                                    </span>
                                    {folderActions.map(([label, Icon, onAction, color]) => (
                                        <button
                                            key={label}
                                            type="button"
                                            className={`grid size-7 shrink-0 place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-40 ${color}`}
                                            aria-label={label}
                                            title={label}
                                            disabled={actionsBlocked}
                                            onClick={onAction}
                                        >
                                            <Icon className="size-4" aria-hidden="true" />
                                        </button>
                                    ))}
                                </div>
                                <div className="flex items-center justify-between gap-2 border-t border-neutral-100 bg-neutral-50/70 px-2.5 py-1.5">
                                    <div
                                        role="group"
                                        aria-label="Sort by"
                                        className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-100/80 p-0.5 text-xs"
                                    >
                                        {sortOptions.map(([value, label]) => {
                                            const selected = sort.by === value;
                                            return (
                                                <button
                                                    key={value}
                                                    type="button"
                                                    aria-pressed={selected}
                                                    disabled={locked}
                                                    onClick={() => updateSort({ ...sort, by: value })}
                                                    className={`rounded px-2 py-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                                                        selected
                                                            ? "bg-white font-semibold text-sky-800 shadow-xs"
                                                            : "font-medium text-neutral-600 hover:text-black"
                                                    }`}
                                                >
                                                    {label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <button
                                        type="button"
                                        disabled={locked}
                                        aria-label={sort.order === "asc"
                                            ? "Sort ascending, switch to descending"
                                            : "Sort descending, switch to ascending"}
                                        title={sort.order === "asc" ? "Ascending" : "Descending"}
                                        onClick={() => updateSort({ ...sort, order: sort.order === "asc" ? "desc" : "asc" })}
                                        className={`grid size-6 shrink-0 place-items-center rounded border border-neutral-200 bg-white ${tone.sky} disabled:cursor-not-allowed disabled:opacity-40`}
                                    >
                                        {sort.order === "asc"
                                            ? <ArrowUpNarrowWide className="size-3.5" aria-hidden="true" />
                                            : <ArrowDownWideNarrow className="size-3.5" aria-hidden="true" />}
                                    </button>
                                </div>
                            </div>
                        )}
                    />
                )}
                {connected && selectedTarget && (
                    <div className="space-y-2 border-t border-neutral-200 p-3">
                        <div className="flex flex-wrap items-center gap-1">
                            <button
                                type="button"
                                className={`${explorerIconButton} ${tone.rose}`}
                                aria-label={prompts.trash}
                                title={`Move ${selectedTarget.name} to Trash`}
                                disabled={actionsBlocked || selectedTarget.capabilities?.canTrash !== true}
                                onClick={() => showTarget("trash")}
                            >
                                <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                className={`${explorerIconButton} ${tone.indigo}`}
                                aria-label={prompts.rename}
                                title={`Rename ${selectedTarget.name}`}
                                disabled={actionsBlocked || selectedTarget.capabilities?.canRename !== true}
                                onClick={() => showTarget("rename")}
                            >
                                <Pencil className="size-4" aria-hidden="true" />
                            </button>
                            {fileSelected && fileActions.map(([label, Icon, onAction, disabled, color]) => (
                                <button
                                    key={label}
                                    type="button"
                                    className={`${explorerIconButton} ${color}`}
                                    aria-label={label}
                                    title={label}
                                    disabled={disabled}
                                    onClick={onAction}
                                >
                                    <Icon className="size-4" aria-hidden="true" />
                                </button>
                            ))}
                        </div>
                        {fileSelected?.previousCanvas && (
                            <button
                                type="button"
                                className={`${button} border-black text-black`}
                                disabled={actionsBlocked}
                                onClick={() => show("restore")}
                            >
                                Restore previous canvas
                            </button>
                        )}
                    </div>
                )}
                {!hideSidebar && (project.error || project.notice || project.session) && (
                    <footer className="space-y-1 border-t border-neutral-200 p-3 text-xs text-neutral-600">
                        <p title={project.session?.name} className="truncate">{project.session?.name}</p>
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
            <ExplorerWorkspace
                active={active && { name: active.file.name, initial: active.initial }}
                canvasKey={project.canvasKey}
                locked={locked}
                sidebarHidden={hideSidebar}
                onShowSidebar={() => setSidebarOpen(true)}
                onWorkspaceState={project.updateWorkspace}
                driveSave={active ? {
                    disabled: Boolean(saveDisabled),
                    onSave: () => {
                        void project.save();
                    },
                } : undefined}
            />
            {action && (
                <ExplorerDialog title={prompts[action]} onClose={closePrompt}>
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
                                    maxLength={160}
                                    onChange={(event) => setName(event.target.value)}
                                    className="block w-full rounded-md border border-neutral-300 px-2.5 py-1.5"
                                />
                            </label>
                        ) : (
                            <p className="wrap-break-word text-sm text-neutral-700">
                                {confirmationText(action, target)}
                                {target && !confirmingFolder && project.dirty && " Unsaved changes in this file will be discarded."}
                            </p>
                        )}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button
                                type="button"
                                className={`${button} border-neutral-300`}
                                disabled={project.busy}
                                onClick={() => setPrompt(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className={`${button} border-neutral-300 ${action === "trash" ? tone.rose : tone.sky}`}
                                disabled={project.busy || (namePrompt && !name.trim())}
                            >
                                {action === "markdown" || action === "folder" ? "Create" : prompts[action]}
                            </button>
                        </div>
                    </form>
                </ExplorerDialog>
            )}
        </div>
    );
}
