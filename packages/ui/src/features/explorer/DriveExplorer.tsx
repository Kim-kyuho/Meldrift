"use client";

import { useEffect, useEffectEvent, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, CloudOff, Database, Download, FilePlus2, Folder, FolderPlus, PanelLeftClose, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { defaultBoard } from "@meldrift/board-data/board-state";
import { createBoardDatabase } from "@meldrift/board-data/browser-db/client";
import ExplorerDialog from "./ExplorerDialog";
import ExplorerTree, { type ExplorerTreeEntry } from "./ExplorerTree";
import ExplorerWorkspace from "./ExplorerWorkspace";
import { explorerActionTone as tone, explorerIconButton } from "./explorer-action-style";
import { driveFolderMimeType, type DriveFile } from "./drive-api";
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
const floatingMessage = "pointer-events-none absolute left-1/2 top-20 z-20 max-w-[calc(100%-2rem)] -translate-x-1/2 break-words rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm shadow-sm";
const prompts: Record<Prompt["action"], string> = {
    markdown: "New Markdown",
    folder: "New folder",
    rename: "Rename",
    trash: "Move to Trash",
    reload: "Reload Drive version",
    restore: "Restore previous canvas",
};

function makeTree(root: string, folders: Map<string, DriveFile[]>) {
    const entries = new Map<string, ExplorerTreeEntry>();
    for (const files of folders.values()) {
        for (const file of files) {
            if (file.mimeType === driveFolderMimeType) {
                const children = folders.get(file.id)?.map((child) => child.id) ?? [];
                entries.set(file.id, { name: file.name, path: file.id, kind: "directory", file, children });
            } else {
                entries.set(file.id, { name: file.name, path: file.id, kind: "markdown", file });
            }
        }
    }

    const rootChildren = folders.get(root)?.map((file) => file.id) ?? [];
    entries.set("", { name: "Meldrift", path: "", kind: "directory", children: rootChildren });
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
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [name, setName] = useState("");
    const [codec] = useState(() => createBoardDatabase("meldrift-drive-codec", defaultBoard));
    useEffect(() => () => codec.close(), [codec]);

    const project = useDriveProject(clientId, codec, sessionEndpoint);
    const active = project.active;
    const root = project.session?.storage.root.id ?? "";
    const tree = useMemo(() => makeTree(root, project.children), [root, project.children]);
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
            && event.key.toLowerCase() === "s";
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

    const namePrompt = action === "markdown" || action === "folder" || action === "rename";
    const folderName = project.folderId === root ? "Meldrift" : selectedEntry?.name;
    const connectLabel = project.expired ? "Reconnect Google Drive" : "Connect Google Drive";
    const connectDisabled = locked || project.blocked || !(sessionEndpoint || project.identityReady);
    const statusText = project.busy ? "Working..." : project.notice || (project.dirty ? "Local changes" : "");
    const folderActions = [
        ["New Markdown", FilePlus2, () => show("markdown"), tone.emerald],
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
                        data={tree}
                        root={project.session.storage.root}
                        activePath={active?.file.id}
                        busy={actionsBlocked}
                        selectedPath={folderSelected ? project.folderId : active?.file.id}
                        onFolder={selectFolder}
                        onExpand={project.expandFolder}
                        onMove={moveItem}
                        onOpen={(entry) => {
                            void selectDocument(entry.file);
                        }}
                        renderToolbar={(rootDrop) => (
                            <div className="flex items-center gap-1 border-b border-neutral-200 p-2.5">
                                <button
                                    {...rootDrop}
                                    type="button"
                                    className={`${iconButton} data-[drop-active]:ring-2 data-[drop-active]:ring-sky-500`}
                                    aria-label="Select Meldrift folder"
                                    title="Meldrift folder"
                                    disabled={actionsBlocked}
                                    onClick={() => selectFolder(root)}
                                >
                                    <Folder className="size-4" aria-hidden="true" />
                                </button>
                                <span className="min-w-0 flex-1 truncate text-xs font-medium text-black" title={folderName}>
                                    {folderName}
                                </span>
                                {folderActions.map(([label, Icon, onAction, color]) => (
                                    <button
                                        key={label}
                                        type="button"
                                        className={`${explorerIconButton} ${color}`}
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
                            ? <p role="alert" className="break-words text-rose-700">{project.error}</p>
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
                            <p className="break-words text-sm text-neutral-700">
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
