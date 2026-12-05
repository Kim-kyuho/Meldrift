import { boardMargin, memoWidth, mermaidSize, minMemoHeight, type Rect } from "@meldrift/core/board-plan";
import { cornerLinkRadius } from "@meldrift/core/cards";
import { sortMemosByOrder } from "@meldrift/core/memo-order";
import { defaultTableSource, type TableSource } from "@meldrift/core/table-card";
import { buildBoardDocumentSections } from "./board-markdown";
import type { PreparedImage } from "./image-file";
import { createSeededRandom, findSectionPosition, isFreeSpot, type PreviousSection } from "./board-scatter";
import {
    createAssetId,
    createSyncId,
    type BoardImage,
    type BoardMemo,
    type BoardMermaid,
    type BoardSnapshot,
    type BoardTable,
} from "./board-state";
import { getTableMinHeight, getTableMinWidth } from "./table-fit";

export const maxAttachmentsPerMemo = 4;

export type DraftAddedTable = {
    memoId: number;
    card: BoardTable;
};

export type DraftAddedMermaid = {
    memoId: number;
    card: BoardMermaid;
};

export type DraftAddedImage = {
    memoId: number;
    card: BoardImage;
};

export type DraftAttachmentKind = "table" | "mermaid" | "image";

export type DraftAttachmentRef = {
    kind: DraftAttachmentKind;
    id: number;
};

export type LinearMarkdownDraft = {
    memoHtmlById: Record<number, string>;
    tableSourceById: Record<number, TableSource>;
    mermaidSourceById: Record<number, string>;
    imageLabelById: Record<number, string | null>;
    addedMemos: BoardMemo[];
    addedTables: DraftAddedTable[];
    addedMermaids: DraftAddedMermaid[];
    addedImages: DraftAddedImage[];
    deletedTableIds: number[];
    deletedMermaidIds: number[];
    deletedImageIds: number[];
    orderedMemoIds: number[] | null;
    orderedAttachmentsByMemo: Record<number, DraftAttachmentRef[]>;
    autoLayout: boolean;
};

const defaultMemoColor = "#fffadc";
const defaultMermaidSource = `flowchart LR\n    A["Start"] --> B["Mermaid Card"]`;
const linkGap = 24;
// 위쪽 첨부(TL/TR) 카드 아래 끝과 아래쪽 꼭짓점(BL/BR) 사이의 최소 세로 간격.
// cornerLinkRadius보다 넓어야 위쪽 카드가 아래쪽 꼭짓점 반경에 잡혀 아래쪽 카드의 연결을 가로채지 않는다.
const stackedAttachmentGap = cornerLinkRadius + linkGap;

type CornerSlot = "TL" | "TR" | "BL" | "BR";

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function cornerSlotsForCount(count: number): CornerSlot[] {
    if (count === 1) {
        return ["TR"];
    }
    if (count === 2) {
        return ["TR", "BR"];
    }
    if (count === 3) {
        return ["TR", "BL", "BR"];
    }
    if (count >= 4) {
        return ["TL", "TR", "BL", "BR"];
    }
    return [];
}

export function createEmptyLinearDraft(): LinearMarkdownDraft {
    return {
        memoHtmlById: {},
        tableSourceById: {},
        mermaidSourceById: {},
        imageLabelById: {},
        addedMemos: [],
        addedTables: [],
        addedMermaids: [],
        addedImages: [],
        deletedTableIds: [],
        deletedMermaidIds: [],
        deletedImageIds: [],
        orderedMemoIds: null,
        orderedAttachmentsByMemo: {},
        autoLayout: false,
    };
}

function getPendingAddedMemos(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): BoardMemo[] {
    if (draft.addedMemos.length === 0) {
        return [];
    }
    const existingSyncIds = new Set(snapshot.memos.map((memo) => memo.syncId));
    return draft.addedMemos.filter((memo) => !existingSyncIds.has(memo.syncId));
}

function getPendingAddedTables(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): DraftAddedTable[] {
    if (draft.addedTables.length === 0) {
        return [];
    }
    const existingSyncIds = new Set(snapshot.tables.map((table) => table.syncId));
    return draft.addedTables.filter((item) => !existingSyncIds.has(item.card.syncId));
}

function getPendingAddedMermaids(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): DraftAddedMermaid[] {
    if (draft.addedMermaids.length === 0) {
        return [];
    }
    const existingSyncIds = new Set(snapshot.mermaids.map((mermaid) => mermaid.syncId));
    return draft.addedMermaids.filter((item) => !existingSyncIds.has(item.card.syncId));
}

function getPendingAddedImages(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): DraftAddedImage[] {
    if (draft.addedImages.length === 0) {
        return [];
    }
    const existingSyncIds = new Set(snapshot.images.map((image) => image.syncId));
    return draft.addedImages.filter((item) => !existingSyncIds.has(item.card.syncId));
}

function getEffectiveMemoOrder(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): number[] {
    const existingIds = sortMemosByOrder(snapshot.memos).map((memo) => memo.id);
    const addedIds = getPendingAddedMemos(snapshot, draft).map((memo) => memo.id);
    const validIds = new Set([...existingIds, ...addedIds]);

    if (!draft.orderedMemoIds) {
        return [...existingIds, ...addedIds];
    }

    const result: number[] = [];
    const seen = new Set<number>();
    for (const id of draft.orderedMemoIds) {
        if (validIds.has(id) && !seen.has(id)) {
            result.push(id);
            seen.add(id);
        }
    }
    for (const id of existingIds) {
        if (!seen.has(id)) {
            result.push(id);
            seen.add(id);
        }
    }
    for (const id of addedIds) {
        if (!seen.has(id)) {
            result.push(id);
            seen.add(id);
        }
    }
    return result;
}

