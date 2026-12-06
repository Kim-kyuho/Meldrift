"use client";

import PressableButton from "@meldrift/ui/PressableButton";
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import {
    ChevronLeft, Download, EllipsisIcon, FileText, FolderOpen, Info, ListOrdered, Save, Shredder, UsersRound,
} from "lucide-react";

const boardMenuItemLayout = "flex items-center gap-2 text-sm font-bold";
export const boardMenuItemClass = `${boardMenuItemLayout} text-black`;

export type BoardMenuActions = {
    reorderOpen: boolean;
    exportDisabled: boolean;
    exportPaused: boolean;
    importDisabled: boolean;
    resetDisabled: boolean;
    onReorder: () => void;
    onExport: () => void;
    onImport: () => void;
    onCompileMarkdown: () => void;
    onReset: () => void;
    collaboration?: { label: string; disabled: boolean; onOpen: () => void };
};

export type BoardMenuControls = {
    title?: string;
    menuOpen: boolean;
    setMenuOpen: Dispatch<SetStateAction<boolean>>;
    boardActions?: BoardMenuActions;
};

export type BoardMenuProps = BoardMenuControls & {
    brand: ReactNode;
    titleDivider?: boolean;
    compact?: boolean;
    fileActions?: boolean;
    driveSave?: { disabled: boolean; onSave: () => void };
    connections?: ReactNode;
    authControls?: ReactNode;
};

// 메뉴가 화면 오른쪽에 붙어 있어 넓은 화면에서는 왼쪽으로 펼치고, 좁은 화면에서는 아래에 들여 쓴다.
function BoardMenuConnections({ children }: { children: ReactNode }) {
    const [open, setOpen] = useState(false);

    return (
        <div className="relative">
            <PressableButton
                variant="menu"
                aria-expanded={open}
                className={boardMenuItemClass}
                onClick={() => setOpen((value) => !value)}
            >
                <ChevronLeft aria-hidden="true" className={`size-4 shrink-0 transition-transform ${open ? "max-sm:-rotate-90" : ""}`} />
                Connections
            </PressableButton>
            {open && (
                <div
                    role="group"
                    aria-label="Connections"
                    className="pl-4 sm:absolute sm:right-full sm:top-0 sm:mr-3 sm:w-44 sm:rounded-xl sm:bg-white/75 sm:px-2 sm:py-2 sm:shadow-md"
                >
                    {children}
                </div>
            )}
        </div>
    );
}

