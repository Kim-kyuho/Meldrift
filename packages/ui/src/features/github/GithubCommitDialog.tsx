import { useEffect, useEffectEvent, useMemo, useState, type FormEvent } from "react";
import { ImageOff } from "lucide-react";
import { imageBytesToBlob } from "@meldrift/board-data/image-file";
import ExplorerDialog from "../explorer/ExplorerDialog";
import { explorerActionTone as tone } from "../explorer/explorer-action-style";
import { canvasPathFor, isMarkdownPath } from "./github-paths";
import type { CommitConflict, CommitDocument, CommitMessage, CommitPlan, RemovedImage } from "./github-commit";
import GithubDiffView, { diffSummary, type DiffMode } from "./GithubDiffView";

export type CommitSelection = {
    documents: Set<string>;
    removedImages: Set<string>;
    message: CommitMessage;
    newBranch?: string;
};

type GithubCommitDialogProps = {
    plan: CommitPlan;
    branch: string;
    busy: boolean;
    error: string;
    conflicts: CommitConflict[] | null;
    readImage: (image: RemovedImage) => Promise<Uint8Array>;
    onClose: () => void;
    onCommit: (selection: CommitSelection) => void;
    onDiscard: (path: string) => void;
};

const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 text-sm font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40";
const input = "block w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm";
const kindTone: Record<CommitDocument["kind"], string> = {
    A: "text-emerald-700",
    M: "text-amber-700",
    R: "text-sky-700",
    D: "text-rose-700",
};

