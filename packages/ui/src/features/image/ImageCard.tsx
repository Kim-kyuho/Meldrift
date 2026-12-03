"use client";

import { useEffect, useRef } from "react";
import ImageCardView from "./ImageCardView";
import { ImageCardData, useImageCard } from "./useImageCard";
import { imageBytesToBlob } from "@meldrift/board-data/image-file";
import type { SelectionOffset, SelectionRect } from "@meldrift/core/cards";
import type { CardInteractionMode } from "../../shared/card-interaction";
import type { NavigationDirection } from "../../shared/useCardKeyboard";

type ImageCardProps = {
    image: ImageCardData;
    zoom: number;
    canEdit?: boolean;
    mode?: CardInteractionMode;
    groupOffset?: SelectionOffset;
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
    onBringToFront: () => void;
    onSendToBack: () => void;
};

export default function ImageCard({
    image,
    zoom,
    canEdit = true,
    mode,
    groupOffset,
    onSelect,
    onEditingClear,
    onPermissionDenied,
    onUpdate,
    onDelete,
    onGeometryChange,
    onGeometryPreview,
    onNavigateMemo,
    onBringToFront,
    onSendToBack,
}: ImageCardProps) {
    const {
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
    } = useImageCard({
        image,
        canEdit,
        mode,
        onSelect,
        onEditingClear,
        onPermissionDenied,
        onUpdate,
        onDelete,
        onGeometryChange,
        onGeometryPreview,
        onNavigateMemo,
    });
    const imageElementRef = useRef<HTMLImageElement | null>(null);

    useEffect(() => {
        const imageElement = imageElementRef.current;
        if (!imageElement || !image.data || !image.mimeType) {
            return;
        }

        const objectUrl = URL.createObjectURL(imageBytesToBlob(image.data, image.mimeType));
        imageElement.src = objectUrl;
        return () => URL.revokeObjectURL(objectUrl);
    }, [image.data, image.mimeType]);

    return (
        <ImageCardView
            imageId={image.imageId}
            z={image.z}
            zoom={zoom}
            canEdit={canEdit}
            isSelected={isSelected}
            groupOffset={groupOffset}
            imageState={imageState}
            deleteDialogOpen={deleteDialogOpen}
            pointerHandlers={gesture.pointerHandlers}
            onDragStart={gesture.handleDragStart}
            onDrag={handleDrag}
            onDragStop={handleDragStop}
            onResizeStart={gesture.markDragged}
            onResize={handleResize}
            onResizeStop={handleResizeStop}
            onBringToFront={onBringToFront}
            onSendToBack={onSendToBack}
            onOpenDeleteDialog={openDeleteDialog}
            onConfirmDelete={confirmDelete}
            onCloseDeleteDialog={closeDeleteDialog}
        >
            {(image.data || image.url) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    ref={imageElementRef}
                    src={image.data ? undefined : image.url}
                    alt={image.label ?? "Board image"}
                    draggable={false}
                    className="h-full w-full object-contain"
                />
            )}
        </ImageCardView>
    );
}
