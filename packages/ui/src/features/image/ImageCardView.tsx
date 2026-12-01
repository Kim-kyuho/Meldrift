"use client";

import type {
    MouseEventHandler,
    PointerEventHandler,
    ReactNode,
} from "react";
import {
    Rnd,
    type RndDragCallback,
    type RndResizeCallback,
    type RndResizeStartCallback,
} from "react-rnd";
import { ACTIVE_CARD_Z, type SelectionOffset } from "@meldrift/core/cards";
import ConfirmDialog from "../../shared/ConfirmDialog";
import ImageToolBar from "./ImageToolBar";

type ImageCardState = {
    x: number;
    y: number;
    width: number;
    height: number;
};

type ImageCardViewProps = {
    imageId: number;
    z: number;
    zoom: number;
    canEdit?: boolean;
    isSelected: boolean;
    groupOffset?: SelectionOffset;
    imageState: ImageCardState;
    deleteDialogOpen: boolean;
    onPointerDown: PointerEventHandler<HTMLDivElement>;
    onPointerMove: PointerEventHandler<HTMLDivElement>;
    onPointerUp: PointerEventHandler<HTMLDivElement>;
    onPointerCancel: PointerEventHandler<HTMLDivElement>;
    onClick: MouseEventHandler<HTMLDivElement>;
    onDoubleClick: MouseEventHandler<HTMLDivElement>;
    onDragStart?: RndDragCallback;
    onDrag: RndDragCallback;
    onDragStop: RndDragCallback;
    onResizeStart?: RndResizeStartCallback;
    onResizeStop: RndResizeCallback;
    onBringToFront: () => void;
    onSendToBack: () => void;
    layerDisabled?: boolean;
    onOpenDeleteDialog: () => void;
    onConfirmDelete: () => void;
    onCloseDeleteDialog: () => void;
    children: ReactNode;
};

export default function ImageCardView({
    imageId,
    z,
    zoom,
    canEdit = true,
    isSelected,
    groupOffset,
    imageState,
    deleteDialogOpen,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClick,
    onDoubleClick,
    onDragStart,
    onDrag,
    onDragStop,
    onResizeStart,
    onResizeStop,
    onBringToFront,
    onSendToBack,
    layerDisabled,
    onOpenDeleteDialog,
    onConfirmDelete,
    onCloseDeleteDialog,
    children,
}: ImageCardViewProps) {
    const canManipulateCard = isSelected && canEdit;

    return (
        <>
            <Rnd
                data-card-mode={isSelected ? "selected" : "idle"}
                data-card-active={isSelected}
                data-card-draggable={canManipulateCard}
                data-editing={false}
                className={`image-rnd-${imageId} select-none rounded-xl ${isSelected ? "card-selected" : ""}`}
                style={{
                    zIndex: isSelected ? ACTIVE_CARD_Z : z,
                    translate: groupOffset ? `${groupOffset.x}px ${groupOffset.y}px` : undefined,
                    WebkitTouchCallout: "none",
                    WebkitUserSelect: "none",
                    userSelect: "none",
                }}
                default={{
                    x: imageState.x,
                    y: imageState.y,
                    width: imageState.width,
                    height: imageState.height,
                }}
                position={{
                    x: imageState.x,
                    y: imageState.y,
                }}
                size={{
                    width: imageState.width,
                    height: imageState.height,
                }}
                bounds="parent"
                scale={zoom}
                minWidth={48}
                minHeight={48}
                lockAspectRatio
                disableDragging={!canManipulateCard}
                enableResizing={canManipulateCard}
                onDragStart={onDragStart}
                onDrag={onDrag}
                onDragStop={onDragStop}
                onResizeStart={onResizeStart}
                onResize={onResizeStop}
                onResizeStop={onResizeStop}
            >
                <div
                    className="relative h-full w-full rounded-xl"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerCancel}
                    onClick={onClick}
                    onDoubleClick={onDoubleClick}
                >
                    <div className="relative h-full w-full overflow-hidden rounded-xl">
                        {children}
                    </div>
                </div>
            </Rnd>

            {isSelected && (
                <ImageToolBar
                    onBringToFront={onBringToFront}
                    onSendToBack={onSendToBack}
                    layerDisabled={layerDisabled ?? (imageId < 0)}
                    onDelete={onOpenDeleteDialog}
                />
            )}

            {deleteDialogOpen && (
                <ConfirmDialog
                    message="Delete this image?"
                    onConfirm={onConfirmDelete}
                    onCancel={onCloseDeleteDialog}
                />
            )}
        </>
    );
}
