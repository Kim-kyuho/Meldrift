import { describe, expect, it } from "vitest";
import {
    getCardCornerAnchor,
    getCornerLinkPath,
    isCardWithinCornerRadius,
    resolveMemoCornerLinks,
} from "../src/cards";
import {
    attachmentOverlap,
    layoutModes,
    boardDeletionSchema,
    boardEditSchema,
    boardPlanSchema,
    estimateMemoHeight,
    getPlanCapacity,
    layoutArrangement,
    layoutBoardPlan,
    maxMemoHeight,
    memoBlocksToHtml,
    memoWidth,
    minMemoHeight,
    planTableToSource,
    type BoardPlan,
    type PlannedBoard,
} from "../src/board-plan";

type Rect = { x: number; y: number; width: number; height: number };

// 테스트 기본 보드. Meldrift가 제공하는 가장 큰 보드 크기다.
const largeBoard = { width: 7680, height: 4320 };

// compileBoardMarkdownDocument 및 Plus SQL의 접점 판정과 같은 조건.
// 카드가 꼭짓점 중심 반경 75px 원형 영역과 겹쳐야 한다.
const containsCorner = (card: Rect, corner: { x: number; y: number }) =>
    isCardWithinCornerRadius(card, corner.x, corner.y);

const getMemoCorners = (memo: Rect) => [
    { x: memo.x, y: memo.y },
    { x: memo.x + memo.width, y: memo.y },
    { x: memo.x, y: memo.y + memo.height },
    { x: memo.x + memo.width, y: memo.y + memo.height },
];

const getAttachmentCards = (planned: PlannedBoard): Rect[] => [
    ...planned.mermaids,
    ...planned.tables,
];

describe("memoBlocksToHtml 동작", () => {
    it("각 블록을 메모 에디터와 호환되는 마크업으로 변환한다", () => {
        const html = memoBlocksToHtml([
            { type: "heading", level: 2, text: "Overview" },
            { type: "paragraph", text: "First line" },
            { type: "bulletList", items: ["a", "b"] },
            { type: "orderedList", items: ["one"] },
            { type: "codeBlock", text: "const a = 1;" },
            { type: "blockquote", text: "quoted" },
        ]);

        expect(html).toContain("<h2>Overview</h2>");
        expect(html).toContain("<p>First line</p>");
        expect(html).toContain("<ul><li><p>a</p></li><li><p>b</p></li></ul>");
        expect(html).toContain("<ol><li><p>one</p></li></ol>");
        expect(html).toContain("<pre><code>const a = 1;</code></pre>");
        expect(html).toContain("<blockquote><p>quoted</p></blockquote>");
    });

    it("모델이 제공한 마크업을 이스케이프해 메모 렌더링 시 노드 삽입을 막는다", () => {
        const html = memoBlocksToHtml([
            { type: "paragraph", text: `<img src=x onerror="alert(1)">` },
            { type: "heading", level: 1, text: "<script>alert(1)</script>" },
            { type: "codeBlock", text: "</code></pre><script>alert(1)</script>" },
        ]);

        expect(html).not.toContain("<img");
        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
        expect(html).toContain("&lt;script&gt;");
    });

    it("문단 안의 줄바꿈을 명시적 줄바꿈으로 유지한다", () => {
        expect(memoBlocksToHtml([{ type: "paragraph", text: "a\nb" }])).toBe("<p>a<br>b</p>");
    });
});

describe("estimateMemoHeight 동작", () => {
    it("설정된 경계를 벗어나지 않는다", () => {
        const short = estimateMemoHeight([{ type: "paragraph", text: "hi" }]);
        const huge = estimateMemoHeight([
            { type: "bulletList", items: Array.from({ length: 200 }, () => "a long bullet item text") },
        ]);

        expect(short).toBe(minMemoHeight);
        expect(huge).toBe(maxMemoHeight);
    });

    it("내용이 늘어나면 세로로 확장한다", () => {
        const heights = [1, 5, 15, 30].map((count) =>
            estimateMemoHeight([
                { type: "bulletList", items: Array.from({ length: count }, () => "bullet item") },
            ])
        );

        heights.slice(1).forEach((height, index) => {
            expect(height).toBeGreaterThanOrEqual(heights[index]);
        });
        expect(heights.at(-1)).toBeGreaterThan(heights[0]);
    });

    // 한글은 반각 글자의 두 배 폭을 쓴다. 글자 수만 세면 카드 밖으로 넘친다.
    it("라틴 문자보다 폭이 넓은 문자에 더 많은 높이를 할당한다", () => {
        const latin = estimateMemoHeight([{ type: "paragraph", text: "a".repeat(200) }]);
        const korean = estimateMemoHeight([{ type: "paragraph", text: "가".repeat(200) }]);

        expect(korean).toBeGreaterThan(latin);
    });

    it("명시적 줄바꿈을 별도 줄로 계산한다", () => {
        const single = estimateMemoHeight([{ type: "paragraph", text: "one line" }]);
        const multi = estimateMemoHeight([{ type: "paragraph", text: "a\nb\nc\nd\ne\nf\ng\nh" }]);

        expect(multi).toBeGreaterThan(single);
    });

    it("같은 텍스트의 일반 문단보다 제목에 더 많은 높이를 할당한다", () => {
        const paragraph = estimateMemoHeight([{ type: "paragraph", text: "제목으로 쓸 문장" }]);
        const heading = estimateMemoHeight([{ type: "heading", level: 1, text: "제목으로 쓸 문장" }]);

        expect(heading).toBeGreaterThanOrEqual(paragraph);
    });
});

