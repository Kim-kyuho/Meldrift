import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import { noop } from "../../internal/noop";
import type { TableCardData as BoardTable, SelectionRect } from "@meldrift/core/cards";
import { TableSource } from "@meldrift/core/table-card";
import { getTableCardMinHeight, getTableCardMinWidth } from "./table-layout";
import {
    resolveCardInteractionMode,
    type CardInteractionMode,
} from "../../shared/card-interaction";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";

const DRAG_MOVE_THRESHOLD = 4;

type UseTableCardOptions<T extends BoardTable> = {
    table: T;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
    onPermissionDenied?: () => void;
    onInsert: (table: T) => void;
    onUpdate: (table: T) => void;
    onDelete: (id: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
};

export function useTableCard<T extends BoardTable>({
    table,
    canEdit = true,
    mode,
    isEditing,
    onSelect,
    onEditing,
    onEditingClear,
    onPermissionDenied = noop,
    onInsert,
    onUpdate,
    onDelete,
    onGeometryChange,
}: UseTableCardOptions<T>) {
    const resolvedMode = resolveCardInteractionMode(mode, isEditing);
    const isSelected = resolvedMode === "selected";
    const isContentEditing = resolvedMode === "editing";
    const isActive = resolvedMode !== "idle";

    const [source, setSource] = useState<TableSource>(table.source);
    const [cardState, setCardState] = useState({
        x: table.x,
        y: table.y,
        width: table.width,
        height: table.height,
    });
    const [syncedPosition, setSyncedPosition] = useState({
        x: table.x,
        y: table.y,
        width: table.width,
        height: table.height,
        source: table.source,
    });
    if (
        !isActive
        && (
            syncedPosition.x !== table.x
            || syncedPosition.y !== table.y
            || syncedPosition.width !== table.width
            || syncedPosition.height !== table.height
            || syncedPosition.source !== table.source
        )
    ) {
        setSyncedPosition({
            x: table.x,
            y: table.y,
            width: table.width,
            height: table.height,
            source: table.source,
        });
        setCardState({
            x: table.x,
            y: table.y,
            width: table.width,
            height: table.height,
        });
        setSource(table.source);
    }
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const sourceRef = useRef(source);
    const cardStateRef = useRef(cardState);
    const dragStartRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        sourceRef.current = source;
    }, [source]);

    useEffect(() => {
        cardStateRef.current = cardState;
    }, [cardState]);

    const saveTable = useCallback(() => {
        const current = cardStateRef.current;
        const nextTable: T = {
            ...table,
            source: sourceRef.current,
            x: Math.round(current.x),
            y: Math.round(current.y),
            width: Math.max(Math.round(current.width), getTableCardMinWidth(sourceRef.current.columns.length)),
            height: Math.max(Math.round(current.height), getTableCardMinHeight(sourceRef.current.rows)),
        };

        if (table.id < 0) {
            onInsert(nextTable);
            return;
        }

        onUpdate(nextTable);
    }, [onInsert, onUpdate, table]);

    const selectTable = useCallback(() => {
        if (!canEdit) {
            return;
        }
        (onSelect ?? onEditing)();
    }, [canEdit, onEditing, onSelect]);

    const editTable = useCallback(() => {
        if (!canEdit) {
            onPermissionDenied();
            return;
        }
        onEditing();
    }, [canEdit, onEditing, onPermissionDenied]);

    const gesture = useCardPointerGesture({
        mode: resolvedMode,
        canEdit,
        onSelect: selectTable,
        onEdit: editTable,
    });

    useOutsideCardPress(isActive, `.table-rnd-${table.id}`, (startedOutside) => {
        if (startedOutside) {
            saveTable();
            onEditingClear();
        }
    });

    useEffect(() => {
        if (!isActive || deleteDialogOpen) {
            return;
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
                return;
            }
            if (document.querySelector('[aria-modal="true"], dialog[open]')) {
                return;
            }
            if (event.key === "Escape") {
                const target = event.target instanceof Element ? event.target : null;
                if (isContentEditing && target?.closest("input, textarea")) {
                    // 셀 편집 중 Escape는 먼저 테이블 엔진의 셀 취소로 넘긴다.
                    return;
                }
                event.preventDefault();
                if (isContentEditing && onSelect) {
                    if (table.id > 0) {
                        saveTable();
                    }
                    onSelect();
                } else {
                    saveTable();
                    onEditingClear();
                }
                return;
            }
            if (
                event.key === "Enter"
                && isSelected
                && !event.metaKey
                && !event.ctrlKey
                && !event.altKey
                && !event.shiftKey
            ) {
                const target = event.target instanceof Element ? event.target : null;
                if (target?.closest("button, input, textarea, select, [contenteditable='true']")) {
                    return;
                }
                event.preventDefault();
                editTable();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [deleteDialogOpen, editTable, isActive, isContentEditing, isSelected, onEditingClear, onSelect, saveTable]);

    const handleDragStart = (_event: RndDragEvent, data: DraggableData) => {
        dragStartRef.current = { x: data.x, y: data.y };
    };

    const handleDrag = (_event: RndDragEvent, data: DraggableData) => {
        const start = dragStartRef.current;
        if (start && Math.hypot(data.x - start.x, data.y - start.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const next = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = next;
        setCardState(next);
        onGeometryChange?.(next);
    };

    const handleDragStop = (_event: RndDragEvent, data: DraggableData) => {
        const start = dragStartRef.current;
        dragStartRef.current = null;
        if (start && Math.hypot(data.x - start.x, data.y - start.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const next = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = next;
        setCardState(next);
        onGeometryChange?.(next);
    };

    const handleResizeStart = () => {
        gesture.markDragged();
    };

    const handleResizeStop: RndResizeCallback = (_event, _direction, ref, _delta, position) => {
        gesture.markDragged();
        const next = {
            x: position.x,
            y: position.y,
            width: Math.max(ref.offsetWidth, getTableCardMinWidth(sourceRef.current.columns.length)),
            height: Math.max(ref.offsetHeight, getTableCardMinHeight(sourceRef.current.rows)),
        };
        cardStateRef.current = next;
        setCardState(next);
        onGeometryChange?.(next);
    };

    const confirmDelete = () => {
        onDelete(table.id);
        onEditingClear();
        setDeleteDialogOpen(false);
    };

    return {
        mode: resolvedMode,
        isSelected,
        isContentEditing,
        isActive,
        source,
        setSource,
        cardState,
        deleteDialogOpen,
        selectTable,
        editTable,
        gesture,
        handleDragStart,
        handleDrag,
        handleDragStop,
        handleResizeStart,
        handleResizeStop,
        openDeleteDialog: () => {
            setDeleteDialogOpen(true);
        },
        closeDeleteDialog: () => setDeleteDialogOpen(false),
        confirmDelete,
    };
}
