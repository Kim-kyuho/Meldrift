import { dragAndDropFeature, hotkeysCoreFeature, selectionFeature, syncDataLoaderFeature } from "@headless-tree/core";
import { useTree } from "@headless-tree/react";
import { ChevronRight, FileText, Folder, FolderOpen } from "lucide-react";
import { useEffect, useEffectEvent, type ComponentProps, type ReactNode } from "react";
import type { DriveFile } from "./drive-api";

type DocumentEntry = { name: string; path: string; kind: "markdown"; file: DriveFile };
type DirectoryEntry = { name: string; path: string; kind: "directory"; file?: DriveFile; children: string[] };

export type ExplorerTreeEntry = DocumentEntry | DirectoryEntry;

type ExplorerTreeProps = {
    data: { entries: Map<string, ExplorerTreeEntry> };
    root: DriveFile;
    activePath?: string;
    busy: boolean;
    onOpen: (entry: DocumentEntry) => void;
    onFolder: (id: string) => void;
    onExpand: (id: string) => void;
    onMove: (id: string, parentId: string) => Promise<boolean>;
    renderToolbar: (rootDrop: Pick<ComponentProps<"button">, "onDragOver" | "onDrop">) => ReactNode;
    selectedPath?: string;
};

const itemClass = "flex min-h-8 w-full min-w-0 items-center gap-1 rounded-md pr-2 text-left text-sm text-black hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-700 aria-selected:bg-sky-100";

export default function ExplorerTree({
    data,
    root,
    activePath,
    busy,
    onOpen,
    onFolder,
    onExpand,
    onMove,
    renderToolbar,
    selectedPath,
}: ExplorerTreeProps) {
    const tree = useTree<ExplorerTreeEntry>({
        rootItemId: "",
        indent: 12,
        canReorder: false,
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
            if (busy) {
                return;
            }
            if (entry.kind === "markdown") {
                onOpen(entry);
            } else {
                onFolder(entry.path);
            }
        },
        canDrag: (items) => {
            return !busy
                && items.length === 1
                && items[0].getItemData().file?.capabilities?.canMoveItemWithinDrive === true;
        },
        canDrop: (items, { item }) => {
            const source = items[0]?.getItemData();
            const destination = item.getItemData();
            if (busy || items.length !== 1 || !source?.file || destination.kind !== "directory") {
                return false;
            }

            const parent = destination.file ?? root;
            return parent.capabilities?.canAddChildren === true
                && !source.file.parents?.includes(parent.id)
                && source.file.id !== parent.id
                && !item.isDescendentOf(source.path);
        },
        onDrop: async ([item], { item: destination }) => {
            const parent = destination.getItemData().file ?? root;
            const moved = await onMove(item.getId(), parent.id);
            if (moved && destination.getId()) {
                destination.expand();
            }
        },
        createForeignDragObject: ([item]) => ({
            format: "application/x-meldrift-drive-item",
            data: item.getId(),
            effectAllowed: "move",
        }),
        features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature, dragAndDropFeature],
    });

    useEffect(() => {
        const focused = tree.getState().focusedItem;
        if (focused && !data.entries.has(focused)) {
            tree.setState((state) => ({ ...state, focusedItem: null }));
        }
        tree.rebuildTree();
    }, [data, tree]);

    const loadExpanded = useEffectEvent((ids: string[]) => ids.forEach(onExpand));
    const expanded = tree.getState().expandedItems;
    useEffect(() => {
        loadExpanded(expanded);
    }, [expanded]);

    const draggedItems = tree.getState().dnd?.draggedItems;
    const dragItem = draggedItems?.[0]?.getItemData().file;
    const canDropOnRoot = !busy
        && dragItem
        && root.capabilities?.canAddChildren === true
        && !dragItem.parents?.includes(root.id);

    return (
        <>
            {renderToolbar({
                onDragOver: (event) => {
                    if (!canDropOnRoot) {
                        return;
                    }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                },
                onDrop: (event) => {
                    if (!canDropOnRoot || !dragItem) {
                        return;
                    }
                    event.preventDefault();
                    void onMove(dragItem.id, root.id);
                },
            })}
            <div className="min-h-0 flex-1 overflow-auto">
                <div
                    {...tree.getContainerProps()}
                    aria-label="Markdown files"
                    aria-busy={busy}
                    className="min-h-full space-y-0.5 p-2"
                >
                    {tree.getItems().map((item) => {
                        const entry = data.entries.get(item.getId());
                        if (!entry) {
                            return null;
                        }

                        const isFolder = entry.kind === "directory";
                        const Icon = isFolder ? (item.isExpanded() ? FolderOpen : Folder) : FileText;
                        const itemProps = item.getProps();
                        const dropAllowed = draggedItems && tree.getConfig().canDrop?.(draggedItems, { item });
                        return (
                            <button
                                type="button"
                                key={entry.path}
                                {...itemProps}
                                onDragOver={(event) => {
                                    if (dropAllowed) {
                                        itemProps.onDragOver?.(event);
                                    } else {
                                        event.stopPropagation();
                                    }
                                }}
                                onDrop={(event) => {
                                    if (dropAllowed) {
                                        void itemProps.onDrop?.(event);
                                    } else {
                                        event.stopPropagation();
                                    }
                                }}
                                aria-selected={selectedPath === entry.path}
                                aria-current={activePath === entry.path ? "page" : undefined}
                                title={entry.path}
                                className={`${itemClass} ${dropAllowed && item.isDragTarget() ? "ring-2 ring-inset ring-sky-500" : ""}`}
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
            </div>
        </>
    );
}