describe("메모 카드 크기 계산", () => {
    it("메모 너비를 최대 400으로 제한한다", () => {
        expect(memoWidth).toBe(400);
    });

    it("기존 고정 높이보다 훨씬 크게 메모를 확장할 수 있다", () => {
        expect(maxMemoHeight).toBeGreaterThan(minMemoHeight * 2);
    });
});

describe("planTableToSource 동작", () => {
    it("행을 생성된 열 식별자에 대응시키고 누락된 셀을 채운다", () => {
        const source = planTableToSource(["Name", "Role"], [["Kyu", "Owner"], ["Solo"]]);

        expect(source.columns.map((column) => column.name)).toEqual(["Name", "Role"]);
        expect(source.rows).toHaveLength(2);

        const [nameColumn, roleColumn] = source.columns;
        expect(source.rows[0].cells[nameColumn.id]).toBe("Kyu");
        expect(source.rows[0].cells[roleColumn.id]).toBe("Owner");
        expect(source.rows[1].cells[roleColumn.id]).toBe("");
    });

    it("각 열과 행에 서로 다른 식별자를 부여한다", () => {
        const source = planTableToSource(["A", "B"], [["1", "2"], ["3", "4"]]);
        const ids = [...source.columns.map((c) => c.id), ...source.rows.map((r) => r.id)];

        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe("layoutBoardPlan 동작", () => {
    const plan: BoardPlan = {
        sections: [
            {
                blocks: [{ type: "heading", level: 1, text: "Architecture" }],
                attachment: { type: "mermaid", source: "flowchart LR\nA-->B" },
            },
            {
                blocks: [{ type: "paragraph", text: "No attachment here" }],
            },
            {
                blocks: [{ type: "paragraph", text: "Comparison" }],
                attachment: { type: "table", columns: ["Option", "Cost"], rows: [["A", "low"]] },
            },
            {
                blocks: [{ type: "bulletList", items: ["one", "two", "three"] }],
                attachment: { type: "mermaid", source: "sequenceDiagram\nA->>B: hi" },
            },
        ],
    };

    it("섹션마다 메모를 하나씩 순서대로 생성한다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);

        expect(planned.memos).toHaveLength(4);
        expect(planned.mermaids).toHaveLength(2);
        expect(planned.tables).toHaveLength(1);
        expect(planned.memos[0].content).toContain("Architecture");
    });

    it("카드를 음수 좌표에 배치하지 않는다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);

        [...planned.memos, ...getAttachmentCards(planned)].forEach((card) => {
            expect(card.x).toBeGreaterThanOrEqual(0);
            expect(card.y).toBeGreaterThanOrEqual(0);
        });
    });

    it("y 좌표를 늘리며 한 열에 메모를 쌓는다", () => {
        const planned = layoutBoardPlan(plan, { x: 40, y: 60 }, largeBoard);

        planned.memos.forEach((memo) => expect(memo.x).toBe(40));
        planned.memos.slice(1).forEach((memo, index) => {
            expect(memo.y).toBeGreaterThan(planned.memos[index].y + planned.memos[index].height);
        });
    });

    it("각 카드를 정확히 한 메모의 오른쪽 위 모서리에 연결한다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);
        // 첨부가 있는 섹션의 인덱스와, 배치된 카드 순서를 맞춰 확인한다.
        const attachedMemoIndexes = [0, 2, 3];
        const cards = [planned.mermaids[0], planned.tables[0], planned.mermaids[1]];

        cards.forEach((card, index) => {
            const ownerIndex = attachedMemoIndexes[index];

            planned.memos.forEach((memo, memoIndex) => {
                const matchedCorners = getMemoCorners(memo).filter((corner) =>
                    containsCorner(card, corner)
                );

                if (memoIndex === ownerIndex) {
                    // 자기 메모의 오른쪽 위 꼭짓점은 반드시 포함해야 한다.
                    expect(matchedCorners).toContainEqual({ x: memo.x + memo.width, y: memo.y });
                } else {
                    // 다른 메모의 꼭짓점은 절대 건드리면 안 된다 — 문서 순서가 어긋난다.
                    expect(matchedCorners).toEqual([]);
                }
            });
        });
    });

    it("완전히 포함되지 않도록 겹침 크기를 모든 카드 치수보다 작게 유지한다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);

        getAttachmentCards(planned).forEach((card) => {
            expect(card.width).toBeGreaterThan(attachmentOverlap);
            expect(card.height).toBeGreaterThan(attachmentOverlap);
        });
    });

    it("첨부가 없는 섹션에는 카드를 연결하지 않는다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);
        const unattachedMemo = planned.memos[1];

        getAttachmentCards(planned).forEach((card) => {
            getMemoCorners(unattachedMemo).forEach((corner) => {
                expect(containsCorner(card, corner)).toBe(false);
            });
        });
    });

    it("모든 섹션에 첨부가 있는 계획에서도 모서리 연결 규칙을 유지한다", () => {
        const densePlan: BoardPlan = {
            sections: Array.from({ length: 12 }, (_, index) => ({
                blocks: [{ type: "paragraph" as const, text: `section ${index}` }],
                attachment:
                    index % 2 === 0
                        ? { type: "mermaid" as const, source: "flowchart LR\nA-->B" }
                        : { type: "table" as const, columns: ["a"], rows: [["1"]] },
            })),
        };
        const planned = layoutBoardPlan(densePlan, { x: 0, y: 0 }, largeBoard);
        const cards = getAttachmentCards(planned);

        // 카드 하나가 정확히 메모 하나에만 걸리는지 전수 확인한다.
        cards.forEach((card) => {
            const owners = planned.memos.filter((memo) =>
                getMemoCorners(memo).some((corner) => containsCorner(card, corner))
            );

            expect(owners).toHaveLength(1);
        });
    });

    it("모든 메모에 메모 너비 상수를 사용한다", () => {
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, largeBoard);

        planned.memos.forEach((memo) => expect(memo.width).toBe(memoWidth));
    });
});

