import { sortMemosByOrder } from "./memo-order";
import type { TableSource } from "./table-card";

export const cardTypes = ["memo", "image", "mermaid", "table"] as const;
export type CardType = (typeof cardTypes)[number];
export type CardLayerAction = "front" | "back";

export type CardLayer = {
    type: CardType;
    id: number;
    z: number;
};

export type SelectedCard = {
    type: CardType;
    id: number;
};

export type SelectionRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type SelectionOffset = {
    x: number;
    y: number;
};

export const cardTypeOrder: Record<CardType, number> = {
    memo: 0,
    image: 1,
    mermaid: 2,
    table: 3,
};

/** 편집 중인 카드는 z 값과 무관하게 다른 카드 위로 올라와야 한다. */
export const ACTIVE_CARD_Z = 49999;

/** 메모 각 꼭짓점을 중심으로 첨부 카드를 연결하는 반경(px). */
export const cornerLinkRadius = 75;

/**
 * 메모 꼭짓점(cornerX, cornerY)을 중심으로 반경 radius 원형 영역과
 * 카드 사각형이 겹치는지(점과 사각형 사이의 최단 거리가 radius 이하인지) 판정한다.
 * 카드가 메모 안쪽(겹침)에 있든 바깥쪽에 떨어져 있든 반경 안이면 연결된다.
 */
export const isCardWithinCornerRadius = (
    card: SelectionRect,
    cornerX: number,
    cornerY: number,
    radius = cornerLinkRadius,
): boolean => {
    const dx = Math.max(0, card.x - cornerX, cornerX - (card.x + card.width));
    const dy = Math.max(0, card.y - cornerY, cornerY - (card.y + card.height));
    return dx * dx + dy * dy <= radius * radius;
};

/** 두 카드 영역이 겹치거나 맞닿아 있는지 판정한다. */
export const doCardRectsOverlap = (left: SelectionRect, right: SelectionRect): boolean =>
    left.x <= right.x + right.width &&
    right.x <= left.x + left.width &&
    left.y <= right.y + right.height &&
    right.y <= left.y + left.height;

type Point = { x: number; y: number };

/** 연결선이 카드 변에 들어가는 방향. 상·하 변은 vertical, 좌·우 변은 horizontal이다. */
export type CardCornerAnchor = Point & {
    axis: "horizontal" | "vertical";
};

const getDistanceSquared = (point: Point, x: number, y: number): number =>
    (point.x - x) ** 2 + (point.y - y) ** 2;

/**
 * 메모 꼭짓점(cornerX, cornerY)에서 출발한 점선 연결선이 연결 카드에 닿을 점(anchor)을 계산한다.
 * 카드 정중앙을 지나는 십자선이 네 변과 만나는 점(상·우·하·좌 변의 중간점) 중 꼭짓점에 가장 가까운 점을 고른다.
 * 선이 카드를 뚫지 않도록 꼭짓점을 바라보는 변(꼭짓점이 그 변의 바깥쪽에 있는 변)의 중간점만 후보로 둔다.
 * 거리가 같으면 상 → 우 → 하 → 좌 순서로 앞선 점을 쓴다.
 */
export const getCardCornerAnchor = (
    card: SelectionRect,
    cornerX: number,
    cornerY: number,
): CardCornerAnchor => {
    const centerX = card.x + card.width / 2;
    const centerY = card.y + card.height / 2;
    const edges: { anchor: CardCornerAnchor; facesCorner: boolean }[] = [
        { anchor: { x: centerX, y: card.y, axis: "vertical" }, facesCorner: cornerY < card.y },
        { anchor: { x: card.x + card.width, y: centerY, axis: "horizontal" }, facesCorner: cornerX > card.x + card.width },
        { anchor: { x: centerX, y: card.y + card.height, axis: "vertical" }, facesCorner: cornerY > card.y + card.height },
        { anchor: { x: card.x, y: centerY, axis: "horizontal" }, facesCorner: cornerX < card.x },
    ];
    const facingEdges = edges.filter((edge) => edge.facesCorner);
    // 꼭짓점이 카드 안이나 경계 위에 있으면 바라보는 변이 없다. 이때는 네 변 모두에서 고른다.
    const candidates = (facingEdges.length > 0 ? facingEdges : edges).map((edge) => edge.anchor);

    let nearest = candidates[0];
    for (const point of candidates) {
        if (getDistanceSquared(point, cornerX, cornerY) < getDistanceSquared(nearest, cornerX, cornerY)) {
            nearest = point;
        }
    }
    return nearest;
};

/** 메모 꼭짓점(from)에서 axis 방향으로 기준점(to) 쪽을 향해 나아가면 메모 바깥으로 나가는지 확인한다. */
const leavesMemo = (memo: SelectionRect, from: Point, to: Point, axis: CardCornerAnchor["axis"]): boolean => {
    if (axis === "horizontal") {
        if (to.x > from.x) {
            return from.x >= memo.x + memo.width;
        }
        return from.x <= memo.x;
    }
    if (to.y > from.y) {
        return from.y >= memo.y + memo.height;
    }
    return from.y <= memo.y;
};

