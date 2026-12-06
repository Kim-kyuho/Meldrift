export type DiffLine = {
    type: "context" | "add" | "remove";
    text: string;
    oldNumber: number | null;
    newNumber: number | null;
};

export type DiffHunk = {
    oldStart: number;
    oldLines: number;
    newStart: number;
    newLines: number;
    lines: DiffLine[];
};

export type LineDiff = {
    hunks: DiffHunk[];
    added: number;
    removed: number;
};

type Operation = { type: DiffLine["type"]; oldIndex: number; newIndex: number };

const maxEditDistance = 2000;

function splitLines(text: string) {
    if (!text) {
        return [];
    }
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (lines[lines.length - 1] === "") {
        lines.pop();
    }
    return lines;
}

/**
 * Myers 알고리즘으로 가장 짧은 편집을 찾는다. 단계마다 [-d, d] 범위만 기록해 메모리는 편집 거리의 제곱에 비례한다.
 * 편집 거리가 maxEditDistance를 넘으면 전부 지우고 전부 더한 것으로 본다.
 */
function shortestEdit(before: string[], after: string[]): Operation[] {
    const n = before.length;
    const m = after.length;
    const limit = Math.min(n + m, maxEditDistance);
    const trace: Int32Array[] = [];
    let frontier = new Int32Array(3);
    let found = -1;

    for (let d = 0; d <= limit && found < 0; d += 1) {
        const next = new Int32Array(2 * d + 3);
        for (let k = -d; k <= d; k += 2) {
            const down = k === -d || (k !== d && frontier[k - 1 + d] < frontier[k + 1 + d]);
            let x = down ? frontier[k + 1 + d] : frontier[k - 1 + d] + 1;
            let y = x - k;
            while (x < n && y < m && before[x] === after[y]) {
                x += 1;
                y += 1;
            }
            next[k + d + 1] = x;
            if (x >= n && y >= m) {
                found = d;
            }
        }
        trace.push(next);
        frontier = next;
    }

    if (found < 0) {
        return [
            ...before.map((_, index) => ({ type: "remove" as const, oldIndex: index, newIndex: -1 })),
            ...after.map((_, index) => ({ type: "add" as const, oldIndex: -1, newIndex: index })),
        ];
    }

    const operations: Operation[] = [];
    let x = n;
    let y = m;
    for (let d = found; d > 0; d -= 1) {
        const previous = trace[d - 1];
        const k = x - y;
        const down = k === -d || (k !== d && previous[k - 1 + d] < previous[k + 1 + d]);
        const previousK = down ? k + 1 : k - 1;
        const previousX = previous[previousK + d];
        const previousY = previousX - previousK;

        while (x > previousX && y > previousY) {
            x -= 1;
            y -= 1;
            operations.push({ type: "context", oldIndex: x, newIndex: y });
        }
        if (down) {
            y -= 1;
            operations.push({ type: "add", oldIndex: -1, newIndex: y });
        } else {
            x -= 1;
            operations.push({ type: "remove", oldIndex: x, newIndex: -1 });
        }
    }
    while (x > 0 && y > 0) {
        x -= 1;
        y -= 1;
        operations.push({ type: "context", oldIndex: x, newIndex: y });
    }
    return operations.reverse();
}

function toLines(operations: Operation[], before: string[], after: string[], offset: number): DiffLine[] {
    return operations.map((operation) => ({
        type: operation.type,
        text: operation.type === "add" ? after[operation.newIndex] : before[operation.oldIndex],
        oldNumber: operation.oldIndex >= 0 ? operation.oldIndex + offset + 1 : null,
        newNumber: operation.newIndex >= 0 ? operation.newIndex + offset + 1 : null,
    }));
}

function groupHunks(lines: DiffLine[], context: number): DiffHunk[] {
    const changed = lines.flatMap((line, index) => line.type === "context" ? [] : [index]);
    const hunks: DiffHunk[] = [];
    let start = -1;
    let end = -1;

    // 지운 줄이 없는 hunk는 GitHub처럼 그 앞 줄 번호를 시작으로 쓴다.
    const flush = () => {
        const slice = lines.slice(start, end + 1);
        const oldNumbers = slice.flatMap((line) => line.oldNumber ?? []);
        const newNumbers = slice.flatMap((line) => line.newNumber ?? []);
        const before = lines.slice(0, start);
        const lastOld = before.findLast((line) => line.oldNumber !== null)?.oldNumber ?? 0;
        const lastNew = before.findLast((line) => line.newNumber !== null)?.newNumber ?? 0;
        hunks.push({
            oldStart: oldNumbers[0] ?? lastOld,
            oldLines: oldNumbers.length,
            newStart: newNumbers[0] ?? lastNew,
            newLines: newNumbers.length,
            lines: slice,
        });
    };

    for (const index of changed) {
        const from = Math.max(0, index - context);
        const to = Math.min(lines.length - 1, index + context);
        if (start >= 0 && from <= end + 1) {
            end = to;
            continue;
        }
        if (start >= 0) {
            flush();
        }
        start = from;
        end = to;
    }
    if (start >= 0) {
        flush();
    }
    return hunks;
}

/** 줄 단위 unified diff. 바뀐 줄 앞뒤 context 줄만 남기고 나머지는 접는다. */
export function diffLines(beforeText: string, afterText: string, context = 3): LineDiff {
    const before = splitLines(beforeText);
    const after = splitLines(afterText);

    let prefix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
        prefix += 1;
    }
    let suffix = 0;
    while (suffix < before.length - prefix && suffix < after.length - prefix
        && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) {
        suffix += 1;
    }

    const middleBefore = before.slice(prefix, before.length - suffix);
    const middleAfter = after.slice(prefix, after.length - suffix);
    const middle = toLines(shortestEdit(middleBefore, middleAfter), middleBefore, middleAfter, prefix);
    const lines: DiffLine[] = [
        ...before.slice(0, prefix).map((text, index) => ({ type: "context" as const, text, oldNumber: index + 1, newNumber: index + 1 })),
        ...middle,
        ...before.slice(before.length - suffix).map((text, index) => ({
            type: "context" as const,
            text,
            oldNumber: before.length - suffix + index + 1,
            newNumber: after.length - suffix + index + 1,
        })),
    ];

    return {
        hunks: groupHunks(lines, context),
        added: middle.filter((line) => line.type === "add").length,
        removed: middle.filter((line) => line.type === "remove").length,
    };
}