function areArraysEqual(left: number[], right: number[]): boolean {
    if (left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index += 1) {
        if (left[index] !== right[index]) {
            return false;
        }
    }
    return true;
}

function maxZOf(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): number {
    return Math.max(
        0,
        ...snapshot.memos.map((c) => c.z),
        ...snapshot.tables.map((c) => c.z),
        ...snapshot.mermaids.map((c) => c.z),
        ...snapshot.images.map((c) => c.z),
        ...getPendingAddedMemos(snapshot, draft).map((c) => c.z),
        ...getPendingAddedTables(snapshot, draft).map((c) => c.card.z),
        ...getPendingAddedMermaids(snapshot, draft).map((c) => c.card.z),
        ...getPendingAddedImages(snapshot, draft).map((c) => c.card.z),
    );
}

const attachmentRefKey = (ref: DraftAttachmentRef) => `${ref.kind}:${ref.id}`;

function areAttachmentRefsEqual(left: DraftAttachmentRef[], right: DraftAttachmentRef[]): boolean {
    if (left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index += 1) {
        if (left[index].kind !== right[index].kind || left[index].id !== right[index].id) {
            return false;
        }
    }
    return true;
}

function isAttachmentDeleted(draft: LinearMarkdownDraft, kind: DraftAttachmentKind, id: number): boolean {
    if (kind === "table") {
        return draft.deletedTableIds.includes(id);
    }
    if (kind === "mermaid") {
        return draft.deletedMermaidIds.includes(id);
    }
    return draft.deletedImageIds.includes(id);
}

function getDefaultSectionAttachments(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
): DraftAttachmentRef[] {
    const baseSections = buildBoardDocumentSections(snapshot).sections;
    const existingRefs: DraftAttachmentRef[] = (baseSections.find((section) => section.memoId === memoId)?.attachments ?? [])
        .filter((att) => !isAttachmentDeleted(draft, att.kind, att.id))
        .map((att) => ({ kind: att.kind, id: att.id }));

    const addedWithZ: Array<DraftAttachmentRef & { z: number }> = [
        ...getPendingAddedTables(snapshot, draft)
            .filter((item) => item.memoId === memoId)
            .map((item) => ({ kind: "table" as const, id: item.card.id, z: item.card.z })),
        ...getPendingAddedMermaids(snapshot, draft)
            .filter((item) => item.memoId === memoId)
            .map((item) => ({ kind: "mermaid" as const, id: item.card.id, z: item.card.z })),
        ...getPendingAddedImages(snapshot, draft)
            .filter((item) => item.memoId === memoId)
            .map((item) => ({ kind: "image" as const, id: item.card.imageId, z: item.card.z })),
    ].sort((a, b) => a.z - b.z);

    return [
        ...existingRefs,
        ...addedWithZ.map(({ kind, id }) => ({ kind, id })),
    ];
}

function getEffectiveSectionAttachments(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
): DraftAttachmentRef[] {
    const defaultRefs = getDefaultSectionAttachments(snapshot, draft, memoId);
    const customOrder = draft.orderedAttachmentsByMemo[memoId];
    if (!customOrder || customOrder.length === 0) {
        return defaultRefs;
    }

    const validByKey = new Map(defaultRefs.map((ref) => [attachmentRefKey(ref), ref]));
    const result: DraftAttachmentRef[] = [];
    const seen = new Set<string>();
    for (const ref of customOrder) {
        const key = attachmentRefKey(ref);
        const valid = validByKey.get(key);
        if (valid && !seen.has(key)) {
            result.push(valid);
            seen.add(key);
        }
    }
    for (const ref of defaultRefs) {
        const key = attachmentRefKey(ref);
        if (!seen.has(key)) {
            result.push(ref);
            seen.add(key);
        }
    }
    return result;
}

function hasReorderedSectionAttachments(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): boolean {
    for (const memoIdText of Object.keys(draft.orderedAttachmentsByMemo)) {
        const memoId = Number(memoIdText);
        const defaultRefs = getDefaultSectionAttachments(snapshot, draft, memoId);
        const effectiveRefs = getEffectiveSectionAttachments(snapshot, draft, memoId);
        if (!areAttachmentRefsEqual(defaultRefs, effectiveRefs)) {
            return true;
        }
    }
    return false;
}

function countSectionAttachments(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
): number {
    return getEffectiveSectionAttachments(snapshot, draft, memoId).length;
}

function hasMemoInDraft(snapshot: BoardSnapshot, draft: LinearMarkdownDraft, memoId: number): boolean {
    return snapshot.memos.some((memo) => memo.id === memoId)
        || getPendingAddedMemos(snapshot, draft).some((memo) => memo.id === memoId);
}

type ReflowAttachmentRef =
    | { kind: "table"; id: number; width: number; height: number }
    | { kind: "mermaid"; id: number; width: number; height: number }
    | { kind: "image"; id: number; width: number; height: number };

type SectionGroup = {
    memo: BoardMemo;
    memoOffsetX: number;
    memoHeight: number;
    width: number;
    height: number;
    attachments: Array<{ item: ReflowAttachmentRef; offsetX: number; offsetY: number }>;
};