describe("boardPlanSchema 동작", () => {
    it("섹션이 없는 계획을 거부한다", () => {
        expect(boardPlanSchema.safeParse({ sections: [] }).success).toBe(false);
    });

    it("허용된 팔레트 밖의 메모 색상을 거부한다", () => {
        const result = boardPlanSchema.safeParse({
            sections: [{ blocks: [{ type: "paragraph", text: "x" }], color: "#000000" }],
        });

        expect(result.success).toBe(false);
    });

    it("1~6 범위를 벗어난 제목 수준을 거부한다", () => {
        const result = boardPlanSchema.safeParse({
            sections: [{ blocks: [{ type: "heading", level: 7, text: "x" }] }],
        });

        expect(result.success).toBe(false);
    });

    it("최소 조건을 만족하는 계획을 허용한다", () => {
        const result = boardPlanSchema.safeParse({
            sections: [{ blocks: [{ type: "paragraph", text: "hello" }] }],
        });

        expect(result.success).toBe(true);
    });
});

// 실제로 보드 밖에 카드가 배치되는 버그가 있었다. 아래 테스트가 그 회귀를 막는다.
describe("보드 계획 배치의 보드 경계", () => {
    const smallBoard = { width: 3840, height: 2160 };

    const makePlan = (count: number): BoardPlan => ({
        sections: Array.from({ length: count }, (_, index) => ({
            blocks: [{ type: "paragraph" as const, text: `section ${index}` }],
            attachment: { type: "table" as const, columns: ["a", "b"], rows: [["1", "2"]] },
        })),
    });

    const allCards = (planned: PlannedBoard): Rect[] => [
        ...planned.memos,
        ...planned.mermaids,
        ...planned.tables,
    ];

    it("한 열에 담을 수 없는 계획도 모든 카드를 보드 안에 유지한다", () => {
        const planned = layoutBoardPlan(makePlan(12), { x: 0, y: 0 }, smallBoard);

        expect(planned.memos.length).toBeGreaterThan(0);
        allCards(planned).forEach((card) => {
            expect(card.x).toBeGreaterThanOrEqual(0);
            expect(card.y).toBeGreaterThanOrEqual(0);
            expect(card.x + card.width).toBeLessThanOrEqual(smallBoard.width);
            expect(card.y + card.height).toBeLessThanOrEqual(smallBoard.height);
        });
    });

    it("보드 아래로 벗어나지 않고 다음 열에 배치한다", () => {
        const planned = layoutBoardPlan(makePlan(8), { x: 0, y: 0 }, smallBoard);
        const columns = new Set(planned.memos.map((memo) => memo.x));

        expect(columns.size).toBeGreaterThan(1);
    });

    it("다음 열에 배치한 뒤에도 각 카드를 정확히 한 메모에 연결한다", () => {
        const planned = layoutBoardPlan(makePlan(10), { x: 0, y: 0 }, smallBoard);

        planned.tables.forEach((card) => {
            const owners = planned.memos.filter((memo) =>
                getMemoCorners(memo).some((corner) => containsCorner(card, corner))
            );

            expect(owners).toHaveLength(1);
        });
    });

    it("보드 밖을 가리키는 시작점을 보드 안으로 제한한다", () => {
        const planned = layoutBoardPlan(makePlan(2), { x: 99999, y: 99999 }, smallBoard);

        allCards(planned).forEach((card) => {
            expect(card.x + card.width).toBeLessThanOrEqual(smallBoard.width);
            expect(card.y + card.height).toBeLessThanOrEqual(smallBoard.height);
        });
    });

    it("보드 밖에 그리는 대신 배치하지 못한 섹션을 알린다", () => {
        const tinyBoard = { width: 1200, height: 900 };
        const planned = layoutBoardPlan(makePlan(20), { x: 0, y: 0 }, tinyBoard);

        expect(planned.droppedSections).toBeGreaterThan(0);
        expect(planned.memos.length + planned.droppedSections).toBe(20);
        allCards(planned).forEach((card) => {
            expect(card.x + card.width).toBeLessThanOrEqual(tinyBoard.width);
            expect(card.y + card.height).toBeLessThanOrEqual(tinyBoard.height);
        });
    });

    it("카드 하나도 담을 수 없을 만큼 작은 보드에서는 모든 섹션을 제외한다", () => {
        const planned = layoutBoardPlan(makePlan(3), { x: 0, y: 0 }, { width: 200, height: 200 });

        expect(planned.memos).toHaveLength(0);
        expect(planned.droppedSections).toBe(3);
    });
});

