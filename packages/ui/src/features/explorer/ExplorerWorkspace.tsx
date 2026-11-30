import { PanelLeft } from "lucide-react";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import BoardMenu, { type BoardMenuProps } from "../board/BoardMenu";
import BoardWorkspace, { type BoardWorkspaceState } from "../board/BoardWorkspace";
import { explorerActionTone } from "./explorer-action-style";

export default function ExplorerWorkspace({ active, canvasKey, locked, sidebarHidden, onShowSidebar, onWorkspaceState, driveSave }: {
    active: { name: string; initial: BoardSnapshot } | null;
    canvasKey: number;
    locked: boolean;
    sidebarHidden: boolean;
    onShowSidebar: () => void;
    onWorkspaceState: (state: BoardWorkspaceState) => void;
    driveSave?: BoardMenuProps["driveSave"];
}) {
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
                            brand={sidebarHidden ? (
                                <button
                                    type="button"
                                    aria-label="Show Explorer"
                                    title="Show Explorer"
                                    aria-expanded={false}
                                    aria-controls="meldrift-explorer"
                                    onClick={onShowSidebar}
                                    className={`flex min-h-8 max-w-[min(15rem,56vw)] items-center gap-2 rounded-md px-1.5 text-sm font-semibold ${explorerActionTone.sky}`}
                                >
                                    <PanelLeft aria-hidden="true" className="size-4 shrink-0" />
                                    <span className="truncate text-black" title={active.name}>{active.name}</span>
                                </button>
                            ) : null}
                        />
                    )}
                />
            ) : (
                <p className="hidden h-full items-center justify-center text-sm text-neutral-500 md:flex">No document open</p>
            )}
        </div>
    );
}
