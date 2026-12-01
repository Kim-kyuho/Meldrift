"use client";

import { Rnd } from "react-rnd";
import { noop } from "../../internal/noop";
import type { TableCardData as BoardTable } from "@meldrift/core/cards";
import type { CardInteractionMode } from "../../shared/card-interaction";
import { useTableCard } from "./useTableCard";
import { ACTIVE_CARD_Z, type SelectionOffset, type SelectionRect } from "@meldrift/core/cards";
import ConfirmDialog from "../../shared/ConfirmDialog";
import TableGrid from "./TableGrid";
import TableToolBar from "./TableToolBar";
import { getTableCardMinHeight, getTableCardMinWidth } from "./table-layout";

type TableCardProps<T extends BoardTable> = {
    table: T;
    zoom: number;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    groupOffset?: SelectionOffset;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
    onPermissionDenied?: () => void;
    onInsert: (table: T) => void;
    onUpdate: (table: T) => void;
    onDelete: (id: number) => void;
    onGeometryChange?: (geometry: SelectionRect) => void;
    onBringToFront: () => void;
    onSendToBack: () => void;
};

export default function TableCard<T extends BoardTable>({
    table,
    zoom,
    canEdit = true,
    mode,
    isEditing,
    groupOffset,
    onSelect,
    onEditing,
    onEditingClear,
    onPermissionDenied = noop,
    onInsert,
    onUpdate,
    onDelete,
    onGeometryChange,
    onBringToFront,
    onSendToBack,
}: TableCardProps<T>) {
    const {
        mode: resolvedMode,
        isSelected,
        isContentEditing,
        isActive,
        source,
        setSource,
        cardState,
        deleteDialogOpen,
        gesture,
        handleDragStart,
        handleDrag,
        handleDragStop,
        handleResizeStart,
        handleResizeStop,
        openDeleteDialog,
        closeDeleteDialog,
        confirmDelete,
    } = useTableCard({
        table,
        canEdit,
        mode,
        isEditing,
        onSelect,
        onEditing,
        onEditingClear,
        onPermissionDenied,
        onInsert,
        onUpdate,
        onDelete,
        onGeometryChange,
    });
    const minWidth = getTableCardMinWidth(source.columns.length);
    const minHeight = getTableCardMinHeight(source.rows);
    const canDrag = isSelected && canEdit;

    return (
        <>
            <Rnd
                data-card-mode={resolvedMode}
                data-card-active={isActive}
                data-card-draggable={canDrag}
                data-editing={isContentEditing}
                className={`table-rnd-${table.id} select-none rounded-xl ${isSelected ? "card-selected" : ""}`}
                style={{
                    zIndex: isActive ? ACTIVE_CARD_Z : table.z,
                    translate: groupOffset ? `${groupOffset.x}px ${groupOffset.y}px` : undefined,
                }}
                position={{ x: cardState.x, y: cardState.y }}
                size={{ width: Math.max(cardState.width, minWidth), height: Math.max(cardState.height, minHeight) }}
                bounds="parent"
                scale={zoom}
                disableDragging={!canDrag}
                enableResizing={canDrag}
                minWidth={minWidth}
                minHeight={minHeight}
                onDragStart={handleDragStart}
                onDrag={handleDrag}
                onDragStop={handleDragStop}
                onResizeStart={handleResizeStart}
                onResize={handleResizeStop}
                onResizeStop={handleResizeStop}
            >
                <div
                    className={`relative h-full w-full overflow-hidden rounded-xl ${isContentEditing ? "shadow-xl" : ""}`}
                    onPointerDown={isContentEditing ? undefined : gesture.handlePointerDown}
                    onPointerMove={isContentEditing ? undefined : gesture.handlePointerMove}
                    onPointerUp={isContentEditing ? undefined : gesture.handlePointerUp}
                    onPointerCancel={isContentEditing ? undefined : gesture.handlePointerCancel}
                    onClick={isContentEditing ? undefined : gesture.handleClick}
                    onDoubleClick={isContentEditing ? undefined : gesture.handleDoubleClick}
                >
                    <div inert={!isContentEditing} className="h-full w-full">
                        <TableGrid source={source} isEditing={isContentEditing} onChange={setSource} />
                    </div>
                </div>
            </Rnd>

            {isActive && (
                <TableToolBar
                    layerDisabled={table.id < 0}
                    onBringToFront={onBringToFront}
                    onSendToBack={onSendToBack}
                    onDelete={openDeleteDialog}
                />
            )}

            {deleteDialogOpen && (
                <ConfirmDialog
                    message="Delete this table?"
                    onConfirm={confirmDelete}
                    onCancel={closeDeleteDialog}
                />
            )}
        </>
    );
}