/**
 * 메모와 첨부 카드(최대 4개)를 한 묶음으로 배치한 상대 좌표.
 * 첨부 카드는 메모 꼭짓점에서 linkGap(<= cornerLinkRadius)만큼 떨어져 연결되고 서로 겹치지 않는다.
 */
function buildSectionGroup(memo: BoardMemo, refs: ReflowAttachmentRef[]): SectionGroup {
    const slots = cornerSlotsForCount(refs.length);
    const slotted = refs.map((ref, index) => ({ ...ref, slot: slots[index] }));
    const tl = slotted.find((item) => item.slot === "TL");
    const tr = slotted.find((item) => item.slot === "TR");
    const bl = slotted.find((item) => item.slot === "BL");
    const br = slotted.find((item) => item.slot === "BR");

    // 상단 첨부(TL/TR)가 하단 첨부(BL/BR)와 겹치거나 하단 꼭짓점 반경에 들어가지 않도록 메모 높이를 확보한다.
    let memoHeight = memo.height;
    if (tr && br) {
        memoHeight = Math.max(memoHeight, tr.height + stackedAttachmentGap);
    }
    if (tl && bl) {
        memoHeight = Math.max(memoHeight, tl.height + stackedAttachmentGap);
    }

    const leftWidth = Math.max(tl?.width ?? 0, bl?.width ?? 0);
    const leftWing = leftWidth > 0 ? leftWidth + linkGap : 0;
    const rightWidth = Math.max(tr?.width ?? 0, br?.width ?? 0);
    const rightWing = rightWidth > 0 ? rightWidth + linkGap : 0;

    const attachments = slotted.map((item) => {
        if (item.slot === "TL") {
            return { item, offsetX: leftWing - linkGap - item.width, offsetY: 0 };
        }
        if (item.slot === "TR") {
            return { item, offsetX: leftWing + memo.width + linkGap, offsetY: 0 };
        }
        if (item.slot === "BL") {
            return { item, offsetX: leftWing - linkGap - item.width, offsetY: memoHeight };
        }
        return { item, offsetX: leftWing + memo.width + linkGap, offsetY: memoHeight };
    });

    return {
        memo,
        memoOffsetX: leftWing,
        memoHeight,
        width: leftWing + memo.width + rightWing,
        height: attachments.reduce(
            (bottom, entry) => Math.max(bottom, entry.offsetY + entry.item.height),
            memoHeight,
        ),
        attachments,
    };
}

/** 새로 만든 메모이거나, 첨부를 추가했거나, 첨부 순서를 바꾼 섹션이면 다시 배치한다. */
function isSectionChanged(snapshot: BoardSnapshot, draft: LinearMarkdownDraft, memoId: number): boolean {
    if (!snapshot.memos.some((memo) => memo.id === memoId)) {
        return true;
    }
    const hasAddedAttachment = getPendingAddedTables(snapshot, draft).some((item) => item.memoId === memoId)
        || getPendingAddedMermaids(snapshot, draft).some((item) => item.memoId === memoId)
        || getPendingAddedImages(snapshot, draft).some((item) => item.memoId === memoId);
    if (hasAddedAttachment) {
        return true;
    }
    return !areAttachmentRefsEqual(
        getDefaultSectionAttachments(snapshot, draft, memoId),
        getEffectiveSectionAttachments(snapshot, draft, memoId),
    );
}

/**
 * 이미 있던 메모는 제자리에 다시 놓아 보고, 자리가 맞지 않거나 새 메모이면 빈자리를 찾는다.
 * 빈자리는 Markdown 임포트와 같은 규칙(findSectionPosition)으로 찾는다. 문서에서 바로 앞 섹션이 없으면
 * 첫 섹션 자리를 먼저 시도하고, 있으면 앞 섹션에서 정해진 간격 안에서 앞 메모의 왼쪽 위로 가지 않는다.
 */
function placeSectionGroup(
    group: SectionGroup,
    baseSnapshot: BoardSnapshot,
    board: BoardSnapshot["board"],
    occupied: Rect[],
    random: () => number,
    previous: PreviousSection | null,
): { x: number; y: number } {
    const size = { width: group.width, height: group.height };
    const anchor = { x: group.memo.x - group.memoOffsetX, y: group.memo.y };
    if (baseSnapshot.memos.some((memo) => memo.id === group.memo.id) && isFreeSpot({ ...anchor, ...size }, board, occupied)) {
        return anchor;
    }

    const memoCenter = { x: group.memoOffsetX + group.memo.width / 2, y: group.memoHeight / 2 };
    const found = findSectionPosition({ ...size, memoCenter }, board, occupied, random, previous);
    if (found) {
        return found;
    }
    // 보드에 빈자리가 없으면 겹치더라도 보드 안쪽에 둔다.
    return {
        x: clamp(anchor.x, boardMargin, Math.max(boardMargin, board.width - boardMargin - group.width)),
        y: clamp(anchor.y, boardMargin, Math.max(boardMargin, board.height - boardMargin - group.height)),
    };
}

/**
 * 바뀐 섹션(isSectionChanged)만 메모와 첨부 카드를 묶어 다시 놓는다. 나머지 카드는 자리를 그대로 둔다.
 * 바뀐 섹션은 다른 카드와 scatterMinGap 이상 떨어진 자리에 놓이므로 꼭짓점 연결이 남의 메모에 걸리지 않는다.
 * 같은 초안은 몇 번을 미리 봐도 같은 자리에 놓이도록 메모 syncId로 난수 시드를 정한다.
 */