export default function BoardMenu({
    brand,
    title,
    titleDivider = false,
    compact = false,
    fileActions = true,
    driveSave,
    connections,
    authControls,
    menuOpen,
    setMenuOpen,
    boardActions,
}: BoardMenuProps) {
    const menuRef = useRef<HTMLDivElement>(null);
    const runAndClose = (action: () => void) => {
        setMenuOpen(false);
        action();
    };

    useEffect(() => {
        if (!menuOpen) {
            return;
        }

        const closeOutside = (event: PointerEvent) => {
            if (event.target instanceof Node && menuRef.current?.contains(event.target)) {
                return;
            }
            setMenuOpen(false);
        };
        document.addEventListener("pointerdown", closeOutside, true);
        return () => document.removeEventListener("pointerdown", closeOutside, true);
    }, [menuOpen, setMenuOpen]);

    return (
        <>
            {brand && (
                <div className="fixed left-5 top-5 z-50000 rounded-xl bg-white/75 px-3 py-1.5 shadow-md">
                    {brand}
                </div>
            )}
            <div ref={menuRef}>
                <PressableButton
                    aria-label="Open board menu"
                    data-tutorial="board-menu-trigger"
                    className={`fixed right-5 top-5 z-50000 bg-white/75 shadow-md ${compact ? "grid size-9 place-items-center rounded-lg" : "px-3 py-3"}`}
                    onClick={() => setMenuOpen((prev) => !prev)}
                >
                    <EllipsisIcon className={compact ? "size-4 text-neutral-900" : "h-5 w-5 text-neutral-900"} />
                </PressableButton>
                {menuOpen && (
                    // AI 어시스턴트 버튼이 위로 올라오는 것을 방지하기 위해 z를 한 단계 올림
                    <div className={`fixed right-5 z-50001 rounded-xl bg-white/75 shadow-md ${compact
                        ? "top-16 w-48 px-1.5 py-2 text-sm [&_.ui-button-menu]:min-h-8 [&_.ui-button-menu]:px-2.5 [&_.ui-button-menu]:py-1"
                        : "top-17 w-56 px-2 py-3"}`}>
                        {title && <>
                            <div className="px-3 py-2 font-bold text-neutral-900">{title}</div>
                            {titleDivider && <hr className="mx-2 mb-1 border-neutral-200" />}
                        </>}
                        {driveSave && (
                            <PressableButton
                                variant="menu"
                                aria-keyshortcuts="Control+S Meta+S"
                                disabled={driveSave.disabled}
                                className={`${boardMenuItemClass} disabled:opacity-40`}
                                onClick={() => runAndClose(driveSave.onSave)}
                            >
                                <Save aria-hidden="true" className="size-4 shrink-0" />
                                Save to Google Drive
                            </PressableButton>
                        )}
                        {boardActions && <>
                            {boardActions.collaboration && (
                                <PressableButton
                                    variant="menu"
                                    disabled={boardActions.collaboration.disabled}
                                    className="mb-1 flex cursor-pointer items-center gap-2 border border-sky-200 bg-sky-50 text-sm font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                                    onClick={() => {
                                        setMenuOpen(false);
                                        boardActions.collaboration?.onOpen();
                                    }}
                                >
                                    <UsersRound aria-hidden="true" className="size-4 shrink-0" />
                                    {boardActions.collaboration.label}
                                </PressableButton>
                            )}
                            <PressableButton
                                variant="menu"
                                data-tutorial="reorder-memos"
                                title="Change the order memos are numbered in"
                                className={boardMenuItemClass}
                                aria-pressed={boardActions.reorderOpen}
                                onClick={() => runAndClose(boardActions.onReorder)}
                            >
                                <ListOrdered aria-hidden="true" className="h-4 w-4 shrink-0" />
                                Reorder Memos
                            </PressableButton>
                            {fileActions && <>
                            <PressableButton
                                variant="menu"
                                disabled={boardActions.exportDisabled}
                                title={boardActions.exportPaused
                                    ? "Finish the current card, drawing, or assistant changes before exporting."
                                    : "Export SQLite save file"}
                                className={`${boardMenuItemClass} disabled:cursor-not-allowed disabled:opacity-35`}
                                onClick={() => runAndClose(boardActions.onExport)}
                            >
                                <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
                                Export
                            </PressableButton>
                            <PressableButton
                                variant="menu"
                                disabled={boardActions.importDisabled}
                                className={`${boardMenuItemClass} disabled:cursor-not-allowed disabled:opacity-35`}
                                onClick={() => runAndClose(boardActions.onImport)}
                            >
                                <FolderOpen aria-hidden="true" className="h-4 w-4 shrink-0" />
                                Import
                            </PressableButton>
                            </>}
                            <PressableButton
                                variant="menu"
                                data-tutorial="compile-markdown"
                                className={boardMenuItemClass}
                                onClick={() => runAndClose(boardActions.onCompileMarkdown)}
                            >
                                <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
                                Markdown Editor
                            </PressableButton>
                            {fileActions && <PressableButton
                                variant="menu"
                                disabled={boardActions.resetDisabled}
                                title="Clear the contents of this board"
                                className={`${boardMenuItemLayout} text-rose-600 disabled:cursor-not-allowed disabled:opacity-35`}
                                onClick={() => runAndClose(boardActions.onReset)}
                            >
                                <Shredder aria-hidden="true" className="h-4 w-4 shrink-0" />
                                Reset
                            </PressableButton>}
                            {fileActions && boardActions.exportPaused && (
                                <p className="px-3 pt-2 text-xs font-semibold text-neutral-500">
                                    Finish editing before exporting.
                                </p>
                            )}
                        </>}
                        {connections && <BoardMenuConnections>{connections}</BoardMenuConnections>}
                        {authControls}
                        <div className="mt-2 border-t border-neutral-200 pt-2">
                            <a
                                href="/about"
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`ui-button-menu ${boardMenuItemClass}`}
                                onClick={() => setMenuOpen(false)}
                            >
                                <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
                                About
                            </a>
                        </div>
                    </div>
                )}
            </div>
        </>
    );
}
