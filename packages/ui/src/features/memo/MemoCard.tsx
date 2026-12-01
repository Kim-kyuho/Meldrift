import { useRef } from "react";
import { Rnd } from "react-rnd";
import { noop } from "../../internal/noop";
import type { CardInteractionMode } from "../../shared/card-interaction";
import ConfirmDialog from "../../shared/ConfirmDialog";
import { MemoCardData, useMemoCard } from "./useMemoCard";
import { ACTIVE_CARD_Z, type SelectionOffset, type SelectionRect } from "@meldrift/core/cards";
import MemoEditor from "./MemoEditor";
import type { MemoEditorHandle } from "./MemoEditor";
import MemoToolBar from "./MemoToolBar";

type MemoCardProps = {
    memo: MemoCardData;
    zoom: number;
    /** 권한 개념이 없는 앱은 기본값을 그대로 쓴다. */
    canEdit?: boolean;
    mode?: CardInteractionMode;
    isEditing?: boolean;
    groupOffset?: SelectionOffset;
    onFocus?: () => void;
    onSelect?: () => void;
    onEditing: () => void;
    onEditingClear: () => void;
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
    onBringToFront: () => void;
    onSendToBack: () => void;
};

const isMemoContentEmpty = (html: string) =>
    html.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim().length === 0;

export default function MemoCard(props: MemoCardProps) {
    const {
        memo,
        zoom,
        canEdit = true,
        mode,
        isEditing,
        groupOffset,
        onFocus = noop,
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
    } = props;
    const {
        cardMode,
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
        openDeleteDialog,
        closeDeleteDialog,
        confirmDelete,
    } = useMemoCard({
        memo,
        canEdit,
        mode,
        isEditing,
        onSelect,
        onEditing,
        onEditingClear,
        onFocus,
        onPermissionDenied,
        onInsert,
        onUpdate,
        onDelete,
        onGeometryChange,
    });

    const memoEditorRef = useRef<MemoEditorHandle>(null);
    const canManipulateCard = isSelected && canEdit;
    const showDoubleTapHint = isSelected && isMemoContentEmpty(memoContent);

    return (
        <>
            <Rnd
                data-card-mode={cardMode}
                data-card-active={isActive}
                data-card-draggable={canManipulateCard}
                data-editing={isContentEditing}
                className={`memo-rnd-${memo.id} select-none rounded-xl ${isSelected ? "card-selected" : ""}`}
                style={{
                    zIndex: isActive ? ACTIVE_CARD_Z : memo.z,
                    translate: groupOffset ? `${groupOffset.x}px ${groupOffset.y}px` : undefined,
                }}
                default={{
                    x: memo.x,
                    y: memo.y,
                    width: memo.width ?? 300,
                    height: memo.height ?? 200,
                }}
                position={{
                    x: memoState.x,
                    y: memoState.y,
                }}
                size={{
                    width: memoState.width,
                    height: memoState.height,
                }}
                bounds="parent"
                scale={zoom}
                minWidth={180}
                minHeight={180}
                disableDragging={!canManipulateCard}
                enableResizing={canManipulateCard}
                onDragStart={handleDragStart}
                onDrag={handleDrag}
                onDragStop={handleDragStop}
                onResizeStart={handleResizeStart}
                onResize={handleResizeStop}
                onResizeStop={handleResizeStop}
            >
                <div className="relative h-full w-full">
                    {isContentEditing ? (
                        <div
                            className="relative h-full w-full rounded-xl p-4 shadow-xl text-neutral-900"
                            ref={memoFocusRef}
                            tabIndex={-1}
                            style={{
                                backgroundColor: memoColor,
                                cursor: "text",
                            }}
                        >
                            <MemoEditor
                                ref={memoEditorRef}
                                content={memoContent}
                                onChange={setMemoContent}
                            />
                        </div>
                    ) : (
                        <div
                            className={`h-full w-full rounded-xl p-4 text-neutral-900 ${isSelected ? "shadow-xl" : "shadow-md"}`}
                            style={{
                                backgroundColor: memoColor,
                                WebkitTouchCallout: "none",
                                WebkitUserSelect: "none",
                                userSelect: "none",
                            }}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerCancel}
                            onClick={handleClick}
                            onDoubleClick={handleDoubleClick}
                        >
                            {showDoubleTapHint ? (
                                <div className="pointer-events-none flex h-full w-full items-center justify-center text-center text-sm italic text-neutral-500/80 select-none">
                                    Double-tap to edit text
                                </div>
                            ) : (
                                <div
                                    className="memo-editor-content"
                                    dangerouslySetInnerHTML={{ __html: memoContent }}
                                />
                            )}
                        </div>
                    )}
                </div>
            </Rnd>

            {isActive && (
                <MemoToolBar
                    showFormattingTools={isContentEditing}
                    onChangeColor={setMemoColor}
                    onHeading={(level) => memoEditorRef.current?.toggleHeading(level)}
                    onBold={() => memoEditorRef.current?.toggleBold()}
                    onItalic={() => memoEditorRef.current?.toggleItalic()}
                    onStrike={() => memoEditorRef.current?.toggleStrike()}
                    onHorizontalRule={() => memoEditorRef.current?.setHorizontalRule()}
                    onHighlight={() => memoEditorRef.current?.toggleHighlight()}
                    onCodeBlock={() => memoEditorRef.current?.toggleCodeBlock()}
                    onBlockQuote={() => memoEditorRef.current?.toggleBlockQuote()}
                    onBringToFront={onBringToFront}
                    onSendToBack={onSendToBack}
                    onDelete={openDeleteDialog}
                />
            )}

            {deleteDialogOpen && (
                <ConfirmDialog
                    message="Delete this memo?"
                    onConfirm={confirmDelete}
                    onCancel={closeDeleteDialog}
                />
            )}
        </>
    );
}
