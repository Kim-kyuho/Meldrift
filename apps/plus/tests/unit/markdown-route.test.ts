import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { GET } from "@/app/api/boards/[boardId]/markdown/route";
import { createEmptyBoardSnapshot } from "@meldrift/board-data/board-state";

// 문서 순서는 메모의 sort_order다. 판정식이 Free Edition의 compileBoardMarkdown과 같아야 한다.

const mocks = vi.hoisted(() => ({
    getDb: vi.fn(),
    execute: vi.fn(),
    limit: vi.fn(),
    loadSnapshot: vi.fn(),
    loadBoardState: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ getDb: mocks.getDb }));
vi.mock("@/features/board-sync/server/saved-board-snapshot", () => ({ loadSavedBoardSnapshot: mocks.loadSnapshot }));
vi.mock("@/features/board-sync/server/board-state-store", () => ({ loadBoardState: mocks.loadBoardState }));

const params = (boardId: string) => Promise.resolve({ boardId });

const renderedSql = () =>
    new PgDialect().sqlToQuery(mocks.execute.mock.calls[0][0] as SQL).sql.replace(/\s+/g, " ").trim();

describe("보드 마크다운 조회 API: GET /api/boards/[boardId]/markdown", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.loadSnapshot.mockResolvedValue(null);
        mocks.limit.mockResolvedValue([{ boardId: 7, title: "Board", width: 100, height: 80, privateFlg: 0, ownerId: "owner@example.com" }]);
        mocks.execute.mockResolvedValue({ rows: [] });
        mocks.getDb.mockReturnValue({
            select: vi.fn(() => ({
                from: vi.fn(() => ({
                    where: vi.fn(() => ({ limit: mocks.limit })),
                })),
            })),
            execute: mocks.execute,
        });
    });

    it("메모를 sort_order 순으로 정렬하고 id로 가른다", async () => {
        const response = await GET(new Request("http://localhost"), { params: params("7") });

        expect(response.status).toBe(200);
        expect(renderedSql()).toContain(
            "ORDER BY memo.memo_sort_order ASC, memo.memo_id ASC, card.corner_order ASC"
        );
    });

    it("정렬에 쓰는 sort_order를 메모 CTE에서 함께 읽는다", async () => {
        await GET(new Request("http://localhost"), { params: params("7") });

        expect(renderedSql()).toContain("sort_order AS memo_sort_order");
    });

    it("메모 꼭짓점 중심 반경 50px 안쪽의 카드만 고른다", async () => {
        await GET(new Request("http://localhost"), { params: params("7") });

        const sql = renderedSql();
        expect(sql).toContain("POWER(GREATEST(0, card.x - corner.corner_x, corner.corner_x - (card.x + card.width)), 2)");
        expect(sql).toContain("POWER(GREATEST(0, card.y - corner.corner_y, corner.corner_y - (card.y + card.height)), 2) <= 2500");
    });

    it("메모를 받은 순서대로 이어 붙인다", async () => {
        mocks.execute.mockResolvedValue({
            rows: [
                { memo_id: 3, memo_content: "<p>First</p>", corner_order: null, card_type: null, card_id: null, card_content: null, card_label: null },
                { memo_id: 1, memo_content: "<p>Second</p>", corner_order: null, card_type: null, card_id: null, card_content: null, card_label: null },
            ],
        });

        const response = await GET(new Request("http://localhost"), { params: params("7") });
        const data = await response.json();

        expect(data.markdown).toBe("First\n\nSecond");
    });

    it("오래된 카드 테이블 대신 저장된 스냅샷을 컴파일한다", async () => {
        const snapshot = createEmptyBoardSnapshot();
        snapshot.board.boardId = 7;
        snapshot.memos = [{ id: 1, syncId: "memo-1", boardId: 7, content: "<p>Snapshot memo</p>", sortOrder: 1, x: 10, y: 10, z: 1, width: 100, height: 100, color: "#fff" }];
        snapshot.images = [{ imageId: 2, syncId: "image-2", assetId: "asset-1", boardId: 7, x: 0, y: 0, width: 30, height: 30, z: 2, data: new Uint8Array([1]), mimeType: "image/png", label: "Binary", url: "" }];
        mocks.loadSnapshot.mockResolvedValue(snapshot);
        const response = await GET(new Request("http://localhost"), { params: params("7") });
        const data = await response.json();
        expect(data.markdown).toContain("Snapshot memo");
        expect(data.markdown).toContain("/api/boards/7/snapshot/images/2");
        expect(mocks.execute).not.toHaveBeenCalled();
    });

    it("전환한 보드는 카드 테이블에서 만들고 이미지를 자산 주소로 건다", async () => {
        mocks.limit.mockResolvedValue([{ boardId: 7, title: "Board", width: 100, height: 80, mode: "delta" }]);
        const snapshot = createEmptyBoardSnapshot();
        snapshot.board.boardId = 7;
        snapshot.memos = [{ id: 1, syncId: "memo-1", boardId: 7, content: "<p>Moved memo</p>", sortOrder: 1, x: 10, y: 10, z: 1, width: 100, height: 100, color: "#fff" }];
        snapshot.images = [{ imageId: 2, syncId: "image-2", assetId: "asset-9", boardId: 7, x: 0, y: 0, width: 30, height: 30, z: 2, data: null, mimeType: null, label: "Binary", url: "" }];
        mocks.loadBoardState.mockResolvedValue(snapshot);

        const data = await (await GET(new Request("http://localhost"), { params: params("7") })).json();

        expect(data.markdown).toContain("Moved memo");
        expect(data.markdown).toContain("/api/boards/7/assets/asset-9/bytes");
        expect(mocks.loadSnapshot).not.toHaveBeenCalled();
        expect(mocks.execute).not.toHaveBeenCalled();
    });

    it("보드가 없으면 404를 돌려준다", async () => {
        mocks.limit.mockResolvedValue([]);

        const response = await GET(new Request("http://localhost"), { params: params("7") });

        expect(response.status).toBe(404);
        expect(mocks.execute).not.toHaveBeenCalled();
    });

    it("보드 id가 양의 정수가 아니면 400을 돌려준다", async () => {
        const response = await GET(new Request("http://localhost"), { params: params("0") });

        expect(response.status).toBe(400);
        expect(mocks.getDb).not.toHaveBeenCalled();
    });
});
