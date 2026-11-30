"use client";

import { useEffect, useEffectEvent, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Cloud, CloudOff, Database, Download, FilePlus2, Folder, FolderOpen, FolderPlus, PanelLeftClose, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { defaultBoard } from "@meldrift/board-data/board-state";
import { createBoardDatabase } from "@meldrift/board-data/browser-db/client";
import ExplorerDialog from "./ExplorerDialog";
import ExplorerTree from "./ExplorerTree";
import ExplorerWorkspace from "./ExplorerWorkspace";
import { explorerActionTone as tone, explorerIconButton } from "./explorer-action-style";
import { driveFolderMimeType, type DriveFile } from "./drive-api";
import { useDriveProject } from "./useDriveProject";

type Prompt = "markdown" | "folder" | "rename" | "trash" | "reload" | "restore";
type Entry =
    | { name: string; path: string; kind: "directory"; children: string[] }
    | { name: string; path: string; kind: "markdown"; file: DriveFile };

const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 text-sm font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40";
const connectButton = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-sm font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";
const iconButton = `${explorerIconButton} ${tone.sky}`;
const prompts: Record<Prompt, string> = {
    markdown: "New Markdown", folder: "New folder", rename: "Rename Markdown",
    trash: "Move to Trash", reload: "Reload Drive version", restore: "Restore previous canvas",
};

function makeTree(root: string, folders: Map<string, DriveFile[]>) {
    const entries = new Map<string, Entry>();
    for (const files of folders.values()) {
        for (const file of files) {
            entries.set(file.id, file.mimeType === driveFolderMimeType
                ? { name: file.name, path: file.id, kind: "directory", children: folders.get(file.id)?.map((child) => child.id) ?? [] }
                : { name: file.name, path: file.id, kind: "markdown", file });
        }
    }
    entries.set("", { name: "Meldrift", path: "", kind: "directory", children: folders.get(root)?.map((file) => file.id) ?? [] });
    return { entries };
}

export default function DriveExplorer({ homeHref, localHref, clientId }: {
    homeHref: string; localHref: string; clientId?: string;
}) {
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [name, setName] = useState("");
    const [codec] = useState(() => createBoardDatabase("meldrift-drive-codec", defaultBoard));
    useEffect(() => () => codec.close(), [codec]);
    const project = useDriveProject(clientId, codec);
    const active = project.active;
    const root = project.session?.storage.root.id ?? "";
    const tree = useMemo(() => makeTree(root, project.children), [root, project.children]);
    const locked = project.busy || Boolean(prompt);
    const actionsBlocked = locked || project.blocked || project.expired;
    const saveDisabled = actionsBlocked || active?.draft.incompleteImport || active?.file.capabilities?.canModifyContent !== true;

    const onSaveShortcut = useEffectEvent((event: KeyboardEvent) => {
        if (!active || event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey)
            || event.shiftKey || event.altKey || event.key.toLowerCase() !== "s") { return; }
        event.preventDefault();
        if (!event.repeat && !saveDisabled && !document.querySelector('[aria-modal="true"], dialog[open]')) { void project.save(); }
    });
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => onSaveShortcut(event);
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    function show(action: Prompt) {
        setName(action === "rename" ? active?.file.name ?? "" : "");
        setPrompt(action);
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (project.busy) { return; }
        if (prompt === "markdown" || prompt === "folder") { await project.create(name, prompt === "markdown"); }
        else if (active) {
            if (prompt === "rename") { await project.rename(name); }
            if (prompt === "trash") { await project.trash(); }
            if (prompt === "reload") { await project.openDocument(active.file, true); }
            if (prompt === "restore") { await project.restorePreviousCanvas(); }
        }
        setPrompt(null);
    }

    const namePrompt = prompt === "markdown" || prompt === "folder" || prompt === "rename";
    const hideSidebar = Boolean(active) && !sidebarOpen;
    const folderName = project.folderId === root ? "Meldrift" : tree.entries.get(project.folderId)?.name;

    return (
        <div className="relative flex h-dvh w-full overflow-hidden bg-neutral-50">
            <aside
                id="meldrift-explorer"
                aria-label="Google Drive Explorer"
                data-board-shortcuts="off"
                className={hideSidebar ? "hidden" : active
                    ? "absolute inset-y-0 left-0 z-10 flex w-[min(17rem,82vw)] shrink-0 flex-col border-r border-neutral-200 bg-white shadow-md md:relative md:w-64 md:shadow-none"
                    : "flex h-full w-full shrink-0 flex-col border-r border-neutral-200 bg-white md:w-64"}
            >
                <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-2">
                    <a className={iconButton} href={homeHref} aria-label="Back to Meldrift" title="Back to Meldrift">
                        <ArrowLeft className="size-4" aria-hidden="true" />
                    </a>
                    <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">Google Drive</h1>
                    {active && <button type="button" className={iconButton} aria-label="Hide files" title="Hide files" onClick={() => setSidebarOpen(false)}>
                        <PanelLeftClose className="size-4" aria-hidden="true" />
                    </button>}
                </div>
                {!project.session || project.expired ? (
                    <div className="space-y-2 p-3">
                        <button type="button" className={connectButton} disabled={locked || project.blocked || !project.identityReady} onClick={project.connect}>
                            <Cloud className="size-4" aria-hidden="true" />
                            {project.expired ? "Reconnect Google Drive" : "Connect Google Drive"}
                        </button>
                        {!clientId && <p className="text-xs text-neutral-600">Google Drive is not configured.</p>}
                        <a className={`${button} ${tone.indigo}`} href={localHref}><FolderOpen className="size-4" aria-hidden="true" /> Local Explorer</a>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-1 border-b border-neutral-200 p-2.5">
                            <button type="button" className={iconButton} aria-label="Select Meldrift folder" title="Meldrift folder" disabled={actionsBlocked}
                                onClick={() => project.setFolderId(root)}><Folder className="size-4" aria-hidden="true" /></button>
                            <span className="min-w-0 flex-1 truncate text-xs font-medium" title={folderName}>{folderName}</span>
                            {([
                                ["New Markdown", FilePlus2, () => show("markdown"), tone.emerald],
                                ["New folder", FolderPlus, () => show("folder"), tone.indigo],
                                ["Refresh files", RefreshCw, project.refresh, tone.sky],
                                ["Disconnect Google Drive", CloudOff, project.disconnect, tone.rose],
                            ] as const).map(([label, Icon, action, color]) => (
                                <button key={label} type="button" className={`${explorerIconButton} ${color}`} aria-label={label} title={label} disabled={actionsBlocked} onClick={action}>
                                    <Icon className="size-4" aria-hidden="true" />
                                </button>
                            ))}
                        </div>
                        <div className="min-h-0 flex-1 overflow-auto">
                            <ExplorerTree key={project.session.id} data={tree} activePath={active?.file.id} busy={locked || project.blocked}
                                selectedFolder={project.folderId} onFolder={project.setFolderId} onExpand={project.expandFolder}
                                onOpen={(entry) => {
                                    if (entry.file.parents?.[0]) { project.setFolderId(entry.file.parents[0]); }
                                    void project.openDocument(entry.file);
                                }} />
                        </div>
                    </>
                )}
                {active && (
                    <div className="space-y-2 border-t border-neutral-200 p-3">
                        <div className="flex flex-wrap items-center gap-1">
                            {([
                                ["Rename Markdown", Pencil, () => show("rename"), actionsBlocked || active.file.capabilities?.canRename !== true, tone.indigo],
                                ["Move to Trash", Trash2, () => show("trash"), actionsBlocked || active.file.capabilities?.canTrash !== true, tone.rose],
                                ["Reload Drive version", RefreshCw, () => show("reload"), actionsBlocked, tone.indigo],
                                ["Download canvas copy", Download, project.download, locked || project.blocked, tone.sky],
                                ["Save canvas", Database, () => project.save(true), actionsBlocked, tone.emerald],
                            ] as const).map(([label, Icon, action, disabled, color]) => (
                                <button key={label} type="button" className={`${explorerIconButton} ${color}`} aria-label={label} title={label} disabled={disabled} onClick={action}>
                                    <Icon className="size-4" aria-hidden="true" />
                                </button>
                            ))}
                        </div>
                        {active.previousCanvas && <button type="button" className={button} disabled={actionsBlocked} onClick={() => show("restore")}>Restore previous canvas</button>}
                    </div>
                )}
                {!hideSidebar && (project.error || project.notice || project.session) && (
                    <footer className="space-y-1 border-t border-neutral-200 p-3 text-xs text-neutral-600">
                        <p title={project.session?.name} className="truncate">{project.session?.name}</p>
                        {project.error ? <p role="alert" className="break-words text-rose-700">{project.error}</p>
                            : <p role="status">{project.busy ? "Working..." : project.notice || (project.dirty ? "Local changes" : "")}</p>}
                    </footer>
                )}
            </aside>
            {hideSidebar && (project.error || project.notice) && (
                <p role={project.error ? "alert" : "status"} className="pointer-events-none absolute left-1/2 top-20 z-20 max-w-[calc(100%-2rem)] -translate-x-1/2 break-words rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm shadow-sm">
                    {project.error || project.notice}
                </p>
            )}
            <ExplorerWorkspace active={active && { name: active.file.name, initial: active.initial }} canvasKey={project.canvasKey}
                locked={locked} sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((open) => !open)} onWorkspaceState={project.setWorkspace}
                driveSave={active ? { disabled: Boolean(saveDisabled), onSave: () => { void project.save(); } } : undefined} />
            {prompt && (
                <ExplorerDialog title={prompts[prompt]} onClose={() => { if (!project.busy) { setPrompt(null); } }}>
                    <form className="space-y-4 p-4" onSubmit={(event) => { void submit(event); }}>
                        {namePrompt ? (
                            <label className="block space-y-1 text-sm">
                                <span>Name</span>
                                <input value={name} required maxLength={160} onChange={(event) => setName(event.target.value)}
                                    className="block w-full rounded-md border border-neutral-300 px-2.5 py-1.5" />
                            </label>
                        ) : <p className="break-words text-sm text-neutral-700">
                            {prompt === "trash" ? `Move ${active?.file.name} to Google Drive Trash?`
                                : prompt === "reload" ? "Reload the Drive version and discard local changes?"
                                    : "Replace the open canvas with the previous saved canvas?"}
                            {prompt === "trash" && project.dirty && " Unsaved changes in this file will be discarded."}
                        </p>}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={button} disabled={project.busy} onClick={() => setPrompt(null)}>Cancel</button>
                            <button type="submit" className={`${button} ${prompt === "trash" ? tone.rose : tone.sky}`} disabled={project.busy || (namePrompt && !name.trim())}>
                                {prompt === "markdown" || prompt === "folder" ? "Create" : prompts[prompt]}
                            </button>
                        </div>
                    </form>
                </ExplorerDialog>
            )}
        </div>
    );
}
