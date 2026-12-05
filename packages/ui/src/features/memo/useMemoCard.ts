import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { useCardKeyboard, type NavigationDirection } from "../../shared/useCardKeyboard";
import type { CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { MemoCardData, SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

export type { MemoCardData };

type UseMemoCardOptions = {
    memo: MemoCardData;
    canEdit?: boolean;
    mode?: CardInteractionMode;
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
    onGeometryPreview?: (geometry: SelectionRect) => void;
    onNavigateMemo?: (direction: NavigationDirection) => boolean;
};

export function useMemoCard({
    memo,
    canEdit = true,
    mode = "idle",
    onSelect,
    onEditing,
    onEditingClear,
    onFocus = noop,
    onPermissionDenied = noop,
    onInsert,
    onUpdate,
    onDelete,
    onGeometryChange,
    onGeometryPreview,
    onNavigateMemo,
}: UseMemoCardOptions) {
    const isSelected = mode === "selected";
    const isContentEditing = mode === "editing";
    const isActive = mode !== "idle";

    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const memoFocusRef = useRef<HTMLDivElement | null>(null);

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

    const insertMemo = useCallback(() => {
        onInsert(
            memo.id,
            memo.boardId,
            memoContent,
            Math.round(memoState.x),
            Math.round(memoState.y),
            memo.z,
            Math.round(memoState.width),
            Math.round(memoState.height),
            memoColor
        );
    }, [
        memo.id,
        memo.boardId,
        memoContent,
        memoState.x,
        memoState.y,
        memo.z,
        memoState.width,
        memoState.height,
        memoColor,
        onInsert,
    ]);

    const updateMemo = useCallback(() => {
        onUpdate(
            memo.id,
            memo.boardId,
            memoContent,
            Math.round(memoState.x),
            Math.round(memoState.y),
            Math.round(memoState.width),
            Math.round(memoState.height),
            memoColor
        );
    }, [
        memo.id,
        memo.boardId,
        memoContent,
        memoState.x,
        memoState.y,
        memoState.width,
        memoState.height,
        memoColor,
        onUpdate,
    ]);

    const saveMemo = useCallback(() => {
        if (memo.id < 0) {
            insertMemo();
            return;
        }

        updateMemo();
    }, [insertMemo, memo.id, updateMemo]);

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
        if (startedOutside) {
            saveMemo();
            onEditingClear();
        }
    });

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

    useCardKeyboard({
        enabled: isActive && !deleteDialogOpen,
        onEscape: () => {
            if (isContentEditing && onSelect) {
                if (memo.id > 0) {
                    saveMemo();
                }
                onSelect();
                return;
            }
            saveMemo();
            onEditingClear();
        },
        onNavigate: isSelected ? onNavigateMemo : undefined,
        onEnter: isSelected ? editMemo : undefined,
        onDelete: isSelected ? openDeleteDialog : undefined,
    });

    const gesture = useCardPointerGesture({
        mode,
        canEdit,
        onSelect: () => {
            onFocus();
            onSelect?.();
        },
        onEdit: editMemo,
    });

    const moveTo = (data: DraggableData) => {
        gesture.trackDrag(data);
        const next = { ...memoStateRef.current, x: data.x, y: data.y };
        memoStateRef.current = next;
        setMemoState(next);
        return next;
    };

    const resizeTo = (ref: HTMLElement, position: { x: number; y: number }) => {
        const next = {
            x: position.x,
            y: position.y,
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };
        memoStateRef.current = next;
        setMemoState(next);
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

    return {
        isSelected,
        isContentEditing,
        isActive,
        memoColor,
        setMemoColor,
        memoFocusRef,
        memoState,
        memoContent,
        setMemoContent,
        deleteDialogOpen,
        editMemo,
        gesture,
        handleDrag,
        handleDragStop,
        handleResize,
        handleResizeStop,
        openDeleteDialog,
        confirmDelete,
        closeDeleteDialog,
    };
}