describe("getPlanCapacity 동작", () => {
    it("더 큰 보드에서 더 많은 배치 용량을 반환한다", () => {
        expect(getPlanCapacity({ width: 7680, height: 4320 })).toBeGreaterThan(
            getPlanCapacity({ width: 3840, height: 2160 })
        );
    });

    it("섹션 하나도 담을 수 없는 보드에서는 용량 0을 반환한다", () => {
        expect(getPlanCapacity({ width: 200, height: 200 })).toBe(0);
    });
});

describe("layoutArrangement 동작", () => {
    const bounds = { width: 3840, height: 2160 };
    const existing = {
        memos: [
            { id: 1, width: 300, height: 200 },
            { id: 2, width: 300, height: 240 },
            { id: 3, width: 300, height: 200 },
        ],
        mermaids: [{ id: 10, width: 480, height: 360 }],
        tables: [{ id: 20, width: 560, height: 360 }],
    };

    it("지정된 카드를 이동하고 모서리 연결 규칙을 유지한다", () => {
        const arranged = layoutArrangement(
            {
                sections: [
                    { memoId: 2, attachment: { type: "table", cardId: 20 } },
                    { memoId: 1, attachment: { type: "mermaid", cardId: 10 } },
                    { memoId: 3 },
                ],
            },
            existing,
            { x: 40, y: 40 },
            bounds
        );

        expect(arranged.memos.map((memo) => memo.id)).toEqual([2, 1, 3]);
        expect(arranged.tables).toHaveLength(1);
        expect(arranged.mermaids).toHaveLength(1);

        const memoRect = (id: number) => {
            const move = arranged.memos.find((memo) => memo.id === id)!;
            const size = existing.memos.find((memo) => memo.id === id)!;
            return { ...move, width: size.width, height: size.height };
        };
        const tableRect = { ...arranged.tables[0], width: 560, height: 360 };

        // 표는 자기 메모(2번)의 오른쪽 위 꼭짓점만 물어야 한다.
        expect(containsCorner(tableRect, { x: memoRect(2).x + 300, y: memoRect(2).y })).toBe(true);
        [1, 3].forEach((id) => {
            getMemoCorners(memoRect(id)).forEach((corner) => {
                expect(containsCorner(tableRect, corner)).toBe(false);
            });
        });
    });

    it("알 수 없거나 중복된 식별자는 무시한다", () => {
        const arranged = layoutArrangement(
            {
                sections: [
                    { memoId: 1 },
                    { memoId: 1 },
                    { memoId: 999 },
                    { memoId: 2, attachment: { type: "table", cardId: 999 } },
                ],
            },
            existing,
            { x: 40, y: 40 },
            bounds
        );

        expect(arranged.memos.map((memo) => memo.id)).toEqual([1, 2]);
        expect(arranged.tables).toHaveLength(0);
    });

    it("재배치한 카드를 보드 안에 유지한다", () => {
        const many = {
            memos: Array.from({ length: 12 }, (_, index) => ({ id: index + 1, width: 300, height: 200 })),
            mermaids: [],
            tables: [],
        };
        const arranged = layoutArrangement(
            { sections: many.memos.map((memo) => ({ memoId: memo.id })) },
            many,
            { x: 40, y: 40 },
            bounds
        );

        arranged.memos.forEach((move) => {
            expect(move.x).toBeGreaterThanOrEqual(0);
            expect(move.y).toBeGreaterThanOrEqual(0);
            expect(move.x + 300).toBeLessThanOrEqual(bounds.width);
            expect(move.y + 200).toBeLessThanOrEqual(bounds.height);
        });
    });
});