function placeChangedSections(
    snapshot: BoardSnapshot,
    baseSnapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    effectiveOrder: number[],
): BoardSnapshot {
    const memoById = new Map(snapshot.memos.map((m) => [m.id, m]));
    const tableById = new Map(snapshot.tables.map((t) => [t.id, t]));
    const mermaidById = new Map(snapshot.mermaids.map((d) => [d.id, d]));
    const imageById = new Map(snapshot.images.map((i) => [i.imageId, i]));

    const groups: SectionGroup[] = [];
    for (const memoId of effectiveOrder) {
        const memo = memoById.get(memoId);
        if (!memo || !isSectionChanged(baseSnapshot, draft, memoId)) {
            continue;
        }

        const effectiveRefs = getEffectiveSectionAttachments(baseSnapshot, draft, memoId);
        const combinedRefs: ReflowAttachmentRef[] = [];

        for (const ref of effectiveRefs) {
            if (combinedRefs.length >= maxAttachmentsPerMemo) {
                break;
            }
            if (ref.kind === "table") {
                const card = tableById.get(ref.id);
                if (card) {
                    combinedRefs.push({ kind: "table", id: card.id, width: card.width, height: card.height });
                }
            } else if (ref.kind === "mermaid") {
                const card = mermaidById.get(ref.id);
                if (card) {
                    combinedRefs.push({ kind: "mermaid", id: card.id, width: card.width, height: card.height });
                }
            } else {
                const card = imageById.get(ref.id);
                if (card) {
                    combinedRefs.push({ kind: "image", id: card.imageId, width: card.width, height: card.height });
                }
            }
        }

        groups.push(buildSectionGroup(memo, combinedRefs));
    }

    const movingKeys = new Set(groups.flatMap((group) => [
        `memo:${group.memo.id}`,
        ...group.attachments.map(({ item }) => `${item.kind}:${item.id}`),
    ]));
    const occupied: Rect[] = [
        ...snapshot.memos.filter((memo) => !movingKeys.has(`memo:${memo.id}`)),
        ...snapshot.tables.filter((table) => !movingKeys.has(`table:${table.id}`)),
        ...snapshot.mermaids.filter((mermaid) => !movingKeys.has(`mermaid:${mermaid.id}`)),
        ...snapshot.images.filter((image) => !movingKeys.has(`image:${image.imageId}`)),
    ];
    const random = createSeededRandom(groups.map((group) => group.memo.syncId).join("|"));

    const nextMemoGeometry = new Map<number, { x: number; y: number; height: number }>();
    const nextTablePosition = new Map<number, { x: number; y: number }>();
    const nextMermaidPosition = new Map<number, { x: number; y: number }>();
    const nextImagePosition = new Map<number, { x: number; y: number }>();

    const getCardRect = (kind: DraftAttachmentKind, id: number): Rect | null => {
        if (kind === "table") {
            const card = tableById.get(id);
            return card ? { ...card, ...nextTablePosition.get(id) } : null;
        }
        if (kind === "mermaid") {
            const card = mermaidById.get(id);
            return card ? { ...card, ...nextMermaidPosition.get(id) } : null;
        }
        const card = imageById.get(id);
        return card ? { ...card, ...nextImagePosition.get(id) } : null;
    };

    // 문서에서 바로 앞 섹션의 묶음 사각형과 메모 중심. 앞 섹션도 이번에 옮겼으면 옮긴 자리를 쓴다.
    const getPreviousSection = (memoId: number): PreviousSection | null => {
        const previousId = effectiveOrder[effectiveOrder.indexOf(memoId) - 1];
        const memo = previousId === undefined ? undefined : memoById.get(previousId);
        if (!memo) {
            return null;
        }
        const geometry = nextMemoGeometry.get(memo.id) ?? memo;
        const memoRect = { x: geometry.x, y: geometry.y, width: memo.width, height: geometry.height };
        const rects = [memoRect];
        for (const ref of getEffectiveSectionAttachments(baseSnapshot, draft, memo.id)) {
            const rect = getCardRect(ref.kind, ref.id);
            if (rect) {
                rects.push(rect);
            }
        }
        const left = Math.min(...rects.map((rect) => rect.x));
        const top = Math.min(...rects.map((rect) => rect.y));
        return {
            box: {
                x: left,
                y: top,
                width: Math.max(...rects.map((rect) => rect.x + rect.width)) - left,
                height: Math.max(...rects.map((rect) => rect.y + rect.height)) - top,
            },
            memoCenter: { x: memoRect.x + memoRect.width / 2, y: memoRect.y + memoRect.height / 2 },
        };
    };

    for (const group of groups) {
        const { x: baseX, y: baseY } = placeSectionGroup(
            group,
            baseSnapshot,
            snapshot.board,
            occupied,
            random,
            getPreviousSection(group.memo.id),
        );
        occupied.push({ x: baseX, y: baseY, width: group.width, height: group.height });

        nextMemoGeometry.set(group.memo.id, {
            x: Math.round(clamp(baseX + group.memoOffsetX, 0, Math.max(0, snapshot.board.width - group.memo.width))),
            y: Math.round(clamp(baseY, 0, Math.max(0, snapshot.board.height - group.memoHeight))),
            height: Math.round(group.memoHeight),
        });

        for (const { item, offsetX, offsetY } of group.attachments) {
            const x = Math.round(clamp(baseX + offsetX, 0, Math.max(0, snapshot.board.width - item.width)));
            const y = Math.round(clamp(baseY + offsetY, 0, Math.max(0, snapshot.board.height - item.height)));
            if (item.kind === "table") {
                nextTablePosition.set(item.id, { x, y });
            } else if (item.kind === "mermaid") {
                nextMermaidPosition.set(item.id, { x, y });
            } else {
                nextImagePosition.set(item.id, { x, y });
            }
        }
    }

    return {
        ...snapshot,
        memos: snapshot.memos.map((memo) => {
            const geom = nextMemoGeometry.get(memo.id);
            return geom ? { ...memo, x: geom.x, y: geom.y, height: geom.height } : memo;
        }),
        tables: snapshot.tables.map((table) => {
            const pos = nextTablePosition.get(table.id);
            return pos ? { ...table, x: pos.x, y: pos.y } : table;
        }),
        mermaids: snapshot.mermaids.map((mermaid) => {
            const pos = nextMermaidPosition.get(mermaid.id);
            return pos ? { ...mermaid, x: pos.x, y: pos.y } : mermaid;
        }),
        images: snapshot.images.map((image) => {
            const pos = nextImagePosition.get(image.imageId);
            return pos ? { ...image, x: pos.x, y: pos.y } : image;
        }),
    };
}

