import {
    boardMargin,
    boxesCollide,
    pickScatterPosition,
    scatterMinGap,
    type BoardBounds,
    type Frame,
    type Rect,
} from "@meldrift/core/board-plan";

type Size = { width: number; height: number };
type Point = { x: number; y: number };

export type ScatterSection = Size & {
    /** 묶음 왼쪽 위에서 메모 중심까지의 거리. 앞 섹션과의 방향은 메모 중심끼리 비교한다. */
    memoCenter: Point;
};

export type PreviousSection = {
    box: Rect;
    memoCenter: Point;
};

// 첫 섹션은 메모와 첨부 묶음 전체가 보드 왼쪽·위 가장자리에서 이만큼 안쪽에 오게 둔다.
const firstSectionInset = 400;
// 섹션은 이미 놓인 카드와 minSectionGap 이상, 앞 섹션 묶음과는 maxSectionGap 이하로 떨어진 자리에 둔다.
const minSectionGap = scatterMinGap + 200;
const maxSectionGap = 600;
// 그 범위에 자리가 없으면 간격 상한을 이 배수로 넓혀 다시 찾는다.
const sectionGapGrowth = [1, 2, 4];
// 앞 섹션 주변에서 빈자리 후보를 이만큼 뽑아 첫 섹션 자리에 가장 가까운 곳을 고른다.
// 왼쪽 위만 막으면 섹션이 이어질수록 오른쪽 아래로 흘러가 보드 끝에 닿으므로, 무리를 첫 섹션 쪽으로 모은다.
const compactCandidateCount = 6;
const compactRandomAttempts = 80;

