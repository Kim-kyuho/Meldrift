import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { resolveCardInteractionMode, type CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

const DRAG_MOVE_THRESHOLD = 4;

export interface ImageCardData {
    imageId: number;
    boardId: number;
    url: string;
    data: Uint8Array | null;
    mimeType: string | null;
    label: string | null;
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
}

type UseImageCardOptions = {
    image: ImageCardData;
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    onSelect?: () => void;
    onEditing?: () => void;
    onEditingClear: () => void;
    onPermissionDenied?: () => void;
    onUpdate: (
        imageId: number,
        boardId: number,
        x: number,
        y: number,
        width: number,
        height: number,
    ) => void;
    onDelete: (imageId: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
};

export function useImageCard({
    image,
    canEdit = true,
    mode,
    isEditing,
    onSelect,
    onEditing,
    onEditingClear,
    onPermissionDenied = noop,
    onUpdate,
    onDelete,
    onGeometryChange,
}: UseImageCardOptions) {
    const resolvedMode = resolveCardInteractionMode(mode, isEditing);
    // 이미지 카드는 텍스트 편집이 없으므로 selected 단일 활성 상태만 가진다.
    const isSelected = resolvedMode !== "idle";

    const [imageState, setImageState] = useState({
        x: image.x,
        y: image.y,
        width: image.width,
        height: image.height,
    });
    const [syncedPosition, setSyncedPosition] = useState({
        x: image.x,
        y: image.y,
        width: image.width,
        height: image.height,
    });
    if (
        !isSelected
        && (
            syncedPosition.x !== image.x
            || syncedPosition.y !== image.y
            || syncedPosition.width !== image.width
            || syncedPosition.height !== image.height
        )
    ) {
        const nextFrame = { x: image.x, y: image.y, width: image.width, height: image.height };
        setSyncedPosition(nextFrame);
        setImageState(nextFrame);
    }
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

    const imageStateRef = useRef(imageState);
    const dragOriginRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        imageStateRef.current = imageState;
    }, [imageState]);

    const saveImageDraft = useCallback(() => {
        const latestImageState = imageStateRef.current;

        onUpdate(
            image.imageId,
            image.boardId,
            Math.round(latestImageState.x),
            Math.round(latestImageState.y),
            Math.round(latestImageState.width),
            Math.round(latestImageState.height),
        );
    }, [
        image.boardId,
        image.imageId,
        onUpdate,
    ]);

    const selectImage = useCallback(() => {
        if (!canEdit) {
            return;
        }
        if (onSelect) {
            onSelect();
        } else {
            onEditing?.();
        }
    }, [canEdit, onEditing, onSelect]);

    useOutsideCardPress(isSelected, `.image-rnd-${image.imageId}`, (startedOutside) => {
        if (startedOutside) {
            saveImageDraft();
            onEditingClear();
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
                saveImageDraft();
                onEditingClear();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [deleteDialogOpen, isSelected, onEditingClear, saveImageDraft]);

    const gesture = useCardPointerGesture({
        mode: isSelected ? "selected" : "idle",
        canEdit,
        onSelect: selectImage,
        onEdit: canEdit ? undefined : onPermissionDenied,
    });

    const handleDragStart = (_event: RndDragEvent, data: DraggableData) => {
        dragOriginRef.current = { x: data.x, y: data.y };
    };

    const handleDrag = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const nextImageState = { ...imageStateRef.current, x: data.x, y: data.y };
        imageStateRef.current = nextImageState;
        setImageState(nextImageState);
        onGeometryChange?.(nextImageState);
    };

    const handleDragStop = (_event: RndDragEvent, data: DraggableData) => {
        const origin = dragOriginRef.current;
        dragOriginRef.current = null;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            gesture.markDragged();
        }
        const nextImageState = { ...imageStateRef.current, x: data.x, y: data.y };
        imageStateRef.current = nextImageState;
        setImageState(nextImageState);
        onGeometryChange?.(nextImageState);
    };

    const handleResizeStart = () => {
        gesture.markDragged();
    };

    const handleResizeStop: RndResizeCallback = (_event, _direction, ref, _delta, position) => {
        gesture.markDragged();
        const nextImageState = {
            x: position.x,
            y: position.y,
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };
        imageStateRef.current = nextImageState;
        setImageState(nextImageState);
        onGeometryChange?.(nextImageState);
    };

    const openDeleteDialog = () => {
        setDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        onDelete(image.imageId);
        setDeleteDialogOpen(false);
        onEditingClear();
    };

    const closeDeleteDialog = () => {
        setDeleteDialogOpen(false);
    };

    return {
        isSelected,
        imageState,
        deleteDialogOpen,
        selectImage,
        editImage: selectImage,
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
