import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { useOutsideCardPress } from "../../shared/useOutsideCardPress";
import { useCardPointerGesture } from "../../shared/useCardPointerGesture";
import { useCardKeyboard, type NavigationDirection } from "../../shared/useCardKeyboard";
import type { CardInteractionMode } from "../../shared/card-interaction";
import { DraggableData, RndDragEvent, RndResizeCallback } from "react-rnd";
import type { SelectionRect } from "@meldrift/core/cards";
import { noop } from "../../internal/noop";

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
    onSelect?: () => void;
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
    onGeometryPreview?: (geometry: SelectionRect) => void;
    onNavigateMemo?: (direction: NavigationDirection) => boolean;
};

export function useImageCard({
    image,
    canEdit = true,
    mode = "idle",
    onSelect,
    onEditingClear,
    onPermissionDenied = noop,
    onUpdate,
    onDelete,
    onGeometryChange,
    onGeometryPreview,
    onNavigateMemo,
}: UseImageCardOptions) {
    // 이미지 카드는 콘텐츠 편집이 없으므로 selected 단일 활성 상태만 가진다.
    const isSelected = mode !== "idle";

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

    useOutsideCardPress(isSelected, `.image-rnd-${image.imageId}`, (startedOutside) => {
        if (startedOutside) {
            saveImageDraft();
            onEditingClear();
        }
    });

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

    useCardKeyboard({
        enabled: isSelected && !deleteDialogOpen,
        onEscape: () => {
            saveImageDraft();
            onEditingClear();
        },
        onNavigate: isSelected ? onNavigateMemo : undefined,
        onDelete: isSelected ? openDeleteDialog : undefined,
    });

    const gesture = useCardPointerGesture({
        mode: isSelected ? "selected" : "idle",
        canEdit,
        onSelect: () => onSelect?.(),
        onEdit: canEdit ? undefined : onPermissionDenied,
    });

    const moveTo = (data: DraggableData) => {
        gesture.trackDrag(data);
        const nextImageState = { ...imageStateRef.current, x: data.x, y: data.y };
        imageStateRef.current = nextImageState;
        setImageState(nextImageState);
        return nextImageState;
    };

    const resizeTo = (ref: HTMLElement, position: { x: number; y: number }) => {
        const nextImageState = {
            x: position.x,
            y: position.y,
            width: ref.offsetWidth,
            height: ref.offsetHeight,
        };
        imageStateRef.current = nextImageState;
        setImageState(nextImageState);
        return nextImageState;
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
        imageState,
        deleteDialogOpen,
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
