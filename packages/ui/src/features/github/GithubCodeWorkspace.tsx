import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Code, LayoutDashboard, PanelLeft } from "lucide-react";
import {
    configureTreeSitter, createCodeWorkspace, type CodeWorkspace, type CodeWorkspacePane, type FocusRequest,
} from "@meldrift/code-engine";
import { explorerActionTone } from "../explorer/explorer-action-style";
import { projectPathOf, readCodeLayout, repositoryPathOf, writeCodeLayout, type GithubCodeFiles } from "./github-code";
import { baseName } from "./github-paths";
import type { GithubCodeEditor } from "./useGithubProject";

const narrowScreen = "(max-width: 767px)";
const hiddenPaneStorageKey = "meldrift:github-code-hidden-pane";
const panes = [
    ["canvas", "Canvas", LayoutDashboard],
    ["source", "Source", Code],
] as const;

function readHiddenPane(): CodeWorkspacePane | null {
    try {
        const value = window.localStorage.getItem(hiddenPaneStorageKey);
        return value === "canvas" || value === "source" ? value : null;
    } catch {
        return null;
    }
}

function writeHiddenPane(pane: CodeWorkspacePane | null) {
    try {
        if (pane) {
            window.localStorage.setItem(hiddenPaneStorageKey, pane);
        } else {
            window.localStorage.removeItem(hiddenPaneStorageKey);
        }
    } catch {
        // Private mode or a full quota only forgets the hidden panel.
    }
}

/**
 * 코드 파일을 코드 캔버스(왼쪽)와 소스 편집기(오른쪽)로 연다. 둘 중 한쪽은 숨길 수 있고, 한쪽은 항상 남는다.
 * 같은 브랜치 head에서는 파일을 바꿔도 엔진 화면을 다시 만들지 않는다.
 */
export default function GithubCodeWorkspace({
    files,
    path,
    focus,
    assetsPath,
    locked,
    sidebarHidden,
    onShowSidebar,
    onEditor,
    onText,
    onOpenFile,
    onMessage,
}: {
    files: GithubCodeFiles;
    path: string;
    focus: FocusRequest | null;
    /** tree-sitter wasm을 받을 경로. */
    assetsPath: string;
    locked: boolean;
    sidebarHidden: boolean;
    onShowSidebar: () => void;
    onEditor: (editor: GithubCodeEditor | null) => void;
    onText: (path: string, text: string) => void;
    onOpenFile: (path: string, focus: FocusRequest) => void;
    onMessage: (message: string) => void;
}) {
    const container = useRef<HTMLDivElement>(null);
    const workspace = useRef<CodeWorkspace | null>(null);
    const [hiddenPane, setHiddenPane] = useState(readHiddenPane);

    const openFile = useEffectEvent((projectPath: string, request: FocusRequest) => {
        const target = repositoryPathOf(projectPath);
        if (target === path) {
            void workspace.current?.open(projectPath, request);
        } else {
            onOpenFile(target, request);
        }
    });
    const showMessage = useEffectEvent((message: string) => onMessage(message));
    const reportText = useEffectEvent((projectPath: string, text: string) => onText(repositoryPathOf(projectPath), text));
    const attachEditor = useEffectEvent((editor: GithubCodeEditor | null) => onEditor(editor));
    const currentHiddenPane = useEffectEvent(() => hiddenPane);

    useEffect(() => {
        configureTreeSitter((file) => `${assetsPath}/${file}`);
    }, [assetsPath]);

    useEffect(() => {
        const element = container.current;
        if (!element) {
            return;
        }

        const { project, repository } = files;
        const media = window.matchMedia(narrowScreen);
        const created = createCodeWorkspace(element, {
            project,
            direction: media.matches ? "vertical" : "horizontal",
            hiddenPane: currentHiddenPane(),
            layoutOf: (projectPath) => readCodeLayout(repository.id, repositoryPathOf(projectPath)),
            onLayoutChange: (projectPath, layout) => writeCodeLayout(repository.id, repositoryPathOf(projectPath), layout),
            onOpenFile: (projectPath, request) => openFile(projectPath, request),
            onMessage: (message) => showMessage(message),
        });
        workspace.current = created;

        // 편집기 입력은 잠시 뒤에 프로젝트로 넘어온다. 열린 파일이 바뀐 것만 알린다.
        const stopProject = project.onDidChange((changes) => {
            const current = created.getPath();
            if (current && changes.some((change) => change.kind === "change" && change.path === current)) {
                reportText(current, project.readFile(current) ?? "");
            }
        });
        const updateDirection = () => created.split.setDirection(media.matches ? "vertical" : "horizontal");
        media.addEventListener("change", updateDirection);
        attachEditor({
            flush: () => {
                const current = created.getPath();
                const text = created.editor.getValue();
                if (current && project.readFile(current) !== text) {
                    project.writeFile(current, text);
                }
            },
        });

        return () => {
            attachEditor(null);
            media.removeEventListener("change", updateDirection);
            created.destroy();
            stopProject();
            workspace.current = null;
        };
    }, [files]);

    useEffect(() => {
        void workspace.current?.open(projectPathOf(path), focus);
    }, [files, path, focus]);

    useEffect(() => {
        workspace.current?.setHiddenPane(hiddenPane);
        writeHiddenPane(hiddenPane);
    }, [files, hiddenPane]);

    return (
        <div className="flex min-w-0 flex-1 flex-col bg-white contain-[layout]" inert={locked}>
            <div className="flex min-h-11 min-w-0 items-center gap-2 border-b border-neutral-200 px-3">
                {sidebarHidden ? (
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
                        <span className="truncate text-black" title={path}>{baseName(path)}</span>
                    </button>
                ) : (
                    <h2 className="min-w-0 truncate px-1.5 text-sm font-semibold text-black" title={path}>{baseName(path)}</h2>
                )}
                <div role="group" aria-label="Panels" className="ml-auto flex shrink-0 items-center gap-1">
                    {panes.map(([pane, label, Icon]) => {
                        const visible = hiddenPane !== pane;
                        const onlyVisible = visible && hiddenPane !== null;
                        return (
                            <button
                                key={pane}
                                type="button"
                                aria-pressed={visible}
                                disabled={onlyVisible}
                                title={onlyVisible ? "One panel stays open" : `${visible ? "Hide" : "Show"} ${label}`}
                                onClick={() => setHiddenPane(hiddenPane === pane ? null : pane)}
                                className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${visible ? "bg-sky-100 text-sky-800" : "text-neutral-600 hover:bg-neutral-100"}`}
                            >
                                <Icon aria-hidden="true" className="size-4" />
                                {label}
                            </button>
                        );
                    })}
                </div>
            </div>
            <div ref={container} className="min-h-0 flex-1" />
        </div>
    );
}
