import { useMemo } from "react";
import { diffLines, type DiffHunk, type DiffLine } from "./github-diff";

export type DiffMode = "unified" | "split";

type SplitRow = { left: DiffLine | null; right: DiffLine | null };

const lineTone: Record<DiffLine["type"], string> = {
    context: "",
    add: "bg-emerald-50 text-emerald-900",
    remove: "bg-rose-50 text-rose-900",
};
const marker: Record<DiffLine["type"], string> = { context: " ", add: "+", remove: "-" };
const cell = "whitespace-pre-wrap break-all px-2 align-top";
const numberCell = "w-10 select-none px-1 text-right align-top text-neutral-400";

// 지운 줄과 더한 줄이 이어지면 같은 행에 나란히 놓는다.
function splitRows(lines: DiffLine[]): SplitRow[] {
    const rows: SplitRow[] = [];
    let removed: DiffLine[] = [];
    let added: DiffLine[] = [];
    const flush = () => {
        for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
            rows.push({ left: removed[index] ?? null, right: added[index] ?? null });
        }
        removed = [];
        added = [];
    };

    for (const line of lines) {
        if (line.type === "remove") {
            removed.push(line);
        } else if (line.type === "add") {
            added.push(line);
        } else {
            flush();
            rows.push({ left: line, right: line });
        }
    }
    flush();
    return rows;
}

function hunkHeader(hunk: DiffHunk) {
    return `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`;
}

function UnifiedHunk({ hunk }: { hunk: DiffHunk }) {
    return hunk.lines.map((line, index) => (
        <tr key={index} className={lineTone[line.type]}>
            <td className={numberCell}>{line.oldNumber}</td>
            <td className={numberCell}>{line.newNumber}</td>
            <td className={cell}>{`${marker[line.type]} ${line.text}`}</td>
        </tr>
    ));
}

function SplitHunk({ hunk }: { hunk: DiffHunk }) {
    return splitRows(hunk.lines).map(({ left, right }, index) => (
        <tr key={index}>
            <td className={numberCell}>{left?.oldNumber}</td>
            <td className={`${cell} ${left ? lineTone[left.type] : "bg-neutral-50"}`}>{left?.text}</td>
            <td className={numberCell}>{right?.newNumber}</td>
            <td className={`${cell} ${right ? lineTone[right.type] : "bg-neutral-50"}`}>{right?.text}</td>
        </tr>
    ));
}

export default function GithubDiffView({ before, after, mode, label }: {
    before: string;
    after: string;
    mode: DiffMode;
    label: string;
}) {
    const diff = useMemo(() => diffLines(before, after), [before, after]);
    if (!diff.hunks.length) {
        return <p className="px-2 py-3 text-xs text-neutral-500">No content changes</p>;
    }

    return (
        <table aria-label={label} className="w-full table-fixed border-collapse font-mono text-xs leading-5">
            {mode === "split" ? (
                <colgroup>
                    <col className="w-10" />
                    <col />
                    <col className="w-10" />
                    <col />
                </colgroup>
            ) : (
                <colgroup>
                    <col className="w-10" />
                    <col className="w-10" />
                    <col />
                </colgroup>
            )}
            {diff.hunks.map((hunk, index) => (
                <tbody key={index}>
                    <tr className="bg-sky-50 text-sky-800">
                        <td colSpan={mode === "split" ? 4 : 3} className="px-2 py-0.5">{hunkHeader(hunk)}</td>
                    </tr>
                    {mode === "split" ? <SplitHunk hunk={hunk} /> : <UnifiedHunk hunk={hunk} />}
                </tbody>
            ))}
        </table>
    );
}

export function diffSummary(before: string, after: string) {
    const { added, removed } = diffLines(before, after);
    return { added, removed };
}