export function isLinearDraftDirty(snapshot: BoardSnapshot, draft: LinearMarkdownDraft): boolean {
    if (
        getPendingAddedMemos(snapshot, draft).length > 0
        || getPendingAddedTables(snapshot, draft).length > 0
        || getPendingAddedMermaids(snapshot, draft).length > 0
        || getPendingAddedImages(snapshot, draft).length > 0
    ) {
        return true;
    }

    if (
        draft.deletedTableIds.some((id) => snapshot.tables.some((table) => table.id === id))
        || draft.deletedMermaidIds.some((id) => snapshot.mermaids.some((mermaid) => mermaid.id === id))
        || draft.deletedImageIds.some((id) => snapshot.images.some((image) => image.imageId === id))
    ) {
        return true;
    }

    if (hasReorderedSectionAttachments(snapshot, draft)) {
        return true;
    }

    const baseMemoOrder = sortMemosByOrder(snapshot.memos).map((memo) => memo.id);
    if (draft.orderedMemoIds) {
        const effectiveOrder = getEffectiveMemoOrder(snapshot, draft);
        if (!areArraysEqual(baseMemoOrder, effectiveOrder)) {
            return true;
        }
    }

    for (const [idText, html] of Object.entries(draft.memoHtmlById)) {
        const id = Number(idText);
        const existing = snapshot.memos.find((memo) => memo.id === id);
        if (existing && existing.content !== html) {
            return true;
        }
    }

    for (const [idText, source] of Object.entries(draft.tableSourceById)) {
        const id = Number(idText);
        if (draft.deletedTableIds.includes(id)) {
            continue;
        }
        const existing = snapshot.tables.find((table) => table.id === id);
        if (existing && JSON.stringify(existing.source) !== JSON.stringify(source)) {
            return true;
        }
    }

    for (const [idText, source] of Object.entries(draft.mermaidSourceById)) {
        const id = Number(idText);
        if (draft.deletedMermaidIds.includes(id)) {
            continue;
        }
        const existing = snapshot.mermaids.find((mermaid) => mermaid.id === id);
        if (existing && existing.source !== source) {
            return true;
        }
    }

    for (const [idText, label] of Object.entries(draft.imageLabelById)) {
        const id = Number(idText);
        if (draft.deletedImageIds.includes(id)) {
            continue;
        }
        const existing = snapshot.images.find((image) => image.imageId === id);
        if (existing && (existing.label ?? null) !== (label ?? null)) {
            return true;
        }
    }

    return false;
}

export function updateDraftMemoHtml(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
    html: string,
): LinearMarkdownDraft {
    const addedIndex = draft.addedMemos.findIndex((memo) => memo.id === memoId);
    if (addedIndex >= 0) {
        const nextAdded = draft.addedMemos.map((memo) =>
            memo.id === memoId ? { ...memo, content: html } : memo,
        );
        return { ...draft, addedMemos: nextAdded };
    }

    const existing = snapshot.memos.find((memo) => memo.id === memoId);
    const nextMemoHtmlById = { ...draft.memoHtmlById };
    if (existing && existing.content === html) {
        delete nextMemoHtmlById[memoId];
    } else {
        nextMemoHtmlById[memoId] = html;
    }
    return { ...draft, memoHtmlById: nextMemoHtmlById };
}

export function updateDraftTableSource(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    tableId: number,
    source: TableSource,
): LinearMarkdownDraft {
    const addedIndex = draft.addedTables.findIndex((item) => item.card.id === tableId);
    if (addedIndex >= 0) {
        const nextAdded = draft.addedTables.map((item) =>
            item.card.id === tableId
                ? {
                    ...item,
                    card: {
                        ...item.card,
                        source,
                        width: Math.max(item.card.width, getTableMinWidth(source)),
                        height: Math.max(item.card.height, getTableMinHeight(source)),
                    },
                }
                : item,
        );
        return { ...draft, addedTables: nextAdded };
    }

    const existing = snapshot.tables.find((table) => table.id === tableId);
    const nextTableSourceById = { ...draft.tableSourceById };
    if (existing && JSON.stringify(existing.source) === JSON.stringify(source)) {
        delete nextTableSourceById[tableId];
    } else {
        nextTableSourceById[tableId] = source;
    }
    return { ...draft, tableSourceById: nextTableSourceById };
}

