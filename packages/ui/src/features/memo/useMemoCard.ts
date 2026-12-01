import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { resolveCardInteractionMode, type CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { MemoCardData, SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

export type { MemoCardData };

const DRAG_MOVE_THRESHOLD = 4;

type UseMemoCardOptions = {
    memo: MemoCardData;
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
    onFocus?: () => void;
    onPermissionDenied?: () => void;
    onInsert: (
        tempId: number,
        boardId: number,
        content: string,
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
        color: string
    ) => void;
    onUpdate: (
        id: number,
        boardId: number,
        content: string,
        x: number,
        y: number,
        width: number,
        height: number,
        color: string
    ) => void;
    onDelete: (id: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
};

export function useMemoCard({
    memo,
    canEdit = true,
    mode,
    isEditing,
    onSelect,
    onEditing,
    onEditingClear,
    onFocus = noop,
    onPermissionDenied = noop,
    onInsert,
    onUpdate,
    onDelete,
    onGeometryChange,
}: UseMemoCardOptions) {
    const cardMode = resolveCardInteractionMode(mode, isEditing);
    const isSelected = cardMode === "selected";
    const isContentEditing = cardMode === "editing";
    const isActive = cardMode !== "idle";

    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const memoFocusRef = useRef<HTMLDivElement | null>(null);
    const dragOriginRef = useRef<{ x: number; y: number } | null>(null);

    const [memoState, setMemoState] = useState({
        x: memo.x,
        y: memo.y,
        width: memo.width ?? 300,
        height: memo.height ?? 200,
    });
    const memoStateRef = useRef(memoState);
    useEffect(() => {
        memoStateRef.current = memoState;
    }, [memoState]);

    const [syncedFrame, setSyncedFrame] = useState({
        x: memo.x,
        y: memo.y,
        width: memo.width ?? 300,
        height: memo.height ?? 200,
    });
    const nextMemoWidth = memo.width ?? 300;
    const nextMemoHeight = memo.height ?? 200;
    if (
        !isActive
        && (
            syncedFrame.x !== memo.x
            || syncedFrame.y !== memo.y
            || syncedFrame.width !== nextMemoWidth
            || syncedFrame.height !== nextMemoHeight
        )
    ) {
        const nextFrame = {
            x: memo.x,
            y: memo.y,
            width: nextMemoWidth,
            height: nextMemoHeight,
        };
        setSyncedFrame(nextFrame);
        setMemoState(nextFrame);
    }

    const [memoContent, setMemoContent] = useState(memo.content);
    const [memoColor, setMemoColor] = useState(memo.color);
    const [syncedContent, setSyncedContent] = useState({ content: memo.content, color: memo.color });
    if (!isActive && (syncedContent.content !== memo.content || syncedContent.color !== memo.color)) {
        setSyncedContent({ content: memo.content, color: memo.color });
        setMemoContent(memo.content);
        setMemoColor(memo.color);
    }

    const memoContentRef = useRef(memoContent);
    const memoColorRef = useRef(memoColor);
    useEffect(() => {
        memoContentRef.current = memoContent;
        memoColorRef.current = memoColor;
    }, [memoContent, memoColor]);

    const insertMemo = useCallback(() => {
        const current = memoStateRef.current;
        onInsert(
            memo.id,
            memo.boardId,
            memoContentRef.current,
            Math.round(current.x),
            Math.round(current.y),
            memo.z,
            Math.round(current.width),
            Math.round(current.height),
            memoColorRef.current
        );
    }, [memo.id, memo.boardId, memo.z, onInsert]);

    const updateMemo = useCallback(() => {
        const current = memoStateRef.current;
        onUpdate(
            memo.id,
            memo.boardId,
            memoContentRef.current,
            Math.round(current.x),
            Math.round(current.y),
            Math.round(current.width),
            Math.round(current.height),
            memoColorRef.current
        );
    }, [memo.id, memo.boardId, onUpdate]);

    const saveMemo = useCallback(() => {
        if (memo.id < 0) {
            insertMemo();
            return;
        }

        updateMemo();
    }, [insertMemo, memo.id, updateMemo]);

    const selectMemo = useCallback(() => {
        if (!canEdit) {
            return;
        }
        onFocus();
        onSelect?.();
    }, [canEdit, onFocus, onSelect]);

    const editMemo = useCallback(() => {
        if (!canEdit) {
            onPermissionDenied();
            return;
        }

        onEditing();
        onFocus();

        window.setTimeout(() => {
            memoFocusRef.current?.focus();
        }, 0);
    }, [canEdit, onEditing, onFocus, onPermissionDenied]);

    useOutsideCardPress(isActive, `.memo-rnd-${memo.id}`, (startedOutside) => {
        if (isActive && startedOutside) {
            saveMemo();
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
                event.preventDefault();
                if (isContentEditing && onSelect) {
                    if (memo.id > 0) {
                        saveMemo();
                    }
                    onSelect();
                } else {
                    saveMemo();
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
                editMemo();
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [deleteDialogOpen, editMemo, isActive, isContentEditing, isSelected, onEditingClear, onSelect, saveMemo]);

    const gesture = useCardPointerGesture({
        mode: cardMode,
        canEdit,
        onSelect: selectMemo,
        onEdit: editMemo,
    });

    const handleDragStart = (_event: RndDragEvent, data: DraggableData) => {
        dragOriginRef.current = { x: data.x, y: data.y };
    };

    const handleDrag = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const next = { ...memoStateRef.current, x: data.x, y: data.y };
        memoStateRef.current = next;
        setMemoState(next);
        onGeometryChange?.(next);
    };

    const handleDragStop = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        dragOriginRef.current = null;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const next = { ...memoStateRef.current, x: data.x, y: data.y };
        memoStateRef.current = next;
        setMemoState(next);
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
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };
        memoStateRef.current = next;
        setMemoState(next);
        onGeometryChange?.(next);
    };

    const openDeleteDialog = () => {
        setDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        onDelete(memo.id);
        onEditingClear();
        setDeleteDialogOpen(false);
    };

    const closeDeleteDialog = () => {
        setDeleteDialogOpen(false);
    };

    return {
        cardMode,
        isSelected,
        isContentEditing,
        isActive,
        memoColor,
        setMemoColor,
        isEditing: isContentEditing,
        memoFocusRef,
        memoState,
        memoContent,
        setMemoContent,
        deleteDialogOpen,
        selectMemo,
        editMemo,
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
        openDeleteDialog,
        confirmDelete,
        closeDeleteDialog,
    };
}
