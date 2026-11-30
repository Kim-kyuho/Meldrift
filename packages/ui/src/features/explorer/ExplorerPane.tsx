import { useRef } from "react";
import { ArrowLeft, Database, Download, Files, FolderOpen, PanelLeftClose, RefreshCw, Save } from "lucide-react";
import ExplorerDialog from "./ExplorerDialog";
import ExplorerTree from "./ExplorerTree";
import { explorerActionTone as tone, explorerIconButton } from "./explorer-action-style";
import { canPickExplorerDirectory } from "./explorer-files";
import type { useExplorerProject } from "./useExplorerProject";

const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-sm font-medium text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";
const primary = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md bg-sky-700 px-3 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const iconButton = `${explorerIconButton} ${tone.sky}`;
const importButton = `${explorerIconButton} ${tone.indigo}`;

export default function ExplorerPane({ homeHref, project, hidden, onHide }: {
    homeHref: string;
    project: ReturnType<typeof useExplorerProject>;
    hidden: boolean;
    onHide: () => void;
}) {
    const {
        folder, active, activePath, treeKey, blocked, busy, dirty, canWrite, pending, error, notice, hasOtherDrafts,
        openFolder, openDocument, selectFiles, selectCopy, refreshFiles, reloadCanvas, confirmChange, cancelChange,
    } = project;
    const filesInput = useRef<HTMLInputElement>(null);
    const folderInput = useRef<HTMLInputElement>(null);
    const sqliteInput = useRef<HTMLInputElement>(null);
    const fileActionBlocked = busy || Boolean(pending) || blocked;
    const status = busy ? "Working..." : blocked ? "Editing canvas" : dirty ? (canWrite ? "Unsaved changes" : "Session changes")
        : active?.savedTo === "folder" ? "Saved to folder" : active?.savedTo === "download" ? "Copy downloaded"
            : active?.savedTo === "copy" ? "Canvas copy" : active ? "No changes" : "";
    const restoreLabel = !folder?.directory && activePath ? "Restore canvas copy for document" : "Open canvas copy";

    return (
        <>
            <aside
                id="meldrift-explorer"
                aria-label="Meldrift Explorer"
                data-board-shortcuts="off"
                className={hidden ? "hidden" : active
                    ? "absolute inset-y-0 left-0 z-10 flex w-[min(17rem,82vw)] shrink-0 flex-col overflow-hidden border-r border-neutral-200 bg-white text-neutral-900 shadow-md md:relative md:w-64 md:shadow-none"
                    : "flex h-full w-full shrink-0 flex-col overflow-hidden border-r border-neutral-200 bg-white text-neutral-900 md:w-64"}
            >
                <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-2">
                    <a href={homeHref} aria-label="Back to Meldrift" title="Back to Meldrift" className={iconButton}>
                        <ArrowLeft aria-hidden="true" className="size-4" />
                    </a>
                    <h1 className="min-w-0 flex-1 truncate text-sm font-semibold" title={folder?.tree.name}>
                        {folder?.tree.name ?? "Meldrift Explorer"}
                    </h1>
                    {active && (
                        <button type="button" className={iconButton} aria-label="Hide files" title="Hide files" onClick={onHide}>
                            <PanelLeftClose aria-hidden="true" className="size-4" />
                        </button>
                    )}
                </div>
                <div className="flex flex-wrap gap-2 border-b border-neutral-200 p-3">
                    <button type="button" className={button} disabled={fileActionBlocked} onClick={() => {
                        if (canPickExplorerDirectory()) {
                            openFolder();
                        } else {
                            folderInput.current?.click();
                        }
                    }}>
                        <FolderOpen aria-hidden="true" className="size-4" /> Open folder
                    </button>
                    <button type="button" className={importButton} title="Open Markdown files" aria-label="Open Markdown files" disabled={fileActionBlocked} onClick={() => filesInput.current?.click()}>
                        <Files aria-hidden="true" className="size-4" />
                    </button>
                    <button type="button" className={importButton} title={restoreLabel} aria-label={restoreLabel} disabled={fileActionBlocked} onClick={() => sqliteInput.current?.click()}>
                        <Database aria-hidden="true" className="size-4" />
                    </button>
                    {folder?.directory && (
                        <button type="button" className={iconButton} title="Refresh files" aria-label="Refresh files" disabled={fileActionBlocked} onClick={refreshFiles}>
                            <RefreshCw aria-hidden="true" className="size-4" />
                        </button>
                    )}
                    <input ref={filesInput} aria-label="Choose Markdown files" type="file" multiple accept=".md,.markdown,text/markdown" className="hidden" onChange={selectFiles} />
                    <input ref={(node) => { folderInput.current = node; node?.setAttribute("webkitdirectory", ""); }} aria-label="Choose folder" type="file" multiple className="hidden" onChange={selectFiles} />
                    <input ref={sqliteInput} aria-label="Choose canvas SQLite file" type="file" accept=".sqlite,.sqlite3,.db" className="hidden" onChange={selectCopy} />
                </div>
                {folder && (
                    <div className="min-h-0 flex-1 overflow-auto">
                        <ExplorerTree key={treeKey} data={folder.tree} activePath={activePath} busy={busy || Boolean(pending)} onOpen={openDocument} />
                        {folder.tree.entries.size === 1 && <p className="px-4 text-sm text-neutral-500">No Markdown files</p>}
                    </div>
                )}
                {(active || status || error || notice) && (
                    <div className="space-y-2 border-t border-neutral-200 p-3">
                        {active && (
                            <div className="flex flex-wrap items-center gap-2">
                                {canWrite && (
                                    <button type="button" className={primary} disabled={fileActionBlocked || (!dirty && active.savedTo === "folder")} onClick={project.save}>
                                        <Save aria-hidden="true" className="size-4" /> Save canvas
                                    </button>
                                )}
                                <button type="button" className={canWrite ? iconButton : button} aria-label="Download canvas copy" title="Download canvas copy" disabled={fileActionBlocked} onClick={project.download}>
                                    <Download aria-hidden="true" className="size-4" />
                                    {!canWrite && "Download canvas"}
                                </button>
                                {canWrite && (
                                    <button type="button" className={iconButton} title="Reload canvas from disk" aria-label="Reload canvas from disk" disabled={fileActionBlocked} onClick={reloadCanvas}>
                                        <RefreshCw aria-hidden="true" className="size-4" />
                                    </button>
                                )}
                            </div>
                        )}
                        <p role="status" className="text-xs text-neutral-500">{status}</p>
                        {hasOtherDrafts && <p className="text-xs text-neutral-500">Other documents have session changes</p>}
                        {notice && <p className="text-xs text-neutral-700">{notice}</p>}
                        {error && !pending && <p role="alert" className="break-words text-sm text-rose-700">{error}</p>}
                        {project.canDiscardFailedSwitch && !pending && (
                            <button type="button" className={button} onClick={project.requestDiscardFailedSwitch} disabled={fileActionBlocked}>
                                Open without saving
                            </button>
                        )}
                    </div>
                )}
            </aside>
            {pending && (
                <ExplorerDialog title="Unsaved canvas changes" onClose={cancelChange}>
                    <div className="space-y-3 p-4">
                        {pending.otherDrafts && <p className="text-sm text-neutral-700">Other documents have unsaved session changes.</p>}
                        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={button} disabled={busy} onClick={cancelChange}>Cancel</button>
                            <button type="button" className={button} disabled={busy} onClick={() => confirmChange(false)}>Discard and open</button>
                            {pending.allowSave && dirty && (
                                <button type="button" className={primary} disabled={busy} onClick={() => confirmChange(true)}>
                                    {canWrite ? "Save and open" : "Download and open"}
                                </button>
                            )}
                        </div>
                    </div>
                </ExplorerDialog>
            )}
        </>
    );
}