function formatBytes(bytes: number) {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// 올린 이미지 문서는 자기 경로의 이미지 하나만 더한다.
function uploadedImageOf(document: CommitDocument) {
    return document.addedImages.find((image) => image.path === document.path);
}

function documentSummary(document: CommitDocument) {
    if (uploadedImageOf(document)) {
        return "Image";
    }
    if (document.kind === "D") {
        return `−${diffSummary(document.textBefore, "").removed}`;
    }
    const after = document.textAfter ?? "";
    if (after === document.textBefore) {
        return document.kind === "R" ? "No content changes" : "Canvas only";
    }
    const { added, removed } = diffSummary(document.textBefore, after);
    return `+${added} −${removed}`;
}

function downloadDocument(document: CommitDocument) {
    const type = isMarkdownPath(document.path) ? "text/markdown" : "text/plain";
    const url = URL.createObjectURL(new Blob([document.textAfter ?? ""], { type }));
    const link = window.document.createElement("a");
    link.href = url;
    link.download = document.path.split("/").pop() ?? "document.md";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ImagePreview({ label, mimeType, data, image, readImage, className = "size-10 object-cover" }: {
    label: string;
    mimeType: string;
    data?: Uint8Array;
    image?: RemovedImage;
    readImage: (image: RemovedImage) => Promise<Uint8Array>;
    className?: string;
}) {
    const [url, setUrl] = useState<string | null>(null);
    const read = useEffectEvent((removed: RemovedImage) => readImage(removed));

    useEffect(() => {
        let live = true;
        let objectUrl: string | null = null;
        const load = data ? Promise.resolve(data) : image ? read(image) : Promise.reject(new Error("No image"));
        load
            .then((bytes) => {
                if (live) {
                    objectUrl = URL.createObjectURL(imageBytesToBlob(bytes, mimeType));
                    setUrl(objectUrl);
                }
            })
            .catch(() => setUrl(null));
        return () => {
            live = false;
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [data, image, mimeType]);

    if (!url) {
        return (
            <span className="grid size-10 shrink-0 place-items-center rounded border border-neutral-200 bg-neutral-50">
                <ImageOff aria-hidden="true" className="size-4 text-neutral-400" />
            </span>
        );
    }
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={label} className={`shrink-0 rounded border border-neutral-200 ${className}`} />;
}

function ConflictList({ conflicts, plan, busy, onDiscard, onClose }: {
    conflicts: CommitConflict[];
    plan: CommitPlan;
    busy: boolean;
    onDiscard: (path: string) => void;
    onClose: () => void;
}) {
    return (
        <div className="space-y-3 p-4 text-sm">
            <p>These files changed on GitHub and were not committed. Download your version or discard your local changes.</p>
            <ul className="space-y-2">
                {conflicts.map((conflict) => {
                    const document = plan.documents.find((item) => item.path === conflict.path);
                    return (
                        <li key={conflict.path} className="flex flex-wrap items-center gap-2 rounded-md border border-neutral-200 p-2">
                            <span className="min-w-0 flex-1 truncate font-medium" title={conflict.path}>{conflict.path}</span>
                            <span className="w-full text-xs text-rose-700">{conflict.reason}</span>
                            {document && document.textAfter !== null && (
                                <button type="button" className={button} disabled={busy} onClick={() => downloadDocument(document)}>
                                    {isMarkdownPath(document.path) ? "Download Markdown" : "Download file"}
                                </button>
                            )}
                            <button type="button" className={`${button} ${tone.rose}`} disabled={busy} onClick={() => onDiscard(conflict.path)}>
                                Discard local changes
                            </button>
                        </li>
                    );
                })}
            </ul>
            <div className="flex justify-end">
                <button type="button" className={button} disabled={busy} onClick={onClose}>Close</button>
            </div>
        </div>
    );
}

export default function GithubCommitDialog({
    plan,
    branch,
    busy,
    error,
    conflicts,
    readImage,
    onClose,
    onCommit,
    onDiscard,
}: GithubCommitDialogProps) {
    const committable = plan.documents.filter((document) => !document.blocked);
    const [selected, setSelected] = useState(() => new Set(committable.map((document) => document.path)));
    const [removed, setRemoved] = useState(() => new Set(plan.documents.flatMap((document) => {
        return document.removedImages.filter((image) => image.checked).map((image) => image.path);
    })));
    const [focusedPath, setFocusedPath] = useState(plan.documents[0]?.path ?? "");
    const [mode, setMode] = useState<DiffMode>("unified");
    const [headline, setHeadline] = useState("");
    const [body, setBody] = useState("");
    const [toNewBranch, setToNewBranch] = useState(false);
    const [newBranch, setNewBranch] = useState("");
    const focused = useMemo(() => plan.documents.find((document) => document.path === focusedPath), [plan, focusedPath]);
    const focusedImage = focused && uploadedImageOf(focused);
    const canCommit = !busy && selected.size > 0 && headline.trim().length > 0 && (!toNewBranch || newBranch.trim().length > 0);

    function toggle<T>(set: Set<T>, value: T, on: boolean) {
        const next = new Set(set);
        if (on) {
            next.add(value);
        } else {
            next.delete(value);
        }
        return next;
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canCommit) {
            return;
        }
        onCommit({
            documents: selected,
            removedImages: removed,
            message: { headline: headline.trim(), body: body.trim() },
            newBranch: toNewBranch ? newBranch.trim() : undefined,
        });
    }

    if (conflicts) {
        return (
            <ExplorerDialog title="Commit conflicts" onClose={onClose}>
                <ConflictList conflicts={conflicts} plan={plan} busy={busy} onDiscard={onDiscard} onClose={onClose} />
            </ExplorerDialog>
        );
    }

    return (
        <ExplorerDialog title={`Commit to ${branch}`} onClose={onClose} wide>
            <form className="space-y-3 p-4" onSubmit={submit}>
                <div className="grid gap-3 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
                    <ul aria-label="Changed documents" className="max-h-[50dvh] space-y-1 overflow-auto text-sm">
                        {plan.documents.map((document) => (
                            <li key={document.path} className={`rounded-md border p-2 ${focusedPath === document.path ? "border-sky-400" : "border-neutral-200"}`}>
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <input
                                        type="checkbox"
                                        aria-label={`Commit ${document.path}`}
                                        checked={selected.has(document.path)}
                                        disabled={Boolean(document.blocked) || busy}
                                        onChange={(event) => setSelected(toggle(selected, document.path, event.target.checked))}
                                    />
                                    <span className={`font-mono text-xs font-semibold ${kindTone[document.kind]}`}>{document.kind}</span>
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 truncate text-left hover:underline"
                                        title={document.origin && document.kind === "R" ? `${document.path} ← ${document.origin.path}` : document.path}
                                        onClick={() => setFocusedPath(document.path)}
                                    >
                                        {document.path}
                                    </button>
                                    <span className="shrink-0 text-xs text-neutral-500">{documentSummary(document)}</span>
                                </div>
                                {document.kind === "R" && document.origin && (
                                    <p className="truncate pl-6 text-xs text-neutral-500">← {document.origin.path}</p>
                                )}
                                {document.blocked && <p role="alert" className="pl-6 text-xs text-rose-700">{document.blocked}</p>}
                                <ul className="space-y-1 pl-6 pt-1 text-xs text-neutral-600">
                                    {document.canvasChanged && document.canvasAfter !== null && (
                                        <li className="truncate" title={canvasPathFor(document.path)}>Canvas {canvasPathFor(document.path)}</li>
                                    )}
                                    {document.addedImages.map((image) => (
                                        <li key={image.path} className="flex items-center gap-1.5">
                                            <ImagePreview label={image.path} mimeType={image.mimeType} data={image.data} readImage={readImage} />
                                            <span className="font-mono font-semibold text-emerald-700">A</span>
                                            <span className="min-w-0 flex-1 truncate" title={image.path}>{image.path}</span>
                                            <span className="shrink-0">{formatBytes(image.data.byteLength)}</span>
                                        </li>
                                    ))}
                                    {document.removedImages.map((image) => (
                                        <li key={image.path} className="flex items-center gap-1.5">
                                            <input
                                                type="checkbox"
                                                aria-label={`Delete ${image.path}`}
                                                checked={removed.has(image.path)}
                                                disabled={busy}
                                                onChange={(event) => setRemoved(toggle(removed, image.path, event.target.checked))}
                                            />
                                            <ImagePreview label={image.path} mimeType={image.mimeType} image={image} readImage={readImage} />
                                            <span className="font-mono font-semibold text-rose-700">D</span>
                                            <span className="min-w-0 flex-1 truncate" title={image.path}>{image.path}</span>
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <section aria-label="Changes" className="min-w-0 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="min-w-0 truncate text-sm font-semibold" title={focused?.path}>{focused?.path}</h3>
                            <div role="group" aria-label="Diff layout" className="hidden shrink-0 rounded-md border border-neutral-200 p-0.5 text-xs md:inline-flex">
                                {(["unified", "split"] as const).map((value) => (
                                    <button
                                        key={value}
                                        type="button"
                                        aria-pressed={mode === value}
                                        onClick={() => setMode(value)}
                                        className={`rounded px-2 py-0.5 ${mode === value ? "bg-sky-100 font-semibold text-sky-800" : "text-neutral-600"}`}
                                    >
                                        {value === "unified" ? "Unified" : "Split"}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {focusedImage && (
                            <div className="flex max-h-[50dvh] justify-center overflow-auto rounded-md border border-neutral-200 p-3">
                                <ImagePreview
                                    label={focusedImage.path}
                                    mimeType={focusedImage.mimeType}
                                    data={focusedImage.data}
                                    readImage={readImage}
                                    className="max-h-[45dvh] max-w-full object-contain"
                                />
                            </div>
                        )}
                        {focused && !focusedImage && (
                            <div className="max-h-[50dvh] space-y-2 overflow-auto rounded-md border border-neutral-200">
                                <GithubDiffView
                                    label={isMarkdownPath(focused.path) ? "Markdown diff" : "Code diff"}
                                    before={focused.textBefore}
                                    after={focused.textAfter ?? ""}
                                    mode={mode}
                                />
                                {(focused.canvasChanged || focused.kind === "D") && (focused.canvasBefore !== null || focused.canvasAfter !== null) && (
                                    <details className="border-t border-neutral-200 text-xs">
                                        <summary className="cursor-pointer px-2 py-1.5 text-neutral-600">Canvas diff</summary>
                                        <GithubDiffView
                                            label="Canvas diff"
                                            before={focused.canvasBefore ?? ""}
                                            after={focused.canvasAfter ?? ""}
                                            mode={mode}
                                        />
                                    </details>
                                )}
                            </div>
                        )}
                    </section>
                </div>
                {!plan.referencesChecked && plan.documents.some((document) => document.removedImages.length) && (
                    <p className="text-xs text-amber-700">
                        Other documents were not checked for these images. Images to delete are unchecked by default.
                    </p>
                )}
                <label className="block space-y-1 text-sm">
                    <span>Message</span>
                    <input value={headline} required maxLength={200} onChange={(event) => setHeadline(event.target.value)} className={input} />
                </label>
                <label className="block space-y-1 text-sm">
                    <span>Description</span>
                    <textarea value={body} rows={2} onChange={(event) => setBody(event.target.value)} className={input} />
                </label>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={toNewBranch} onChange={(event) => setToNewBranch(event.target.checked)} />
                        Commit to a new branch
                    </label>
                    {toNewBranch && (
                        <input
                            aria-label="New branch name"
                            value={newBranch}
                            maxLength={200}
                            onChange={(event) => setNewBranch(event.target.value)}
                            className={`${input} w-auto flex-1`}
                        />
                    )}
                </div>
                {error && <p role="alert" className="wrap-break-word text-sm text-rose-700">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className={button} disabled={busy} onClick={onClose}>Cancel</button>
                    <button type="submit" className={`${button} ${tone.emerald}`} disabled={!canCommit}>
                        Commit {selected.size} file{selected.size === 1 ? "" : "s"}
                    </button>
                </div>
            </form>
        </ExplorerDialog>
    );
}
