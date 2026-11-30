import { hotkeysCoreFeature, selectionFeature, syncDataLoaderFeature } from "@headless-tree/core";
import { useTree } from "@headless-tree/react";
import { ChevronRight, FileText, Folder, FolderOpen } from "lucide-react";
import { useEffect, useEffectEvent } from "react";
import type { ExplorerEntry } from "./explorer-files";

type TreeItem = Exclude<ExplorerEntry, { kind: "markdown" }> | { name: string; path: string; kind: "markdown" };

function isMarkdown<T extends TreeItem>(entry: T): entry is T & { kind: "markdown" } {
    return entry.kind === "markdown";
}

export default function ExplorerTree<T extends TreeItem>({ data, activePath, busy, onOpen, onFolder, onExpand, selectedFolder }: {
    data: { entries: Map<string, T> };
    activePath?: string;
    busy: boolean;
    onOpen: (entry: T & { kind: "markdown" }) => void;
    onFolder?: (id: string) => void;
    onExpand?: (id: string) => void;
    selectedFolder?: string;
}) {
    const tree = useTree<T>({
        rootItemId: "",
        getItemName: (item) => item.getItemData().name,
        isItemFolder: (item) => item.getItemData().kind === "directory",
        dataLoader: {
            getItem: (id) => data.entries.get(id)!,
            getChildren: (id) => {
                const entry = data.entries.get(id);
                return entry?.kind === "directory" ? entry.children : [];
            },
        },
        onPrimaryAction: (item) => {
            const entry = item.getItemData();
            if (busy) { return; }
            if (isMarkdown(entry)) { onOpen(entry); }
            else { onFolder?.(entry.path); }
        },
        features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature],
    });
    useEffect(() => {
        const focused = tree.getState().focusedItem;
        if (focused && !data.entries.has(focused)) {
            tree.setState((state) => ({ ...state, focusedItem: null }));
        }
        tree.rebuildTree();
    }, [data, tree]);
    const loadExpanded = useEffectEvent((ids: string[]) => ids.forEach((id) => onExpand?.(id)));
    const expanded = tree.getState().expandedItems;
    useEffect(() => { loadExpanded(expanded); }, [expanded]);

    return (
        <div {...tree.getContainerProps()} aria-label="Markdown files" aria-busy={busy} className="space-y-0.5 p-2">
            {tree.getItems().map((item) => {
                const entry = data.entries.get(item.getId());
                if (!entry) {
                    return null;
                }
                const isFolder = entry.kind === "directory";
                const Icon = isFolder ? (item.isExpanded() ? FolderOpen : Folder) : FileText;
                return (
                    <button
                        type="button"
                        key={entry.path}
                        {...item.getProps()}
                        aria-selected={isFolder ? selectedFolder === entry.path || undefined : activePath === entry.path}
                        aria-current={activePath === entry.path ? "page" : undefined}
                        title={entry.path}
                        className="flex min-h-8 w-full min-w-0 items-center gap-1 rounded-md pr-2 text-left text-sm text-neutral-800 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-700 aria-selected:bg-sky-100"
                        style={{ paddingLeft: Math.min(item.getItemMeta().level, 10) * 12 + 6 }}
                    >
                        {isFolder
                            ? <ChevronRight aria-hidden="true" className={`size-3 shrink-0 ${item.isExpanded() ? "rotate-90" : ""}`} />
                            : <span aria-hidden="true" className="w-3 shrink-0" />}
                        <Icon aria-hidden="true" className={`size-4 shrink-0 ${isFolder ? "text-sky-700" : "text-neutral-500"}`} />
                        <span className="truncate">{entry.name}</span>
                    </button>
                );
            })}
        </div>
    );
}
