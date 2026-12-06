import BoardList from "@/features/board-list/BoardList";
import { getCurrentUser } from "@/features/auth/server/current-user";
import { boardReadFilter } from "@/features/board-access/server/board-access";
import { canManageBoard } from "@/features/board-access/board-permissions";
import { getDb } from "@/lib/db";
import { persistentGithubEnabled } from "@meldrift/github-auth/server";
import { db_boards, db_boardPreviews } from "@/lib/db/schema";
import { asc, eq, sql } from "drizzle-orm";

export default async function Home() {
    const user = await getCurrentUser();
    const basePath = process.env.PLUS_STANDALONE === "true" ? "" : "/plus";
    const boards = await getDb()
        .select({
            boardId: db_boards.boardId,
            title: db_boards.title,
            width: db_boards.width,
            height: db_boards.height,
            createdAt: db_boards.createdAt,
            privateFlg: db_boards.privateFlg,
            collabFlg: db_boards.collabFlg,
            ownerId: db_boards.ownerId,
            previewVersion: db_boards.previewVersion,
            hasPreview: db_boardPreviews.boardId,
        })
        .from(db_boards)
        .leftJoin(db_boardPreviews, eq(db_boardPreviews.boardId, db_boards.boardId))
        .where(boardReadFilter(user))
        .orderBy(sql`${db_boards.createdAt} DESC NULLS LAST`, asc(db_boards.boardId));

    const visibleBoards = boards.map((board) => ({
        boardId: board.boardId,
        title: board.title,
        width: board.width,
        height: board.height,
        createdAt: board.createdAt?.toISOString() ?? null,
        privateFlg: board.privateFlg,
        collabFlg: board.collabFlg,
        ownerEmail: user?.role === "admin" ? board.ownerId : null,
        canEdit: canManageBoard(user, board),
        previewUrl: board.hasPreview !== null || (board.privateFlg === 0 && Boolean(board.previewVersion))
            ? `${basePath}/api/boards/${board.boardId}/preview` : null,
    }));
    const initialUser = user ? { email: user.email, isApproved: user.isApproved, role: user.role } : null;

    return <BoardList key={user ? `${user.id}:${user.role}:${user.isApproved}` : "guest"} boards={visibleBoards} initialUser={initialUser}
        githubEnabled={persistentGithubEnabled()} />;
}
