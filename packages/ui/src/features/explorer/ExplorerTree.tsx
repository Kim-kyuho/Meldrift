import { dragAndDropFeature, hotkeysCoreFeature, selectionFeature, syncDataLoaderFeature } from "@headless-tree/core";
import { useTree } from "@headless-tree/react";
import { ChevronRight, File, FileCode, FileImage, FileText, Folder, FolderOpen, GripVertical } from "lucide-react";
import { useEffect, useEffectEvent, type ComponentProps, type ReactNode } from "react";
import { useExplorerTouchDrag } from "./useExplorerTouchDrag";

export type ExplorerEntryStatus = {
    badge?: "A" | "M" | "D" | "R";
    deleted?: boolean;
    muted?: boolean;
    title?: string;
};

type EntryBase = { name: string; path: string; status?: ExplorerEntryStatus };
type DocumentEntry<T> = EntryBase & { kind: "markdown" | "code" | "image"; file: T };
type FileEntry<T> = EntryBase & { kind: "file"; file?: T };
type DirectoryEntry<T> = EntryBase & { kind: "directory"; file?: T; children: string[] };

export type ExplorerTreeEntry<T> = DocumentEntry<T> | FileEntry<T> | DirectoryEntry<T>;
export type ExplorerDirectoryEntry<T> = DirectoryEntry<T>;

export type ExplorerMove<T> = {
    canMove: (entry: ExplorerTreeEntry<T>) => boolean;
    canDrop: (source: ExplorerTreeEntry<T>, destination: DirectoryEntry<T>) => boolean;
    onMove: (source: ExplorerTreeEntry<T>, destination: DirectoryEntry<T>) => Promise<boolean>;
};

type RootDropProps = Pick<ComponentProps<"button">, "onDragOver" | "onDrop"> & {
    "data-drop-target": string;
    "data-drop-active"?: true;
};

type ExplorerTreeProps<T> = {
    label: string;
    data: { entries: Map<string, ExplorerTreeEntry<T>> };
    activePath?: string;
    busy: boolean;
    onOpen: (entry: DocumentEntry<T>) => void;
    onFolder: (id: string) => void;
    onExpand: (id: string) => void;
    move?: ExplorerMove<T>;
    renderToolbar: (rootDrop: RootDropProps) => ReactNode;
    selectedPath?: string;
};

const itemClass = "flex min-h-8 w-full min-w-0 select-none items-center gap-1 rounded-md pr-2 text-left text-sm text-black [-webkit-touch-callout:none] hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-700 aria-selected:bg-sky-100";
const dropRing = "ring-2 ring-inset ring-sky-500";
const badgeTone: Record<NonNullable<ExplorerEntryStatus["badge"]>, string> = {
    A: "text-emerald-700",
    M: "text-amber-700",
    D: "text-rose-700",
    R: "text-sky-700",
};

function entryIcon<T>(entry: ExplorerTreeEntry<T>, expanded: boolean) {
    if (entry.kind === "directory") {
        return expanded ? FolderOpen : Folder;
    }
    if (entry.kind === "code") {
        return FileCode;
    }
    if (entry.kind === "image") {
        return FileImage;
    }
    return entry.kind === "markdown" ? FileText : File;
}