describe("배치 모드", () => {
    const board = { width: 7680, height: 4320 };

    const makePlan = (count: number, extra: Partial<BoardPlan> = {}, withParents = false): BoardPlan => ({
        sections: Array.from({ length: count }, (_, index) => ({
            blocks: [{ type: "paragraph" as const, text: `section ${index}` }],
            // 첨부를 섞어야 폭이 다른 카드까지 검증된다.
            attachment:
                index % 3 === 0
                    ? { type: "table" as const, columns: ["a", "b"], rows: [["1", "2"]] }
                    : index % 3 === 1
                        ? { type: "mermaid" as const, source: "flowchart LR\nA-->B" }
                        : undefined,
            ...(withParents && index > 0 ? { parentIndex: Math.floor((index - 1) / 2) } : {}),
        })),
        ...extra,
    });

    const allCards = (planned: PlannedBoard): Rect[] => [
        ...planned.memos,
        ...planned.mermaids,
        ...planned.tables,
    ];

    // 어떤 배치를 써도 아래 두 가지는 반드시 지켜져야 한다.
    const expectContract = (planned: PlannedBoard) => {
        allCards(planned).forEach((card) => {
            expect(card.x).toBeGreaterThanOrEqual(0);
            expect(card.y).toBeGreaterThanOrEqual(0);
            expect(card.x + card.width).toBeLessThanOrEqual(board.width);
            expect(card.y + card.height).toBeLessThanOrEqual(board.height);
        });

        getAttachmentCards(planned).forEach((card) => {
            const owners = planned.memos.filter((memo) =>
                getMemoCorners(memo).some((corner) => containsCorner(card, corner))
            );

            expect(owners).toHaveLength(1);
        });
    };

    layoutModes.forEach((layout) => {
        it(`모든 카드를 보드 안에 두고 하나의 메모에 연결한다: ${layout}`, () => {
            const planned = layoutBoardPlan(
                makePlan(12, { layout }, layout === "tree"),
                { x: 0, y: 0 },
                board
            );

            expect(planned.memos.length).toBeGreaterThan(0);
            expectContract(planned);
        });
    });

    it("격자 섹션을 왼쪽에서 오른쪽으로 배치한 뒤 다음 행으로 이동한다", () => {
        const planned = layoutBoardPlan(makePlan(6, { layout: "grid" }), { x: 0, y: 0 }, board);

        expect(planned.memos[1].x).toBeGreaterThan(planned.memos[0].x);
        expect(planned.memos[1].y).toBe(planned.memos[0].y);
    });

    it("격자 행이 가득 차면 다음 행에 배치한다", () => {
        const narrowBoard = { width: 2200, height: 4320 };
        const planned = layoutBoardPlan(makePlan(6, { layout: "grid" }), { x: 0, y: 0 }, narrowBoard);
        const rows = new Set(planned.memos.map((memo) => memo.y));

        expect(rows.size).toBeGreaterThan(1);
    });

    it("트리 자식을 부모의 오른쪽에 배치한다", () => {
        const plan: BoardPlan = {
            layout: "tree",
            sections: [
                { blocks: [{ type: "heading", level: 1, text: "root" }] },
                { blocks: [{ type: "paragraph", text: "child a" }], parentIndex: 0 },
                { blocks: [{ type: "paragraph", text: "child b" }], parentIndex: 0 },
                { blocks: [{ type: "paragraph", text: "grandchild" }], parentIndex: 1 },
            ],
        };
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, board);
        const [root, childA, childB, grandchild] = planned.memos;

        expect(childA.x).toBeGreaterThan(root.x);
        expect(childB.x).toBe(childA.x);
        expect(grandchild.x).toBeGreaterThan(childA.x);
        // 형제는 세로로 분리된다.
        expect(childB.y).toBeGreaterThanOrEqual(childA.y + childA.height);
    });

    it("트리 배치는 단일 열보다 세로 공간을 적게 사용한다", () => {
        const bottom = (planned: PlannedBoard) =>
            Math.max(...planned.memos.map((memo) => memo.y + memo.height));

        const tree = layoutBoardPlan(makePlan(9, { layout: "tree" }, true), { x: 0, y: 0 }, board);
        const column = layoutBoardPlan(makePlan(9, { layout: "column" }), { x: 0, y: 0 }, board);

        expect(bottom(tree)).toBeLessThan(bottom(column));
    });

    it("앞쪽이나 자신을 가리키는 parentIndex는 순환시키지 않고 루트로 취급한다", () => {
        const plan: BoardPlan = {
            layout: "tree",
            sections: [
                { blocks: [{ type: "paragraph", text: "a" }], parentIndex: 2 },
                { blocks: [{ type: "paragraph", text: "b" }], parentIndex: 1 },
                { blocks: [{ type: "paragraph", text: "c" }], parentIndex: 0 },
            ],
        };
        const planned = layoutBoardPlan(plan, { x: 0, y: 0 }, board);

        expect(planned.memos).toHaveLength(3);
        expectContract(planned);
    });

    it("배치 모드가 없으면 열 배치를 기본값으로 사용한다", () => {
        const planned = layoutBoardPlan(makePlan(4), { x: 40, y: 40 }, board);

        expect(new Set(planned.memos.map((memo) => memo.x)).size).toBe(1);
    });

    it("기존 카드의 트리를 재배치해도 연결 규칙을 유지한다", () => {
        const existing = {
            memos: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, width: 300, height: 200 })),
            mermaids: [{ id: 100, width: 480, height: 360 }],
            tables: [{ id: 200, width: 560, height: 360 }],
        };
        const arranged = layoutArrangement(
            {
                layout: "tree",
                sections: [
                    { memoId: 1 },
                    { memoId: 2, parentIndex: 0, attachment: { type: "table", cardId: 200 } },
                    { memoId: 3, parentIndex: 0, attachment: { type: "mermaid", cardId: 100 } },
                    { memoId: 4, parentIndex: 1 },
                    { memoId: 5, parentIndex: 1 },
                    { memoId: 6, parentIndex: 2 },
                    { memoId: 7, parentIndex: 2 },
                ],
            },
            existing,
            { x: 40, y: 40 },
            board
        );

        expect(arranged.memos).toHaveLength(7);

        const memoRect = (id: number) => {
            const move = arranged.memos.find((memo) => memo.id === id)!;
            return { ...move, width: 300, height: 200 };
        };
        const tableRect = { ...arranged.tables[0], width: 560, height: 360 };
        const mermaidRect = { ...arranged.mermaids[0], width: 480, height: 360 };

        [tableRect, mermaidRect].forEach((card) => {
            const owners = existing.memos.filter((memo) =>
                getMemoCorners(memoRect(memo.id)).some((corner) => containsCorner(card, corner))
            );

            expect(owners).toHaveLength(1);
        });
    });
});

