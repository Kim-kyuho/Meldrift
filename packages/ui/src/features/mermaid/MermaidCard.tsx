"use client";

import { Rnd } from "react-rnd";
import { noop } from "../../internal/noop";
import type { CardInteractionMode } from "../../shared/card-interaction";
import ConfirmDialog from "../../shared/ConfirmDialog";
import { useIsMobile } from "../../shared/useIsMobile";
import { MermaidCardData, useMermaidCard } from "./useMermaidCard";
import { useMermaidDiagram } from "./useMermaidDiagram";
import { ACTIVE_CARD_Z, type SelectionOffset, type SelectionRect } from "@meldrift/core/cards";
import MermaidEditorPanel from "./MermaidEditorPanel";
import MermaidToolBar from "./MermaidToolBar";
import { mermaidMinSize } from "./mermaid-layout";

/**
 * 다이어그램 편집 모드에서 내부 노드·엣지·핸들 조작은 다이어그램 엔진이 처리하고,
 * 카드의 빈 배경 영역 드래그는 카드 위치 이동으로 동작하도록 분리한다.
 */
const MERMAID_INTERACTIVE_CANCEL = [
    ".meldrift-diagram-handle",
    ".meldrift-diagram-target-handle",
    ".meldrift-diagram-delete",
    ".meldrift-diagram-input",
    ".meldrift-diagram-edge-hit",
    "g.node",
    "g.edgeLabel",
    "[data-node='true']",
    "input",
    "textarea",
    "button",
].join(", ");

type MermaidCardProps = {
    mermaid: MermaidCardData;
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
    onBringToFront: () => void;
    onSendToBack: () => void;
};

export default function MermaidCard({
    mermaid,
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
}: MermaidCardProps) {
    const {
        cardMode,
        isContentEditing,
        isActive,
        cardState,
        source,
        setSource,
        deleteDialogOpen,
        finishEditing,
        handlePointerDown,
        handlePointerMove,
        handlePointerUp,
        handlePointerCancel,
        handleClick,
        handleDoubleClick,
        handleDragStart,
        handleDrag,
        handleDragStop,
        handleResizeStart,
        handleResizeStop,
        fitCard,
        openDeleteDialog,
        closeDeleteDialog,
        confirmDelete,
    } = useMermaidCard({
        mermaid,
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
    const isMobile = useIsMobile();
    const { setRendererHost, setEditorHost, setPaletteHost } = useMermaidDiagram({
        source,
        isEditing: isContentEditing,
        onSourceChange: setSource,
        cardSize: cardState,
        // 새로 생성된 임시 카드는 selected 상태에서도 1:1 배율로 초기 크기를 맞춰
        // 기본 480x360 크기에 확대된 배율이 고정되지 않게 한다.
        autoFit: (isContentEditing || (isActive && mermaid.id < 0)) && canEdit,
        fitInitial: mermaid.id < 0,
        onFit: fitCard,
    });
    const canManipulateCard = isActive && canEdit;

    return (
        <>
            <Rnd
                data-card-mode={cardMode}
                data-card-active={isActive}
                data-card-draggable={canManipulateCard}
                data-editing={isContentEditing}
                className={`mermaid-rnd-${mermaid.id} select-none rounded-xl ${isActive ? "card-selected" : ""}`}
                style={{
                    zIndex: isActive ? ACTIVE_CARD_Z : mermaid.z,
                    translate: groupOffset ? `${groupOffset.x}px ${groupOffset.y}px` : undefined,
                }}
                default={{
                    x: mermaid.x,
                    y: mermaid.y,
                    width: mermaid.width,
                    height: mermaid.height,
                }}
                position={{
                    x: cardState.x,
                    y: cardState.y,
                }}
                size={{
                    width: cardState.width,
                    height: cardState.height,
                }}
                bounds="parent"
                scale={zoom}
                minWidth={mermaidMinSize}
                minHeight={mermaidMinSize}
                disableDragging={!canManipulateCard}
                enableResizing={canManipulateCard}
                cancel={isContentEditing ? MERMAID_INTERACTIVE_CANCEL : undefined}
                onDragStart={handleDragStart}
                onDrag={handleDrag}
                onDragStop={handleDragStop}
                onResizeStart={handleResizeStart}
                onResize={handleResizeStop}
                onResizeStop={handleResizeStop}
            >
                <div
                    className="relative h-full w-full rounded-xl"
                    onPointerDown={!isContentEditing ? handlePointerDown : undefined}
                    onPointerMove={!isContentEditing ? handlePointerMove : undefined}
                    onPointerUp={!isContentEditing ? handlePointerUp : undefined}
                    onPointerCancel={!isContentEditing ? handlePointerCancel : undefined}
                    onClick={!isContentEditing ? handleClick : undefined}
                    onDoubleClick={!isContentEditing ? handleDoubleClick : undefined}
                >
                    <div className="relative flex h-full w-full flex-col rounded-xl">
                        {/* 편집 중이 아니면 그림을 건드리지 않고 카드 선택·이동·편집 시작만 받는다. */}
                        <div ref={setRendererHost} inert={!isContentEditing} className="mermaid-card-diagram min-h-0 flex-1" />
                    </div>
                </div>
            </Rnd>

            {isContentEditing && (
                <MermaidEditorPanel
                    mobile={isMobile}
                    editorRef={setEditorHost}
                    paletteRef={isMobile ? undefined : setPaletteHost}
                    onClose={finishEditing}
                />
            )}

            {isActive && (
                <MermaidToolBar
                    onBringToFront={onBringToFront}
                    onSendToBack={onSendToBack}
                    onDelete={openDeleteDialog}
                />
            )}

            {deleteDialogOpen && (
                <ConfirmDialog
                    message="Delete this mermaid?"
                    onConfirm={confirmDelete}
                    onCancel={closeDeleteDialog}
                />
            )}
        </>
    );
}
