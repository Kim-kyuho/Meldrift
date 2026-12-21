import type { ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { explorerActionTone } from "../explorer/explorer-action-style";
import { baseName } from "./github-paths";

/** 열린 파일의 머리줄. 탐색기를 숨기면 파일 이름이 탐색기를 다시 여는 버튼이 된다. */
export default function GithubFileHeader({ path, sidebarHidden, onShowSidebar, children }: {
    path: string;
    sidebarHidden: boolean;
    onShowSidebar: () => void;
    children?: ReactNode;
}) {
    return (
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
            {children}
        </div>
    );
}