export function updateDraftMermaidSource(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    mermaidId: number,
    source: string,
): LinearMarkdownDraft {
    const addedIndex = draft.addedMermaids.findIndex((item) => item.card.id === mermaidId);
    if (addedIndex >= 0) {
        const nextAdded = draft.addedMermaids.map((item) =>
            item.card.id === mermaidId
                ? { ...item, card: { ...item.card, source } }
                : item,
        );
        return { ...draft, addedMermaids: nextAdded };
    }

    const existing = snapshot.mermaids.find((mermaid) => mermaid.id === mermaidId);
    const nextMermaidSourceById = { ...draft.mermaidSourceById };
    if (existing && existing.source === source) {
        delete nextMermaidSourceById[mermaidId];
    } else {
        nextMermaidSourceById[mermaidId] = source;
    }
    return { ...draft, mermaidSourceById: nextMermaidSourceById };
}

export function updateDraftImageLabel(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    imageId: number,
    label: string | null,
): LinearMarkdownDraft {
    const addedIndex = draft.addedImages.findIndex((item) => item.card.imageId === imageId);
    if (addedIndex >= 0) {
        const nextAdded = draft.addedImages.map((item) =>
            item.card.imageId === imageId
                ? { ...item, card: { ...item.card, label } }
                : item,
        );
        return { ...draft, addedImages: nextAdded };
    }

    const existing = snapshot.images.find((image) => image.imageId === imageId);
    const nextImageLabelById = { ...draft.imageLabelById };
    if (existing && (existing.label ?? null) === label) {
        delete nextImageLabelById[imageId];
    } else {
        nextImageLabelById[imageId] = label;
    }
    return { ...draft, imageLabelById: nextImageLabelById };
}

export function createDraftMemoSection(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    insertIndex: number,
): { draft: LinearMarkdownDraft; memo: BoardMemo } {
    const currentOrder = getEffectiveMemoOrder(snapshot, draft);
    const clampedIndex = clamp(insertIndex, 0, currentOrder.length);
    const pendingAddedMemos = getPendingAddedMemos(snapshot, draft);

    const minId = Math.min(
        0,
        ...snapshot.memos.map((memo) => memo.id),
        ...pendingAddedMemos.map((memo) => memo.id),
    );
    const tempId = minId - 1;

    const memo: BoardMemo = {
        id: tempId,
        syncId: createSyncId(),
        boardId: snapshot.board.boardId,
        content: "",
        color: defaultMemoColor,
        sortOrder: clampedIndex + 1,
        x: boardMargin,
        y: boardMargin,
        z: maxZOf(snapshot, draft) + 1,
        width: memoWidth,
        height: minMemoHeight,
    };

    const nextOrder = [
        ...currentOrder.slice(0, clampedIndex),
        tempId,
        ...currentOrder.slice(clampedIndex),
    ];

    return {
        memo,
        draft: {
            ...draft,
            addedMemos: [...pendingAddedMemos, memo],
            orderedMemoIds: nextOrder,
            autoLayout: true,
        },
    };
}

export function createDraftTableAttachment(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
): { draft: LinearMarkdownDraft; table: BoardTable; key: string } | null {
    if (!hasMemoInDraft(snapshot, draft, memoId)) {
        return null;
    }
    if (countSectionAttachments(snapshot, draft, memoId) >= maxAttachmentsPerMemo) {
        return null;
    }

    const source = structuredClone(defaultTableSource);
    const width = getTableMinWidth(source);
    const height = getTableMinHeight(source);
    const pendingAddedTables = getPendingAddedTables(snapshot, draft);
    const tempId = Math.min(
        0,
        ...snapshot.tables.map((table) => table.id),
        ...pendingAddedTables.map((item) => item.card.id),
    ) - 1;

    const syncId = createSyncId();
    const table: BoardTable = {
        id: tempId,
        syncId,
        boardId: snapshot.board.boardId,
        source,
        x: boardMargin,
        y: boardMargin,
        z: maxZOf(snapshot, draft) + 1,
        width,
        height,
    };

    return {
        table,
        key: `table:${syncId}`,
        draft: {
            ...draft,
            addedTables: [...pendingAddedTables, { memoId, card: table }],
            autoLayout: true,
        },
    };
}

export function createDraftMermaidAttachment(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
): { draft: LinearMarkdownDraft; mermaid: BoardMermaid; key: string } | null {
    if (!hasMemoInDraft(snapshot, draft, memoId)) {
        return null;
    }
    if (countSectionAttachments(snapshot, draft, memoId) >= maxAttachmentsPerMemo) {
        return null;
    }

    const pendingAddedMermaids = getPendingAddedMermaids(snapshot, draft);
    const tempId = Math.min(
        0,
        ...snapshot.mermaids.map((mermaid) => mermaid.id),
        ...pendingAddedMermaids.map((item) => item.card.id),
    ) - 1;

    const syncId = createSyncId();
    const mermaid: BoardMermaid = {
        id: tempId,
        syncId,
        boardId: snapshot.board.boardId,
        source: defaultMermaidSource,
        x: boardMargin,
        y: boardMargin,
        z: maxZOf(snapshot, draft) + 1,
        width: mermaidSize.width,
        height: mermaidSize.height,
    };

    return {
        mermaid,
        key: `mermaid:${syncId}`,
        draft: {
            ...draft,
            addedMermaids: [...pendingAddedMermaids, { memoId, card: mermaid }],
            autoLayout: true,
        },
    };
}