describe("boardEditSchema 동작", () => {
    it("메모의 일부 필드 편집을 허용한다", () => {
        expect(
            boardEditSchema.safeParse({ memos: [{ id: 3, color: "#e0f2fe" }] }).success
        ).toBe(true);
        expect(
            boardEditSchema.safeParse({
                memos: [{ id: 3, blocks: [{ type: "paragraph", text: "new" }] }],
            }).success
        ).toBe(true);
    });

    it("모든 카드 종류가 선택 항목이므로 빈 객체를 허용한다", () => {
        expect(boardEditSchema.safeParse({}).success).toBe(true);
    });

    // 임시 카드(음수 ID)는 아직 서버에 없으므로 고칠 대상이 될 수 없다.
    it("양수가 아닌 카드 식별자를 거부한다", () => {
        expect(boardEditSchema.safeParse({ memos: [{ id: -1, color: "#e0f2fe" }] }).success).toBe(false);
        expect(boardEditSchema.safeParse({ mermaids: [{ id: 0, source: "x" }] }).success).toBe(false);
    });

    it("팔레트 밖의 색상을 거부한다", () => {
        expect(boardEditSchema.safeParse({ memos: [{ id: 1, color: "#123456" }] }).success).toBe(false);
    });

    it("비어 있는 Mermaid 소스를 거부한다", () => {
        expect(boardEditSchema.safeParse({ mermaids: [{ id: 1, source: "" }] }).success).toBe(false);
    });
});

describe("boardDeletionSchema 동작", () => {
    it("모든 카드 종류의 식별자 목록을 허용한다", () => {
        const result = boardDeletionSchema.safeParse({
            memoIds: [1, 2],
            mermaidIds: [3],
            tableIds: [4],
            imageIds: [5],
        });

        expect(result.success).toBe(true);
    });

    it("임시 카드를 대상으로 지정하지 못하도록 양수가 아닌 식별자를 거부한다", () => {
        expect(boardDeletionSchema.safeParse({ memoIds: [-1] }).success).toBe(false);
        expect(boardDeletionSchema.safeParse({ tableIds: [0] }).success).toBe(false);
    });
});

describe("흩뿌리기 배치", () => {
    // 시드 고정 PRNG. 무작위 배치라도 테스트는 재현 가능해야 한다.
    const mulberry32 = (seed: number) => () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const overlaps = (a: Rect, b: Rect) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

    const scatterPlan = (count: number): BoardPlan => ({
        layout: "scatter",
        sections: Array.from({ length: count }, (_, index) => ({
            blocks: [{ type: "paragraph" as const, text: `아이디어 ${index} 내용을 조금 더 길게 적어본다` }],
            attachment:
                index % 3 === 0
                    ? { type: "mermaid" as const, source: "flowchart LR\nA-->B" }
                    : index % 3 === 1
                      ? { type: "table" as const, columns: ["a", "b"], rows: [["1", "2"]] }
                      : undefined,
        })),
    });

    it("배치 모드로 허용한다", () => {
        expect(boardPlanSchema.safeParse(scatterPlan(3)).success).toBe(true);
    });

    it("서로 다른 시드에서는 다른 좌표를 생성한다", () => {
        const a = layoutBoardPlan(scatterPlan(6), { x: 0, y: 0 }, largeBoard, mulberry32(1));
        const b = layoutBoardPlan(scatterPlan(6), { x: 0, y: 0 }, largeBoard, mulberry32(999));

        expect(a.memos.map((m) => [m.x, m.y])).not.toEqual(b.memos.map((m) => [m.x, m.y]));
    });

    it("같은 시드에서는 같은 결과를 생성한다", () => {
        const a = layoutBoardPlan(scatterPlan(6), { x: 0, y: 0 }, largeBoard, mulberry32(7));
        const b = layoutBoardPlan(scatterPlan(6), { x: 0, y: 0 }, largeBoard, mulberry32(7));

        expect(a.memos).toEqual(b.memos);
    });

    // 핵심 불변식 3개를 여러 시드에서 전수 확인한다.
    it("메모를 겹치거나 모서리를 침범하거나 보드 밖으로 배치하지 않는다", () => {
        for (let seed = 0; seed < 60; seed += 1) {
            const planned = layoutBoardPlan(scatterPlan(12), { x: 0, y: 0 }, largeBoard, mulberry32(seed));
            const cards = getAttachmentCards(planned);

            // 1) 메모끼리 겹치지 않는다.
            planned.memos.forEach((memo, index) => {
                planned.memos.slice(index + 1).forEach((other) => {
                    expect(overlaps(memo, other)).toBe(false);
                });
            });

            // 2) 첨부 카드는 정확히 메모 하나에만 걸린다.
            cards.forEach((card) => {
                const owners = planned.memos.filter((memo) =>
                    getMemoCorners(memo).some((corner) => containsCorner(card, corner))
                );

                expect(owners).toHaveLength(1);
            });

            // 3) 모든 카드가 보드 안에 있다.
            [...planned.memos, ...cards].forEach((card) => {
                expect(card.x).toBeGreaterThanOrEqual(0);
                expect(card.y).toBeGreaterThanOrEqual(0);
                expect(card.x + card.width).toBeLessThanOrEqual(largeBoard.width);
                expect(card.y + card.height).toBeLessThanOrEqual(largeBoard.height);
            });
        }
    });

    it("첨부 카드끼리도 겹치지 않게 한다", () => {
        for (let seed = 0; seed < 30; seed += 1) {
            const planned = layoutBoardPlan(scatterPlan(12), { x: 0, y: 0 }, largeBoard, mulberry32(seed));
            const cards = getAttachmentCards(planned);

            cards.forEach((card, index) => {
                cards.slice(index + 1).forEach((other) => {
                    expect(overlaps(card, other)).toBe(false);
                });
            });
        }
    });

    // 격자에 지터만 주면 행·열이 남아 "삐뚤어진 그리드"가 된다. 좌표가 실제로 흩어져야 한다.
    it("카드를 행이나 열에 맞춰 정렬하지 않는다", () => {
        const gridded = layoutBoardPlan({ ...scatterPlan(12), layout: "grid" }, { x: 0, y: 0 }, largeBoard);
        const scattered = layoutBoardPlan(scatterPlan(12), { x: 0, y: 0 }, largeBoard, mulberry32(5));

        const distinct = (values: number[]) => new Set(values).size;

        // grid는 같은 x·y 값이 반복된다. scatter는 거의 모두 달라야 한다.
        expect(distinct(gridded.memos.map((m) => m.y))).toBeLessThan(gridded.memos.length);
        expect(distinct(scattered.memos.map((m) => m.x))).toBe(scattered.memos.length);
        expect(distinct(scattered.memos.map((m) => m.y))).toBe(scattered.memos.length);
    });

    // 카드 순서와 화면 위치의 상관이 끊겨야 진짜 랜덤이다.
    it("순서와 좌우 위치 사이의 상관관계를 없앤다", () => {
        let monotonicRuns = 0;
        const seeds = 40;

        for (let seed = 0; seed < seeds; seed += 1) {
            const planned = layoutBoardPlan(scatterPlan(10), { x: 0, y: 0 }, largeBoard, mulberry32(seed));
            const xs = planned.memos.map((memo) => memo.x);
            const ascending = xs.every((x, index) => index === 0 || x >= xs[index - 1]);

            if (ascending) {
                monotonicRuns += 1;
            }
        }

        // 좌→우 순서대로 놓이는 배치가 대다수면 랜덤이 아니다.
        expect(monotonicRuns).toBeLessThan(seeds / 4);
    });

    it("일부 띠 영역이 아니라 보드 전체에 카드를 분산한다", () => {
        const planned = layoutBoardPlan(scatterPlan(16), { x: 0, y: 0 }, largeBoard, mulberry32(11));
        const xs = planned.memos.map((memo) => memo.x);
        const ys = planned.memos.map((memo) => memo.y);

        // 한 열/한 행에만 몰려 있지 않은지 본다.
        expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(largeBoard.width / 4);
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(largeBoard.height / 4);
    });

    it("거의 가득 찬 보드에서도 배치 규칙을 유지한다", () => {
        const smallBoard = { width: 1920, height: 1080 };
        const planned = layoutBoardPlan(scatterPlan(24), { x: 0, y: 0 }, smallBoard, mulberry32(42));

        planned.memos.forEach((memo, index) => {
            planned.memos.slice(index + 1).forEach((other) => {
                expect(overlaps(memo, other)).toBe(false);
            });
        });
        [...planned.memos, ...getAttachmentCards(planned)].forEach((card) => {
            expect(card.x + card.width).toBeLessThanOrEqual(smallBoard.width);
            expect(card.y + card.height).toBeLessThanOrEqual(smallBoard.height);
        });
    });
});

