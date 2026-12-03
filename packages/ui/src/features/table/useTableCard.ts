import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import { noop } from "../../internal/noop";
import type { TableCardData as BoardTable, SelectionRect } from "@meldrift/core/cards";
import { TableSource } from "@meldrift/core/table-card";
import { getTableCardMinHeight, getTableCardMinWidth } from "./table-layout";
import type { CardInteractionMode } from "../../shared/card-interaction";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { useCardKeyboard, type NavigationDirection } from "../../shared/useCardKeyboard";

type UseTableCardOptions<T extends BoardTable> = {
    table: T;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
    onPermissionDenied?: () => void;
    onInsert: (table: T) => void;
    onUpdate: (table: T) => void;
    onDelete: (id: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
    onGeometryPreview?: (geometry: SelectionRect) => void;
    onNavigateMemo?: (direction: NavigationDirection) => boolean;
};

export function useTableCard<T extends BoardTable>({
    table,
    canEdit = true,
    mode = "idle",
    onSelect,
    onEditing,
    onEditingClear,
    onPermissionDenied = noop,
    onInsert,
    onUpdate,
    onDelete,
    onGeometryChange,
    onGeometryPreview,
    onNavigateMemo,
}: UseTableCardOptions<T>) {
    const isSelected = mode === "selected";
    const isContentEditing = mode === "editing";
    const isActive = mode !== "idle";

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

    const editTable = () => {
        if (!canEdit) {
            onPermissionDenied();
            return;
        }
        onEditing();
    };

    useOutsideCardPress(isActive, `.table-rnd-${table.id}`, (startedOutside) => {
        if (startedOutside) {
            saveTable();
            onEditingClear();
        }
    });

    useCardKeyboard({
        enabled: isActive && !deleteDialogOpen,
        onEscape: () => {
            if (isContentEditing && onSelect) {
                if (table.id > 0) {
                    saveTable();
                }
                onSelect();
                return;
            }
            saveTable();
            onEditingClear();
        },
        onNavigate: isSelected ? onNavigateMemo : undefined,
        onEnter: isSelected ? editTable : undefined,
        // 셀 편집 중 Escape는 먼저 테이블 엔진의 셀 취소로 넘긴다.
        escapeIgnoreSelector: isContentEditing ? "input, textarea" : undefined,
    });

    const gesture = useCardPointerGesture({
        mode,
        canEdit,
        onSelect: () => onSelect?.(),
        onEdit: editTable,
    });

    const moveTo = (data: DraggableData) => {
        gesture.trackDrag(data);
        const next = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = next;
        setCardState(next);
        return next;
    };

    const resizeTo = (ref: HTMLElement, position: { x: number; y: number }) => {
        const next = {
            x: position.x,
            y: position.y,
            width: Math.max(ref.offsetWidth, getTableCardMinWidth(sourceRef.current.columns.length)),
            height: Math.max(ref.offsetHeight, getTableCardMinHeight(sourceRef.current.rows)),
        };
        cardStateRef.current = next;
        setCardState(next);
        return next;
    };

    const handleDrag = (_event: RndDragEvent, data: DraggableData) => {
        const next = moveTo(data);
        onGeometryPreview?.(next);
    };

    const handleDragStop = (_event: RndDragEvent, data: DraggableData) => {
        const next = moveTo(data);
        onGeometryChange?.(next);
    };

    const handleResize: RndResizeCallback = (_event, _direction, ref, _delta, position) => {
        const next = resizeTo(ref, position);
        onGeometryPreview?.(next);
    };

    const handleResizeStop: RndResizeCallback = (_event, _direction, ref, _delta, position) => {
        const next = resizeTo(ref, position);
        onGeometryChange?.(next);
    };

    const confirmDelete = () => {
        onDelete(table.id);
        onEditingClear();
        setDeleteDialogOpen(false);
    };

    return {
        isSelected,
        isContentEditing,
        isActive,
        source,
        setSource,
        cardState,
        deleteDialogOpen,
        editTable,
        gesture,
        handleDrag,
        handleDragStop,
        handleResize,
        handleResizeStop,
        openDeleteDialog: () => {
            setDeleteDialogOpen(true);
        },
        closeDeleteDialog: () => setDeleteDialogOpen(false),
        confirmDelete,
    };
}
