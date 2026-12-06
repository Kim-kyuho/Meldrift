import { FolderGit2, GitBranch, GitBranchPlus } from "lucide-react";
import { explorerActionTone as tone } from "../explorer/explorer-action-style";
import type { GithubBranch, GithubRepository } from "./github-api";

type GithubBranchMenuProps = {
    repositories: GithubRepository[];
    repository: GithubRepository | null;
    branches: GithubBranch[];
    branch: string;
    appSlug?: string;
    disabled: boolean;
    onRepository: (id: number) => void;
    onBranch: (name: string) => void;
    onNewBranch: () => void;
};

const select = "min-w-0 flex-1 truncate rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm text-black disabled:opacity-40";

export default function GithubBranchMenu({
    repositories,
    repository,
    branches,
    branch,
    appSlug,
    disabled,
    onRepository,
    onBranch,
    onNewBranch,
}: GithubBranchMenuProps) {
    return (
        <div className="space-y-1.5 border-b border-neutral-200 p-2">
            <div className="flex min-w-0 items-center gap-1.5">
                <FolderGit2 aria-hidden="true" className="size-4 shrink-0 text-neutral-500" />
                <select
                    aria-label="Repository"
                    className={select}
                    value={repository?.id ?? ""}
                    disabled={disabled || !repositories.length}
                    onChange={(event) => onRepository(Number(event.target.value))}
                >
                    <option value="" disabled>{repositories.length ? "Choose a repository" : "No repositories"}</option>
                    {repositories.map((item) => (
                        <option key={item.id} value={item.id}>{item.fullName}</option>
                    ))}
                </select>
            </div>
            {appSlug && (
                <a
                    href={`https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new`}
                    target="_blank"
                    rel="noreferrer"
                    className="block px-6 text-xs text-sky-700 hover:underline"
                >
                    Add repository
                </a>
            )}
            {repository && (
                <div className="flex min-w-0 items-center gap-1.5">
                    <GitBranch aria-hidden="true" className="size-4 shrink-0 text-neutral-500" />
                    <select
                        aria-label="Branch"
                        className={select}
                        value={branch}
                        disabled={disabled}
                        onChange={(event) => onBranch(event.target.value)}
                    >
                        {branches.map((item) => (
                            <option key={item.name} value={item.name}>{item.protected ? `${item.name} (protected)` : item.name}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        aria-label="New branch"
                        title="New branch"
                        disabled={disabled}
                        onClick={onNewBranch}
                        className={`grid size-7 shrink-0 place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-40 ${tone.indigo}`}
                    >
                        <GitBranchPlus aria-hidden="true" className="size-4" />
                    </button>
                </div>
            )}
        </div>
    );
}