/**
 * 메모 꼭짓점(from)에서 카드 기준점(anchor)까지 직각으로 꺾이는 연결선 경로를 만든다.
 * 마지막 구간은 항상 anchor.axis 방향이라 카드 변에 수직으로 들어간다.
 * - 그 방향으로 나아가면 메모 바깥으로 나가는 경우: 같은 방향으로 출발해 그 축의 중간에서 두 번 꺾는다.
 * - 메모 테두리를 타게 되는 경우: 다른 축으로 먼저 출발해 기준점 높이(또는 너비)에서 한 번 꺾는다.
 */
export const getCornerLinkPath = (memo: SelectionRect, from: Point, anchor: CardCornerAnchor): Point[] => {
    const to = { x: anchor.x, y: anchor.y };

    if (anchor.axis === "horizontal") {
        if (!leavesMemo(memo, from, to, "horizontal")) {
            return [from, { x: from.x, y: to.y }, to];
        }
        const middleX = (from.x + to.x) / 2;
        return [from, { x: middleX, y: from.y }, { x: middleX, y: to.y }, to];
    }

    if (!leavesMemo(memo, from, to, "vertical")) {
        return [from, { x: to.x, y: from.y }, to];
    }
    const middleY = (from.y + to.y) / 2;
    return [from, { x: from.x, y: middleY }, { x: to.x, y: middleY }, to];
};

export type CornerLinkableMemo = SelectionRect & {
    id: number;
    sortOrder: number;
};

export type CornerLinkableCard = SelectionRect & {
    type: Exclude<CardType, "memo">;
    id: number;
    z: number;
};

export type MemoCornerLink = {
    memoId: number;
    cornerIndex: number;
    cardType: Exclude<CardType, "memo">;
    cardId: number;
    from: Point;
    to: Point;
    /** from에서 to까지 직각으로 꺾이는 연결선의 꼭짓점 목록. */
    path: Point[];
};

/**
 * 메모 순서(sortOrder, id)와 꼭짓점 순서(좌상·우상·좌하·우하)에 따라
 * 각 꼭짓점 반경(cornerLinkRadius) 안에서 z가 가장 높은 카드를 찾아 1회씩 연결하되,
 * 메모와 카드 영역이 겹쳐 있을 때는 점선 표시 대상에서 제외한다.
 */
export function resolveMemoCornerLinks(
    memos: CornerLinkableMemo[],
    cards: CornerLinkableCard[],
    radius = cornerLinkRadius,
): MemoCornerLink[] {
    const links: MemoCornerLink[] = [];
    const linkedCards = new Set<string>();

    sortMemosByOrder(memos).forEach((memo) => {
        const corners: [number, number][] = [
            [memo.x, memo.y],
            [memo.x + memo.width, memo.y],
            [memo.x, memo.y + memo.height],
            [memo.x + memo.width, memo.y + memo.height],
        ];

        corners.forEach(([cornerX, cornerY], cornerIndex) => {
            const card = cards
                .filter((candidate) => isCardWithinCornerRadius(candidate, cornerX, cornerY, radius))
                .sort((left, right) =>
                    right.z - left.z
                    || cardTypeOrder[left.type] - cardTypeOrder[right.type]
                    || left.id - right.id)[0];
            if (!card) {
                return;
            }

            const key = `${card.type}:${card.id}`;
            if (linkedCards.has(key)) {
                return;
            }
            linkedCards.add(key);

            if (doCardRectsOverlap(memo, card)) {
                return;
            }

            const from = { x: cornerX, y: cornerY };
            const anchor = getCardCornerAnchor(card, cornerX, cornerY);
            const path = getCornerLinkPath(memo, from, anchor);

            links.push({
                memoId: memo.id,
                cornerIndex,
                cardType: card.type,
                cardId: card.id,
                from,
                to: path[path.length - 1],
                path,
            });
        });
    });

    return links;
}

export const isCardType = (value: unknown): value is CardType =>
    typeof value === "string" && cardTypes.some((type) => type === value);

export const isCardLayerAction = (value: unknown): value is CardLayerAction =>
    value === "front" || value === "back";

/** 카드 종류와 무관하게 공통인 저장 필드. 이미지 카드는 free/plus의 보관 방식이 달라 여기서 다루지 않는다. */
export type CardFrame = {
    id: number;
    boardId: number;
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
};

export type MemoCardData = CardFrame & {
    content: string;
    color: string;
    sortOrder: number;
};

export type MermaidCardData = CardFrame & {
    source: string;
};

export type TableCardData = CardFrame & {
    source: TableSource;
};