export default function ExplorerTree<T>({
    label,
    data,
    activePath,
    busy,
    onOpen,
    onFolder,
    onExpand,
    move,
    renderToolbar,
    selectedPath,
}: ExplorerTreeProps<T>) {
    const canMove = (entry: ExplorerTreeEntry<T> | undefined) => Boolean(entry && move?.canMove(entry));
    const tree = useTree<ExplorerTreeEntry<T>>({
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
            if (entry.kind === "markdown" || entry.kind === "code" || entry.kind === "image") {
                onOpen(entry);
            } else if (entry.kind === "directory") {
                onFolder(entry.path);
            }
        },
        canDrag: (items) => {
            return !busy
                && items.length === 1
                && canMove(items[0].getItemData());
        },
        canDrop: (items, { item }) => {
            const source = items[0]?.getItemData();
            const destination = item.getItemData();
            if (!move || busy || items.length !== 1 || !source || destination.kind !== "directory") {
                return false;
            }
            return move.canDrop(source, destination) && !item.isDescendentOf(source.path);
        },
        onDrop: async ([item], { item: destination }) => {
            const target = destination.getItemData();
            if (!move || target.kind !== "directory") {
                return;
            }
            const moved = await move.onMove(item.getItemData(), target);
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

    const touchDrag = useExplorerTouchDrag({
        canDrag: (id) => tree.getConfig().canDrag?.([tree.getItemInstance(id)]) ?? false,
        canDrop: (id, targetId) => {
            return tree.getConfig().canDrop?.([tree.getItemInstance(id)], { item: tree.getItemInstance(targetId) }) ?? false;
        },
        onDrop: (id, targetId) => {
            void tree.getConfig().onDrop?.([tree.getItemInstance(id)], { item: tree.getItemInstance(targetId) });
        },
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
    const dragEntry = draggedItems?.[0]?.getItemData();
    const rootEntry = data.entries.get("");
    const canDropOnRoot = Boolean(!busy
        && move
        && dragEntry
        && rootEntry?.kind === "directory"
        && move.canDrop(dragEntry, rootEntry));
    const touchDraggingEntry = touchDrag.draggingId ? data.entries.get(touchDrag.draggingId) : undefined;

    return (
        <>
            {renderToolbar({
                "data-drop-target": "",
                "data-drop-active": touchDrag.targetId === "" ? true : undefined,
                onDragOver: (event) => {
                    if (!canDropOnRoot) {
                        return;
                    }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                },
                onDrop: (event) => {
                    if (!canDropOnRoot || !move || !dragEntry || rootEntry?.kind !== "directory") {
                        return;
                    }
                    event.preventDefault();
                    void move.onMove(dragEntry, rootEntry);
                },
            })}
            <div className={`min-h-0 flex-1 overflow-auto ${touchDrag.draggingId ? "touch-none select-none" : ""}`}>
                <div
                    {...tree.getContainerProps()}
                    aria-label={label}
                    aria-busy={busy}
                    className="min-h-full space-y-0.5 p-2"
                >
                    {tree.getItems().map((item) => {
                        const entry = data.entries.get(item.getId());
                        if (!entry) {
                            return null;
                        }

                        const isFolder = entry.kind === "directory";
                        const Icon = entryIcon(entry, item.isExpanded());
                        const itemProps = item.getProps();
                        const dropAllowed = draggedItems && tree.getConfig().canDrop?.(draggedItems, { item });
                        const targeted = (dropAllowed && item.isDragTarget()) || touchDrag.targetId === entry.path;
                        const dragged = touchDrag.draggingId === entry.path;
                        const movable = !busy && canMove(entry);
                        const muted = entry.kind === "file" || entry.status?.muted || entry.status?.deleted;
                        return (
                            <button
                                type="button"
                                key={entry.path}
                                {...itemProps}
                                data-drop-target={entry.path}
                                onPointerDown={(event) => {
                                    if (event.pointerType === "touch" || event.pointerType === "pen") {
                                        event.currentTarget.draggable = false;
                                    } else if (movable) {
                                        event.currentTarget.draggable = true;
                                    }
                                    itemProps.onPointerDown?.(event);
                                }}
                                onClick={(event) => {
                                    if (touchDrag.shouldSuppressClick()) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        return;
                                    }
                                    itemProps.onClick?.(event);
                                }}
                                onTouchStart={(event) => {
                                    const target = event.target instanceof Element ? event.target : null;
                                    const immediate = Boolean(target?.closest("[data-touch-drag-handle='true']"));
                                    touchDrag.start(event, entry.path, immediate);
                                }}
                                onDragStart={(event) => {
                                    if (touchDrag.pending) {
                                        event.preventDefault();
                                    } else {
                                        itemProps.onDragStart?.(event);
                                    }
                                }}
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
                                aria-disabled={entry.kind === "file" ? true : undefined}
                                title={entry.status?.title ?? entry.path}
                                className={`${itemClass} ${targeted ? dropRing : ""} ${dragged ? "opacity-50" : ""} ${muted ? "text-neutral-400" : ""}`}
                                style={{ paddingLeft: Math.min(item.getItemMeta().level, 10) * 12 + 6 }}
                            >
                                {isFolder
                                    ? <ChevronRight aria-hidden="true" className={`size-3 shrink-0 ${item.isExpanded() ? "rotate-90" : ""}`} />
                                    : <span aria-hidden="true" className="w-3 shrink-0" />}
                                <Icon aria-hidden="true" className={`size-4 shrink-0 ${isFolder && !muted ? "text-sky-700" : "text-neutral-500"} ${muted ? "opacity-60" : ""}`} />
                                <span className={`min-w-0 flex-1 truncate ${entry.status?.deleted ? "line-through" : ""}`}>{entry.name}</span>
                                {entry.status?.badge && (
                                    <span
                                        aria-label={`Status ${entry.status.badge}`}
                                        className={`shrink-0 font-mono text-xs font-semibold ${badgeTone[entry.status.badge]}`}
                                    >
                                        {entry.status.badge}
                                    </span>
                                )}
                                {movable && (
                                    <span
                                        aria-hidden="true"
                                        data-touch-drag-handle="true"
                                        className="ml-auto flex h-7 w-6 shrink-0 touch-none items-center justify-center rounded text-neutral-400 active:bg-neutral-200 active:text-neutral-700"
                                    >
                                        <GripVertical className="size-3.5" />
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>
            {touchDraggingEntry && touchDrag.point && (
                <div
                    aria-hidden="true"
                    data-testid="explorer-touch-drag-ghost"
                    className="pointer-events-none fixed z-50 flex max-w-56 items-center gap-1.5 rounded-lg border border-sky-400 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-neutral-900 shadow-lg"
                    style={{
                        left: touchDrag.point.x,
                        top: Math.max(24, touchDrag.point.y - 36),
                        transform: "translate(-50%, -50%)",
                    }}
                >
                    {touchDraggingEntry.kind === "directory"
                        ? <Folder className="size-3.5 shrink-0 text-sky-700" />
                        : <FileText className="size-3.5 shrink-0 text-neutral-500" />}
                    <span className="truncate">{touchDraggingEntry.name}</span>
                </div>
            )}
        </>
    );
}