describe("메모 모서리 연결과 카드 모서리 기준점 계산", () => {
    it("메모 모서리 75px 안의 겹치지 않는 카드 중 z가 가장 높은 카드에만 점선을 표시한다", () => {
        const memos = [
            { id: 1, sortOrder: 1, x: 100, y: 100, width: 200, height: 150 },
        ];
        const cards = [
            // 우상단 꼭짓점(300, 100) 바깥쪽 30px 거리의 카드 (z = 2)
            { type: "mermaid" as const, id: 10, x: 330, y: 90, z: 2, width: 120, height: 100 },
            // 우상단 꼭짓점(300, 100) 바깥쪽 40px 거리의 더 높은 z 카드 (z = 7)
            { type: "image" as const, id: 11, x: 340, y: 80, z: 7, width: 120, height: 100 },
            // 우하단 꼭짓점(300, 250) 안쪽으로 겹치는 카드 (영역이 겹치므로 점선 표시 제외)
            { type: "table" as const, id: 12, x: 276, y: 226, z: 4, width: 150, height: 120 },
            // 좌상단 꼭짓점(100, 100)에서 약 99px 떨어진 카드 (연결 안 됨)
            { type: "mermaid" as const, id: 13, x: 0, y: 0, z: 99, width: 30, height: 30 },
        ];

        const links = resolveMemoCornerLinks(memos, cards);

        expect(links).toEqual([
            {
                memoId: 1,
                cornerIndex: 1,
                cardType: "image",
                cardId: 11,
                from: { x: 300, y: 100 },
                // 카드 좌변 중간점 (340, 130)
                to: { x: 340, y: 130 },
                path: [
                    { x: 300, y: 100 },
                    { x: 320, y: 100 },
                    { x: 320, y: 130 },
                    { x: 340, y: 130 },
                ],
            },
        ]);
    });

    it("카드 상하좌우 변의 중간점 중 메모 꼭짓점에 가장 가까운 점을 연결 기준점으로 고른다", () => {
        const card = { x: 330, y: 120, width: 120, height: 100 };

        // 꼭짓점이 카드 왼쪽 위에 있으면 좌변 중간점(거리² 5800)이 상변 중간점(거리² 8500)보다 가깝다.
        expect(getCardCornerAnchor(card, 300, 100)).toEqual({ x: 330, y: 170, axis: "horizontal" });
        // 꼭짓점이 카드 위쪽 가운데 근처면 상변 중간점
        expect(getCardCornerAnchor(card, 400, 60)).toEqual({ x: 390, y: 120, axis: "vertical" });
        // 꼭짓점이 카드 오른쪽이면 우변 중간점
        expect(getCardCornerAnchor(card, 500, 180)).toEqual({ x: 450, y: 170, axis: "horizontal" });
        // 꼭짓점이 카드 아래쪽이면 하변 중간점
        expect(getCardCornerAnchor(card, 380, 260)).toEqual({ x: 390, y: 220, axis: "vertical" });
    });

    it("거리가 같은 중간점이 여럿이면 상 → 우 → 하 → 좌 순서로 앞선 점을 고른다", () => {
        const card = { x: 0, y: 0, width: 100, height: 100 };

        // 정사각형 카드의 왼쪽 위 대각선 바깥 꼭짓점은 상변·좌변 중간점과 거리가 같다.
        expect(getCardCornerAnchor(card, -20, -20)).toEqual({ x: 50, y: 0, axis: "vertical" });
    });

    it("가장 가까운 중간점이라도 꼭짓점을 바라보지 않는 변이면 고르지 않는다", () => {
        // 꼭짓점(300, 100)은 세로로 긴 카드의 왼쪽에 있다. 상변 중간점(340, 60)이 더 가깝지만
        // 그 점에 닿으려면 선이 카드 좌변을 뚫어야 하므로 좌변 중간점을 쓴다.
        const card = { x: 310, y: 60, width: 60, height: 200 };

        expect(getCardCornerAnchor(card, 300, 100)).toEqual({ x: 310, y: 160, axis: "horizontal" });
    });

    const linkMemo = { x: 100, y: 100, width: 200, height: 150 };

    it("메모 바깥으로 나가는 방향이면 그 방향으로 출발해 중간에서 두 번 직각으로 꺾인다", () => {
        // 오른쪽 위 꼭짓점에서 오른쪽 카드의 좌변으로
        expect(getCornerLinkPath(linkMemo, { x: 300, y: 100 }, { x: 340, y: 160, axis: "horizontal" })).toEqual([
            { x: 300, y: 100 },
            { x: 320, y: 100 },
            { x: 320, y: 160 },
            { x: 340, y: 160 },
        ]);
        // 오른쪽 위 꼭짓점에서 위쪽 카드의 하변으로
        expect(getCornerLinkPath(linkMemo, { x: 300, y: 100 }, { x: 360, y: 40, axis: "vertical" })).toEqual([
            { x: 300, y: 100 },
            { x: 300, y: 70 },
            { x: 360, y: 70 },
            { x: 360, y: 40 },
        ]);
    });

    it("그 방향이 메모 테두리를 타면 다른 축으로 먼저 나가 한 번 직각으로 꺾인다", () => {
        // 오른쪽 위 꼭짓점에서 왼쪽 위 카드의 우변으로: 왼쪽으로 가면 메모 윗변을 타므로 위로 먼저 나간다.
        expect(getCornerLinkPath(linkMemo, { x: 300, y: 100 }, { x: 270, y: 20, axis: "horizontal" })).toEqual([
            { x: 300, y: 100 },
            { x: 300, y: 20 },
            { x: 270, y: 20 },
        ]);
        // 오른쪽 위 꼭짓점에서 오른쪽 아래 카드의 상변으로: 아래로 가면 메모 우변을 타므로 오른쪽으로 먼저 나간다.
        expect(getCornerLinkPath(linkMemo, { x: 300, y: 100 }, { x: 360, y: 130, axis: "vertical" })).toEqual([
            { x: 300, y: 100 },
            { x: 360, y: 100 },
            { x: 360, y: 130 },
        ]);
    });

    it("어느 위치·모양의 카드든 연결선은 직각으로만 꺾이고 카드와 메모의 안이나 테두리를 지나지 않는다", () => {
        type Rect = { x: number; y: number; width: number; height: number };
        type Point = { x: number; y: number };
        // 선분이 사각형(테두리 포함)과 한 점보다 길게 겹치면 안을 지나거나 테두리를 탄 것이다.
        const overlapsRect = (start: Point, end: Point, rect: Rect) => {
            const left = Math.max(Math.min(start.x, end.x), rect.x);
            const right = Math.min(Math.max(start.x, end.x), rect.x + rect.width);
            const top = Math.max(Math.min(start.y, end.y), rect.y);
            const bottom = Math.min(Math.max(start.y, end.y), rect.y + rect.height);
            if (left > right || top > bottom) {
                return false;
            }
            return right - left > 0 || bottom - top > 0;
        };
        const sizes = [
            { width: 40, height: 220 },
            { width: 220, height: 40 },
            { width: 120, height: 100 },
        ];
        let checkedLinks = 0;

        for (const size of sizes) {
            for (let x = linkMemo.x - size.width - 80; x <= linkMemo.x + linkMemo.width + 80; x += 10) {
                for (let y = linkMemo.y - size.height - 80; y <= linkMemo.y + linkMemo.height + 80; y += 10) {
                    const card = { type: "table" as const, id: 1, z: 1, x, y, ...size };
                    const links = resolveMemoCornerLinks([{ id: 1, sortOrder: 1, ...linkMemo }], [card]);

                    for (const link of links) {
                        checkedLinks += 1;
                        link.path.slice(1).forEach((end, index) => {
                            const start = link.path[index];
                            expect(start.x === end.x || start.y === end.y).toBe(true);
                            expect(overlapsRect(start, end, card)).toBe(false);
                            expect(overlapsRect(start, end, linkMemo)).toBe(false);
                        });
                    }
                }
            }
        }

        expect(checkedLinks).toBeGreaterThan(100);
    });
});

