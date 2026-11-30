import { PanelLeft, PanelLeftClose } from "lucide-react";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import BoardMenu, { type BoardMenuProps } from "../board/BoardMenu";
import BoardWorkspace, { type BoardWorkspaceState } from "../board/BoardWorkspace";

export default function ExplorerWorkspace({ active, canvasKey, locked, sidebarOpen, onToggleSidebar, onWorkspaceState, driveSave }: {
    active: { name: string; initial: BoardSnapshot; title?: string } | null;
    canvasKey: number;
    locked: boolean;
    sidebarOpen: boolean;
    onToggleSidebar: () => void;
    onWorkspaceState: (state: BoardWorkspaceState) => void;
    driveSave?: BoardMenuProps["driveSave"];
}) {
    const PanelIcon = sidebarOpen ? PanelLeftClose : PanelLeft;
    return (
        <div className="min-w-0 flex-1 [contain:layout]" inert={locked}>
            {active ? (
                <BoardWorkspace
                    key={canvasKey}
                    embedded
                    interactionLocked={locked}
                    onWorkspaceState={onWorkspaceState}
                    initialSnapshot={active.initial}
                    menuTitle={active.name}
                    assistantEnabled={false}
                    renderMenu={(menu) => (
                        <BoardMenu
                            {...menu}
                            fileActions={false}
                            driveSave={driveSave}
                            brand={
                                <button
                                    type="button"
                                    aria-label={sidebarOpen ? "Hide Explorer" : "Show Explorer"}
                                    title={active.title ?? active.name}
                                    aria-expanded={sidebarOpen}
                                    aria-controls="meldrift-explorer"
                                    onClick={onToggleSidebar}
                                    className="flex min-h-8 max-w-[min(15rem,56vw)] items-center gap-2 rounded px-1.5 text-sm font-semibold hover:bg-neutral-100"
                                >
                                    <PanelIcon aria-hidden="true" className="size-4 shrink-0" />
                                    <span className="truncate">{active.name}</span>
                                </button>
                            }
                        />
                    )}
                />
            ) : (
                <p className="hidden h-full items-center justify-center text-sm text-neutral-500 md:flex">No document open</p>
            )}
        </div>
    );
}
