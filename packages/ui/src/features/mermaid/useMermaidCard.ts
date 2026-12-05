import { useCallback, useEffect, useRef, useState } from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { useCardKeyboard, type NavigationDirection } from "../../shared/useCardKeyboard";
import type { CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { DiagramFit } from "./mermaid-layout";
import type { MermaidCardData, SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

export type { MermaidCardData };

type UseMermaidCardOptions = {
    mermaid: MermaidCardData;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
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
    onGeometryPreview?: (geometry: SelectionRect) => void;
    onNavigateMemo?: (direction: NavigationDirection) => boolean;
};

export function useMermaidCard({
    mermaid,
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
}: UseMermaidCardOptions) {
    const isSelected = mode === "selected";
    const isContentEditing = mode === "editing";
    const isActive = mode !== "idle";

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

    const editMermaid = () => {
        if (!canEdit) {
            onPermissionDenied();
            return;
        }

        onEditing();
    };

    useOutsideCardPress(isActive, `.mermaid-rnd-${mermaid.id}`, (startedOutside) => {
        if (startedOutside) {
            finishEditing();
        }
    });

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

    // 메모처럼 편집 중 Esc는 저장 후 선택 모드로, 선택 모드의 Esc는 저장 후 선택 해제한다.
    // 그림의 노드 선택·이름 입력 취소처럼 렌더러가 먼저 처리한 Esc는 넘어오지 않는다.
    useCardKeyboard({
        enabled: isActive && !deleteDialogOpen,
        onEscape: () => {
            if (isContentEditing && onSelect) {
                if (mermaid.id > 0) {
                    saveMermaidDraft();
                }
                onSelect();
                return;
            }
            finishEditing();
        },
        onEnter: isSelected ? editMermaid : undefined,
        onNavigate: isSelected ? onNavigateMemo : undefined,
        onDelete: isSelected ? openDeleteDialog : undefined,
    });

    const gesture = useCardPointerGesture({
        mode,
        canEdit,
        onSelect: () => onSelect?.(),
        onEdit: editMermaid,
    });

    const moveTo = (data: DraggableData) => {
        gesture.trackDrag(data);
        const nextCardState = { ...cardStateRef.current, x: data.x, y: data.y };
        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        return nextCardState;
    };

    const resizeTo = (ref: HTMLElement, position: { x: number; y: number }) => {
        const nextCardState = {
            x: position.x,
            y: position.y,
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };

        cardStateRef.current = nextCardState;
        setCardState(nextCardState);
        return nextCardState;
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

    return {
        isSelected,
        isContentEditing,
        isActive,
        cardState,
        source,
        setSource,
        deleteDialogOpen,
        editMermaid,
        finishEditing,
        gesture,
        handleDrag,
        handleDragStop,
        handleResize,
        handleResizeStop,
        fitCard,
        openDeleteDialog,
        closeDeleteDialog,
        confirmDelete,
    };
}