export function createDraftImageAttachment(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
    prepared: PreparedImage,
): { draft: LinearMarkdownDraft; image: BoardImage; key: string } | null {
    if (!hasMemoInDraft(snapshot, draft, memoId)) {
        return null;
    }
    if (countSectionAttachments(snapshot, draft, memoId) >= maxAttachmentsPerMemo) {
        return null;
    }

    const pendingAddedImages = getPendingAddedImages(snapshot, draft);
    const tempId = Math.min(
        0,
        ...snapshot.images.map((image) => image.imageId),
        ...pendingAddedImages.map((item) => item.card.imageId),
    ) - 1;

    const syncId = createSyncId();
    const image: BoardImage = {
        imageId: tempId,
        syncId,
        assetId: createAssetId(),
        boardId: snapshot.board.boardId,
        url: "",
        data: prepared.data,
        mimeType: prepared.mimeType,
        label: prepared.label,
        x: boardMargin,
        y: boardMargin,
        z: maxZOf(snapshot, draft) + 1,
        width: Math.max(1, Math.round(prepared.width)),
        height: Math.max(1, Math.round(prepared.height)),
    };

    return {
        image,
        key: `image:${syncId}`,
        draft: {
            ...draft,
            addedImages: [...pendingAddedImages, { memoId, card: image }],
            autoLayout: true,
        },
    };
}

export function reorderDraftMemoSections(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    fromIndex: number,
    toIndex: number,
): LinearMarkdownDraft {
    const currentOrder = getEffectiveMemoOrder(snapshot, draft);
    if (
        fromIndex < 0
        || toIndex < 0
        || fromIndex >= currentOrder.length
        || toIndex >= currentOrder.length
        || fromIndex === toIndex
    ) {
        return draft;
    }

    const nextOrder = [...currentOrder];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);

    const pendingAddedMemos = getPendingAddedMemos(snapshot, draft);
    const hasAddedCards =
        pendingAddedMemos.length > 0
        || getPendingAddedTables(snapshot, draft).length > 0
        || getPendingAddedMermaids(snapshot, draft).length > 0
        || getPendingAddedImages(snapshot, draft).length > 0;
    const baseOrder = sortMemosByOrder(snapshot.memos).map((memo) => memo.id);
    const matchesBase = !hasAddedCards && areArraysEqual(baseOrder, nextOrder);

    return {
        ...draft,
        addedMemos: pendingAddedMemos,
        orderedMemoIds: matchesBase ? null : nextOrder,
    };
}

function omitDraftEntry<T>(record: Record<number, T>, id: number): Record<number, T> {
    const next = { ...record };
    delete next[id];
    return next;
}

function removeDraftAttachment(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    kind: DraftAttachmentKind,
    id: number,
): LinearMarkdownDraft {
    if (kind === "table") {
        if (draft.addedTables.some((item) => item.card.id === id)) {
            return { ...draft, addedTables: draft.addedTables.filter((item) => item.card.id !== id) };
        }
        if (!snapshot.tables.some((table) => table.id === id) || draft.deletedTableIds.includes(id)) {
            return draft;
        }
        return {
            ...draft,
            tableSourceById: omitDraftEntry(draft.tableSourceById, id),
            deletedTableIds: [...draft.deletedTableIds, id],
        };
    }

    if (kind === "mermaid") {
        if (draft.addedMermaids.some((item) => item.card.id === id)) {
            return { ...draft, addedMermaids: draft.addedMermaids.filter((item) => item.card.id !== id) };
        }
        if (!snapshot.mermaids.some((mermaid) => mermaid.id === id) || draft.deletedMermaidIds.includes(id)) {
            return draft;
        }
        return {
            ...draft,
            mermaidSourceById: omitDraftEntry(draft.mermaidSourceById, id),
            deletedMermaidIds: [...draft.deletedMermaidIds, id],
        };
    }

    if (draft.addedImages.some((item) => item.card.imageId === id)) {
        return { ...draft, addedImages: draft.addedImages.filter((item) => item.card.imageId !== id) };
    }
    if (!snapshot.images.some((image) => image.imageId === id) || draft.deletedImageIds.includes(id)) {
        return draft;
    }
    return {
        ...draft,
        imageLabelById: omitDraftEntry(draft.imageLabelById, id),
        deletedImageIds: [...draft.deletedImageIds, id],
    };
}

export function deleteDraftAttachment(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    kind: DraftAttachmentKind,
    id: number,
): LinearMarkdownDraft {
    const nextDraft = removeDraftAttachment(snapshot, draft, kind, id);
    if (nextDraft === draft) {
        return draft;
    }

    // 삭제한 첨부를 사용자 지정 순서에서 빼고, 기본 순서와 같아진 섹션은 지정 순서를 지운다.
    const orderedAttachmentsByMemo: Record<number, DraftAttachmentRef[]> = {};
    for (const [memoIdText, refs] of Object.entries(nextDraft.orderedAttachmentsByMemo)) {
        const memoId = Number(memoIdText);
        const remaining = refs.filter((ref) => ref.kind !== kind || ref.id !== id);
        const defaultRefs = getDefaultSectionAttachments(snapshot, nextDraft, memoId);
        if (remaining.length > 0 && !areAttachmentRefsEqual(defaultRefs, remaining)) {
            orderedAttachmentsByMemo[memoId] = remaining;
        }
    }
    return { ...nextDraft, orderedAttachmentsByMemo };
}

