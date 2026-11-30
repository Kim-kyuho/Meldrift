"use client";

import { useEffect, useState } from "react";
import { defaultBoard } from "@meldrift/board-data/board-state";
import { createBoardDatabase } from "@meldrift/board-data/browser-db/client";
import ExplorerPane from "./ExplorerPane";
import ExplorerWorkspace from "./ExplorerWorkspace";
import { useExplorerProject } from "./useExplorerProject";

export default function Explorer({ homeHref }: { homeHref: string }) {
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [codec] = useState(() => createBoardDatabase("meldrift-explorer-codec", defaultBoard));
    useEffect(() => () => codec.close(), [codec]);
    const project = useExplorerProject(codec);
    const active = project.active;
    const locked = project.busy || Boolean(project.pending);
    return (
        <div className="relative flex h-dvh w-full overflow-hidden bg-neutral-50">
            <ExplorerPane
                homeHref={homeHref}
                project={project}
                hidden={Boolean(active) && !sidebarOpen}
                onHide={() => setSidebarOpen(false)}
            />
            <ExplorerWorkspace
                active={active && { ...active, title: project.activePath }}
                canvasKey={project.canvasKey}
                locked={locked}
                sidebarOpen={sidebarOpen}
                onToggleSidebar={() => setSidebarOpen((open) => !open)}
                onWorkspaceState={project.setWorkspace}
            />
        </div>
    );
}
