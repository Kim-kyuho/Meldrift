import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { resolveCardInteractionMode, type CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { DiagramFit } from "./mermaid-layout";
import type { MermaidCardData, SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

export type { MermaidCardData };

const DRAG_MOVE_THRESHOLD = 4;

type UseMermaidCardOptions = {
    mermaid: MermaidCardData;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
    onPermissionDenied?: () => void;
    onUpdate: (
        id: number,
        boardId: number,
        source: string,
        x: number,
        y: number,
        width: number,
        height: number,
    ) => void;
    onInsert: (
        tempId: number,
        boardId: number,
        source: string,
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
    ) => void;
    onDelete: (id: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
};

export function useMermaidCard({
    mermaid,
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
}: UseMermaidCardOptions) {
    const cardMode = resolveCardInteractionMode(mode, isEditing);
    const isSelected = cardMode === "selected";
    const isContentEditing = cardMode === "editing";
    const isActive = cardMode !== "idle";

    const [source, setSource] = useState(mermaid.source);
    const [cardState, setCardState] = useState({
        x: mermaid.x,
        y: mermaid.y,
        width: mermaid.width,
        height: mermaid.height,
    });
    const [syncedPosition, setSyncedPosition] = useState({
        x: mermaid.x,
        y: mermaid.y,
        width: mermaid.width,
        height: mermaid.height,
        source: mermaid.source,
    });
    if (
        !isActive
        && (
            syncedPosition.x !== mermaid.x
            || syncedPosition.y !== mermaid.y
            || syncedPosition.width !== mermaid.width
            || syncedPosition.height !== mermaid.height
            || syncedPosition.source !== mermaid.source
        )
    ) {
        setSyncedPosition({
            x: mermaid.x,
            y: mermaid.y,
            width: mermaid.width,
            height: mermaid.height,
            source: mermaid.source,
        });
        setCardState({
            x: mermaid.x,
            y: mermaid.y,
            width: mermaid.width,
            height: mermaid.height,
        });
        setSource(mermaid.source);
    }
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

    const sourceRef = useRef(source);
    const cardStateRef = useRef(cardState);
    const dragOriginRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        sourceRef.current = source;
    }, [source]);

    useEffect(() => {
        cardStateRef.current = cardState;
    }, [cardState]);

    const insertMermaid = useCallback(() => {
        const latestCardState = cardStateRef.current;

        onInsert(
            mermaid.id,
            mermaid.boardId,
            sourceRef.current,
            Math.round(latestCardState.x),
            Math.round(latestCardState.y),
            mermaid.z,
            Math.round(latestCardState.width),
            Math.round(latestCardState.height),
        );
    }, [mermaid.boardId, mermaid.id, mermaid.z, onInsert]);

    const updateMermaid = useCallback(() => {
        const latestCardState = cardStateRef.current;

        onUpdate(
            mermaid.id,
            mermaid.boardId,
            sourceRef.current,
            Math.round(latestCardState.x),
            Math.round(latestCardState.y),
            Math.round(latestCardState.width),
            Math.round(latestCardState.height),
        );
    }, [mermaid.boardId, mermaid.id, onUpdate]);

    const saveMermaidDraft = useCallback(() => {
        if (mermaid.id < 0) {
            insertMermaid();
            return;
        }

        updateMermaid();
    }, [insertMermaid, mermaid.id, updateMermaid]);

    const finishEditing = useCallback(() => {
        saveMermaidDraft();
        onEditingClear();
    }, [onEditingClear, saveMermaidDraft]);

    const selectMermaid = useCallback(() => {
        if (!canEdit) {
            return;
        }
        onSelect?.();
    }, [canEdit, onSelect]);

    const editMermaid = useCallback(() => {
        if (!canEdit) {
            onPermissionDenied();
            return;
        }

        onEditing();
    }, [canEdit, onEditing, onPermissionDenied]);

    useOutsideCardPress(isActive, `.mermaid-rnd-${mermaid.id}`, (startedOutside) => {
        if (startedOutside) {
            finishEditing();
        }
    });

    useEffect(() => {
        if (!isSelected || deleteDialogOpen) {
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
                event.preventDefault();
                finishEditing();
                return;
            }
            if (
                event.key === "Enter"
                && !event.metaKey
                && !event.ctrlKey
                && !event.altKey
                && !event.shiftKey
            ) {
                const target = event.target instanceof Element ? event.target : null;
                if (target?.closest("button, input, textarea, select, .cm-editor")) {
                    return;
                }
                event.preventDefault();
                editMermaid();
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [deleteDialogOpen, editMermaid, finishEditing, isSelected]);

    const gesture = useCardPointerGesture({
        mode: cardMode,
        canEdit,
        onSelect: selectMermaid,
        onEdit: editMermaid,
    });

    const handleDragStart = (_event: RndDragEvent, data: DraggableData) => {
        dragOriginRef.current = { x: data.x, y: data.y };
    };

    const handleDrag = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const nextCardState = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        onGeometryChange?.(nextCardState);
    };

    const handleDragStop = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        dragOriginRef.current = null;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const nextCardState = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        onGeometryChange?.(nextCardState);
    };

    const handleResizeStart = () => {
        gesture.markDragged();
    };

    const handleResizeStop: RndResizeCallback = (_event, _direction, ref, _delta, position) => {
        gesture.markDragged();
        const nextCardState = {
            x: position.x,
            y: position.y,
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };

        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        onGeometryChange?.(nextCardState);
    };

    const fitCard = useCallback((fit: DiagramFit) => {
        const current = cardStateRef.current;
        const nextCardState = {
            x: Math.max(0, Math.round(current.x + fit.dx)),
            y: Math.max(0, Math.round(current.y + fit.dy)),
            width: fit.width,
            height: fit.height,
        };
        if (Object.entries(nextCardState).every(([key, value]) => current[key as keyof typeof current] === value)) {
            return;
        }
        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        onGeometryChange?.(nextCardState);
    }, [onGeometryChange]);

    const openDeleteDialog = () => {
        setDeleteDialogOpen(true);
    };

    const closeDeleteDialog = () => {
        setDeleteDialogOpen(false);
    };

    const confirmDelete = () => {
        onDelete(mermaid.id);
        onEditingClear();
        setDeleteDialogOpen(false);
    };

    return {
        cardMode,
        isSelected,
        isContentEditing,
        isActive,
        cardState,
        source,
        setSource,
        isEditing: isContentEditing,
        deleteDialogOpen,
        selectMermaid,
        editMermaid,
        finishEditing,
        handlePointerDown: gesture.handlePointerDown,
        handlePointerMove: gesture.handlePointerMove,
        handlePointerUp: gesture.handlePointerUp,
        handlePointerCancel: gesture.handlePointerCancel,
        handleClick: gesture.handleClick,
        handleDoubleClick: gesture.handleDoubleClick,
        handleDragStart,
        handleDrag,
        handleDragStop,
        handleResizeStart,
        handleResizeStop,
        fitCard,
        openDeleteDialog,
        closeDeleteDialog,
        confirmDelete,
    };
}