export function reorderDraftSectionAttachments(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    memoId: number,
    fromIndex: number,
    toIndex: number,
): LinearMarkdownDraft {
    const currentOrder = getEffectiveSectionAttachments(snapshot, draft, memoId);
    if (
        fromIndex < 0
        || toIndex < 0
        || fromIndex >= currentOrder.length
        || toIndex >= currentOrder.length
        || fromIndex === toIndex
    ) {
        return draft;
    }

    const nextOrder = [...currentOrder];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);

    const defaultOrder = getDefaultSectionAttachments(snapshot, draft, memoId);
    const nextOrderedByMemo = { ...draft.orderedAttachmentsByMemo };
    if (areAttachmentRefsEqual(defaultOrder, nextOrder)) {
        delete nextOrderedByMemo[memoId];
    } else {
        nextOrderedByMemo[memoId] = nextOrder;
    }

    return {
        ...draft,
        orderedAttachmentsByMemo: nextOrderedByMemo,
    };
}

export function applyLinearDraftToSnapshot(
    snapshot: BoardSnapshot,
    draft: LinearMarkdownDraft,
    options: { finalizeIds?: boolean } = {},
): BoardSnapshot {
    if (!isLinearDraftDirty(snapshot, draft)) {
        return snapshot;
    }

    const finalizeIds = options.finalizeIds ?? false;
    const effectiveOrder = getEffectiveMemoOrder(snapshot, draft);
    const orderById = new Map(effectiveOrder.map((id, index) => [id, index + 1]));
    const deletedTableIds = new Set(draft.deletedTableIds);
    const deletedMermaidIds = new Set(draft.deletedMermaidIds);
    const deletedImageIds = new Set(draft.deletedImageIds);

    const existingMemos = snapshot.memos.map((memo) => {
        const nextContent = Object.prototype.hasOwnProperty.call(draft.memoHtmlById, memo.id)
            ? draft.memoHtmlById[memo.id]
            : memo.content;
        const nextSortOrder = orderById.get(memo.id) ?? memo.sortOrder;
        if (nextContent === memo.content && nextSortOrder === memo.sortOrder) {
            return memo;
        }
        return {
            ...memo,
            content: nextContent,
            sortOrder: nextSortOrder,
        };
    });

    const pendingMemos = getPendingAddedMemos(snapshot, draft).map((memo) => ({
        ...memo,
        sortOrder: orderById.get(memo.id) ?? memo.sortOrder,
    }));

    const existingTables = snapshot.tables
        .filter((table) => !deletedTableIds.has(table.id))
        .map((table) => {
            if (!Object.prototype.hasOwnProperty.call(draft.tableSourceById, table.id)) {
                return table;
            }
            const source = draft.tableSourceById[table.id];
            return {
                ...table,
                source,
                width: Math.max(table.width, getTableMinWidth(source)),
                height: Math.max(table.height, getTableMinHeight(source)),
            };
        });

    const pendingTables = getPendingAddedTables(snapshot, draft).map((item) => item.card);

    const existingMermaids = snapshot.mermaids
        .filter((mermaid) => !deletedMermaidIds.has(mermaid.id))
        .map((mermaid) => {
            if (!Object.prototype.hasOwnProperty.call(draft.mermaidSourceById, mermaid.id)) {
                return mermaid;
            }
            return {
                ...mermaid,
                source: draft.mermaidSourceById[mermaid.id],
            };
        });

    const pendingMermaids = getPendingAddedMermaids(snapshot, draft).map((item) => item.card);

    const existingImages = snapshot.images
        .filter((image) => !deletedImageIds.has(image.imageId))
        .map((image) => {
            if (!Object.prototype.hasOwnProperty.call(draft.imageLabelById, image.imageId)) {
                return image;
            }
            const label = draft.imageLabelById[image.imageId];
            return {
                ...image,
                label: finalizeIds ? label?.trim() || null : label,
            };
        });

    const pendingImages = getPendingAddedImages(snapshot, draft).map(({ card }) =>
        finalizeIds ? { ...card, label: card.label?.trim() || null } : card,
    );

    let merged: BoardSnapshot = {
        ...snapshot,
        memos: [...existingMemos, ...pendingMemos],
        tables: [...existingTables, ...pendingTables],
        mermaids: [...existingMermaids, ...pendingMermaids],
        images: [...existingImages, ...pendingImages],
    };

    const hasPendingAdded =
        pendingMemos.length > 0
        || pendingTables.length > 0
        || pendingMermaids.length > 0
        || pendingImages.length > 0;
    const needsRelayout = (draft.autoLayout && hasPendingAdded) || hasReorderedSectionAttachments(snapshot, draft);

    if (needsRelayout) {
        merged = placeChangedSections(merged, snapshot, draft, effectiveOrder);
    }

    if (!finalizeIds) {
        return merged;
    }

    let nextRealMemoId = Math.max(0, ...snapshot.memos.map((memo) => memo.id)) + 1;
    let nextRealTableId = Math.max(0, ...snapshot.tables.map((table) => table.id)) + 1;
    let nextRealMermaidId = Math.max(0, ...snapshot.mermaids.map((mermaid) => mermaid.id)) + 1;
    let nextRealImageId = Math.max(0, ...snapshot.images.map((image) => image.imageId)) + 1;

    return {
        ...merged,
        memos: merged.memos.map((memo) => (memo.id < 0 ? { ...memo, id: nextRealMemoId++ } : memo)),
        tables: merged.tables.map((table) => (table.id < 0 ? { ...table, id: nextRealTableId++ } : table)),
        mermaids: merged.mermaids.map((mermaid) => (mermaid.id < 0 ? { ...mermaid, id: nextRealMermaidId++ } : mermaid)),
        images: merged.images.map((image) => (image.imageId < 0 ? { ...image, imageId: nextRealImageId++ } : image)),
    };
}