// 32비트 FNV-1a 해시. 같은 문자열은 같은 시드가 된다.
function hashSeed(seed: string): number {
    let hash = 0x811c9dc5;
    for (let index = 0; index < seed.length; index += 1) {
        hash ^= seed.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/**
 * 시드가 같으면 같은 순서로 0 이상 1 미만의 수를 내는 난수 생성기(mulberry32).
 * 같은 문서를 다시 가져오거나 같은 초안을 여러 번 미리 볼 때 배치가 흔들리지 않게 한다.
 */
export function createSeededRandom(seed: string): () => number {
    let state = hashSeed(seed);
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function isOutsideBoard(rect: Rect, board: BoardBounds): boolean {
    return rect.x < 0 || rect.y < 0 || rect.x + rect.width > board.width || rect.y + rect.height > board.height;
}

/** 사각형이 보드 안에 있고, 이미 놓인 카드와 scatterMinGap 이상 떨어져 있는지 본다. */
export function isFreeSpot(rect: Rect, board: BoardBounds, occupied: Rect[]): boolean {
    return !isOutsideBoard(rect, board) && !occupied.some((placed) => boxesCollide(rect, placed));
}

// 두 사각형 사이 빈 간격. 가로·세로 간격 중 큰 값이다(겹침 판정 boxesCollide와 같은 기준).
function getGap(a: Rect, b: Rect): number {
    const horizontal = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
    const vertical = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
    return Math.max(horizontal, vertical);
}

// 사각형이 보드 안에 있고, 이미 놓인 카드와 minSectionGap 이상 떨어져 있는지 본다.
function isSectionSpot(rect: Rect, board: BoardBounds, occupied: Rect[]): boolean {
    return !isOutsideBoard(rect, board) && occupied.every((placed) => getGap(rect, placed) >= minSectionGap);
}

// 섹션을 position에 놓았을 때 앞 섹션 다음으로 와도 되는 방향인지 본다.
// - 메모 중심이 앞 메모 중심을 지나는 십자선으로 나눈 네 사분면(왼쪽 위·오른쪽 위·왼쪽 아래·오른쪽 아래) 중
//   왼쪽 위에 들어가지 않는다.
// - 묶음 중심이 앞 묶음 중심보다 왼쪽이면, 묶음 위 끝이 앞 묶음 아래 끝보다 아래에 있다.
// - 묶음 중심이 앞 묶음 중심보다 위면, 묶음 왼쪽 끝이 앞 묶음 오른쪽 끝보다 오른쪽에 있다.
function followsDirection(section: ScatterSection, position: Point, previous: PreviousSection): boolean {
    const memoCenter = { x: position.x + section.memoCenter.x, y: position.y + section.memoCenter.y };
    if (memoCenter.x < previous.memoCenter.x && memoCenter.y < previous.memoCenter.y) {
        return false;
    }
    const { box } = previous;
    const isLeft = position.x + section.width / 2 < box.x + box.width / 2;
    if (isLeft && position.y < box.y + box.height) {
        return false;
    }
    const isAbove = position.y + section.height / 2 < box.y + box.height / 2;
    return !isAbove || position.x >= box.x + box.width;
}

// 기준 사각형에서 gap 이내에 묶음 왼쪽 위가 올 수 있는 범위. 보드 여백 안으로 자른다.
function getLimitsAround(anchor: Rect, size: Size, gap: number, board: BoardBounds) {
    return {
        minX: Math.max(boardMargin, anchor.x - gap - size.width),
        maxX: Math.min(board.width - boardMargin - size.width, anchor.x + anchor.width + gap),
        minY: Math.max(boardMargin, anchor.y - gap - size.height),
        maxY: Math.min(board.height - boardMargin - size.height, anchor.y + anchor.height + gap),
    };
}

// 범위 안에서 fits를 만족하는 자리를 무작위로 compactCandidateCount개까지 뽑아 origin에 가장 가까운 곳을 고른다.
// 무작위로 하나도 못 찾으면 격자를 훑는 pickScatterPosition에 맡긴다.
function pickCompactPosition(
    limits: Frame,
    fits: (x: number, y: number) => boolean,
    random: () => number,
    origin: Point,
): Point | null {
    let best: Point | null = null;
    let bestDistance = Infinity;
    let found = 0;
    for (let attempt = 0; attempt < compactRandomAttempts && found < compactCandidateCount; attempt += 1) {
        const x = Math.round(limits.minX + random() * (limits.maxX - limits.minX));
        const y = Math.round(limits.minY + random() * (limits.maxY - limits.minY));
        if (!fits(x, y)) {
            continue;
        }
        found += 1;
        const distance = (x - origin.x) ** 2 + (y - origin.y) ** 2;
        if (distance < bestDistance) {
            best = { x, y };
            bestDistance = distance;
        }
    }
    return best ?? pickScatterPosition(limits, fits, random);
}

/**
 * 문서 순서대로 섹션(메모와 첨부 묶음)을 놓을 자리를 찾는다.
 * - 첫 섹션(previous가 null)은 묶음 전체가 보드 왼쪽·위 가장자리에서 firstSectionInset 안쪽에 오게 둔다.
 *   그 자리가 막혀 있으면 그 자리 가까이에서 빈자리를 찾는다.
 * - 다음 섹션은 이미 놓인 카드와 minSectionGap 이상, 앞 섹션 묶음과는 maxSectionGap 이하로 떨어지고,
 *   followsDirection의 방향을 지키는 빈자리를 찾는다. `next`를 주면 그 다음 섹션이 같은 규칙으로
 *   들어갈 자리가 남는 곳을 먼저 고른다.
 * - 자리가 없으면 간격 상한을 넓혀 가며 찾고, 그래도 없으면 섹션을 버리지 않도록 보드 전체에서 방향만 지켜 찾는다.
 *   방향 조건 때문에 섹션은 왼쪽 위로 되돌아가지 못해 긴 문서는 보드 오른쪽 아래 끝에 닿는다. 그때는 방향 조건 없이
 *   첫 섹션 자리에 가까운 빈자리에서 다시 이어 가고, 마지막에는 간격 하한 없이 scatterMinGap만 지켜 찾는다.
 */
export function findSectionPosition(
    section: ScatterSection,
    board: BoardBounds,
    occupied: Rect[],
    random: () => number,
    previous: PreviousSection | null,
    next: ScatterSection | null = null,
): Point | null {
    const size = { width: section.width, height: section.height };
    const boardLimits = {
        minX: boardMargin,
        maxX: board.width - boardMargin - size.width,
        minY: boardMargin,
        maxY: board.height - boardMargin - size.height,
    };
    if (boardLimits.maxX < boardLimits.minX || boardLimits.maxY < boardLimits.minY) {
        return null;
    }

    const isFree = (x: number, y: number) => isSectionSpot({ x, y, ...size }, board, occupied);
    const start = {
        x: Math.min(firstSectionInset, boardLimits.maxX),
        y: Math.min(firstSectionInset, boardLimits.maxY),
    };
    if (!previous && isFree(start.x, start.y)) {
        return start;
    }

    const anchor = previous?.box ?? { ...start, ...size };
    const followsPrevious = (x: number, y: number) => !previous || followsDirection(section, { x, y }, previous);

    // 이 자리에 놓았을 때 다음 섹션이 규칙대로 들어갈 빈자리가 남는지 본다. 앞 섹션이 이미 놓인 카드에 둘러싸여
    // 간격 상한 안에 자리가 없어지는 일을 줄인다.
    const leavesRoomForNext = (x: number, y: number) => {
        if (!next) {
            return true;
        }
        const box = { x, y, ...size };
        const center = { x: x + section.memoCenter.x, y: y + section.memoCenter.y };
        const nextSize = { width: next.width, height: next.height };
        const limits = getLimitsAround(box, nextSize, maxSectionGap, board);
        if (limits.maxX < limits.minX || limits.maxY < limits.minY) {
            return false;
        }
        const placed = [...occupied, box];
        return pickScatterPosition(
            limits,
            (nextX, nextY) => isSectionSpot({ x: nextX, y: nextY, ...nextSize }, board, placed)
                && getGap({ x: nextX, y: nextY, ...nextSize }, box) <= maxSectionGap
                && followsDirection(next, { x: nextX, y: nextY }, { box, memoCenter: center }),
            random,
        ) !== null;
    };

    const searchAround = (gap: number, accepts: (x: number, y: number) => boolean) => {
        const limits = getLimitsAround(anchor, size, gap, board);
        if (limits.maxX < limits.minX || limits.maxY < limits.minY) {
            return null;
        }
        return pickCompactPosition(
            limits,
            (x, y) => isFree(x, y) && getGap({ x, y, ...size }, anchor) <= gap && followsPrevious(x, y) && accepts(x, y),
            random,
            start,
        );
    };

    const withRoom = searchAround(maxSectionGap, leavesRoomForNext);
    if (withRoom) {
        return withRoom;
    }
    for (const scale of sectionGapGrowth) {
        const position = searchAround(maxSectionGap * scale, () => true);
        if (position) {
            return position;
        }
    }

    return pickCompactPosition(boardLimits, (x, y) => isFree(x, y) && followsPrevious(x, y), random, anchor)
        ?? pickCompactPosition(boardLimits, isFree, random, start)
        ?? pickScatterPosition(boardLimits, (x, y) => isFreeSpot({ x, y, ...size }, board, occupied), random);
}
