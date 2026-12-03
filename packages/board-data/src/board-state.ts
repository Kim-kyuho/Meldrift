import { z } from "zod";
import type { MemoCardData, MermaidCardData, TableCardData } from "@meldrift/core/cards";
import { boardStrokesSchema, createStrokeId, type BoardStroke } from "@meldrift/core/board-stroke";
import { maxStoredImageBytes, supportedImageMimeTypes } from "@meldrift/board-data/image-file";
import { tableSourceSchema } from "@meldrift/core/table-card";

export const defaultBoardId = 1;
export const schemaVersion = 6;

export type BoardInfo = {
    boardId: number;
    title: string;
    width: number;
    height: number;
};

export type SyncIdentity = { syncId: string };

export type BoardMemo = MemoCardData & SyncIdentity;

export type BoardImage = SyncIdentity & {
    imageId: number;
    boardId: number;
    assetId: string;
    url: string;
    data: Uint8Array | null;
    mimeType: string | null;
    label: string | null;
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
};

export type BoardMermaid = MermaidCardData & SyncIdentity;

export type BoardTable = TableCardData & SyncIdentity;

export type BoardSnapshot = {
    board: BoardInfo;
    memos: BoardMemo[];
    images: BoardImage[];
    mermaids: BoardMermaid[];
    tables: BoardTable[];
    strokes: BoardStroke[];
};

export const defaultBoard: BoardInfo = {
    boardId: defaultBoardId,
    title: "Meldrift Free Board",
    width: 15360,
    height: 8640,
};

export const createEmptyBoardSnapshot = (): BoardSnapshot => ({
    board: { ...defaultBoard },
    memos: [],
    images: [],
    mermaids: [],
    tables: [],
    strokes: [],
});

/** 기본 크기보다 작게 저장된 Free 보드를 넓힌다. 카드 좌표는 그대로 둔다. */
export function expandToDefaultBoardSize(snapshot: BoardSnapshot): BoardSnapshot {
    const width = Math.max(snapshot.board.width, defaultBoard.width);
    const height = Math.max(snapshot.board.height, defaultBoard.height);
    if (width === snapshot.board.width && height === snapshot.board.height) {
        return snapshot;
    }

    return {
        ...snapshot,
        board: { ...snapshot.board, width, height },
    };
}

const positiveInteger = z.number().int().positive();
const integer = z.number().int();
const geometry = {
    x: integer,
    y: integer,
    z: integer,
    width: positiveInteger,
    height: positiveInteger,
};

const boardSchema = z.object({
    boardId: positiveInteger,
    title: z.string().trim().min(1),
    width: positiveInteger,
    height: positiveInteger,
});

const syncId = z.string().min(1);

const memoSchema = z.object({
    id: positiveInteger,
    syncId,
    boardId: positiveInteger,
    content: z.string(),
    color: z.string().min(1),
    sortOrder: positiveInteger,
    ...geometry,
});

export type SnapshotImageMode = "embedded" | "references";

const imageFields = z.object({
    imageId: positiveInteger,
    syncId,
    boardId: positiveInteger,
    assetId: z.string(),
    url: z.string(),
    data: z.instanceof(Uint8Array).nullable(),
    mimeType: z.string().nullable(),
    label: z.string().nullable(),
    ...geometry,
});

const imageSchema = (mode: SnapshotImageMode) => imageFields.superRefine((image, context) => {
    if (mode === "references" && !image.data && image.url === "" && image.assetId
        && supportedImageMimeTypes.includes(image.mimeType as (typeof supportedImageMimeTypes)[number])) {
        return;
    }
    if (image.data) {
        if (image.url !== "" || image.data.byteLength < 1 || image.data.byteLength > maxStoredImageBytes) {
            context.addIssue({ code: "custom", message: "Invalid local image data." });
        }
        if (image.assetId === "") {
            context.addIssue({ code: "custom", message: "Local image data needs an asset id." });
        }
        if (!supportedImageMimeTypes.includes(image.mimeType as (typeof supportedImageMimeTypes)[number])) {
            context.addIssue({ code: "custom", message: "Unsupported local image type." });
        }
        return;
    }

    try {
        const parsedUrl = new URL(image.url);
        if ((parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:")
            || image.mimeType !== null || image.assetId !== "") {
            throw new Error();
        }
    } catch {
        context.addIssue({ code: "custom", message: "Invalid legacy image URL." });
    }
});

const mermaidSchema = z.object({
    id: positiveInteger,
    syncId,
    boardId: positiveInteger,
    source: z.string().trim().min(1),
    ...geometry,
});

const tableSchema = z.object({
    id: positiveInteger,
    syncId,
    boardId: positiveInteger,
    source: tableSourceSchema,
    ...geometry,
});

export const boardSnapshotSchema = z.object({
    board: boardSchema,
    memos: z.array(memoSchema),
    images: z.array(imageSchema("embedded")),
    mermaids: z.array(mermaidSchema),
    tables: z.array(tableSchema),
    strokes: boardStrokesSchema,
});

const snapshotWithImageReferences = boardSnapshotSchema.extend({ images: z.array(imageSchema("references")) });

export function parseBoardSnapshot(value: unknown, imageMode: SnapshotImageMode = "embedded"): BoardSnapshot {
    const result = (imageMode === "references" ? snapshotWithImageReferences : boardSnapshotSchema).safeParse(value);
    if (!result.success) {
        throw new Error("The SQLite file contains invalid Meldrift Free Edition data.");
    }
    const snapshot = result.data;
    const syncIds = new Set<string>();
    for (const cards of [snapshot.memos, snapshot.images, snapshot.mermaids, snapshot.tables]) {
        const ids = new Set<number>();
        for (const card of cards) {
            const id = "imageId" in card ? card.imageId : card.id;
            if (card.boardId !== snapshot.board.boardId || ids.has(id) || syncIds.has(card.syncId)) {
                throw new Error("The snapshot contains mixed boards or duplicate card IDs.");
            }
            ids.add(id);
            syncIds.add(card.syncId);
        }
    }
    for (const stroke of snapshot.strokes) {
        if (syncIds.has(stroke.id)) {
            throw new Error("The snapshot contains mixed boards or duplicate card IDs.");
        }
        syncIds.add(stroke.id);
    }
    return snapshot;
}

export const createSyncId = () => globalThis.crypto.randomUUID();

export const fallbackSyncId = (kind: string, id: number) => `${kind}-${id}`;

export const createAssetId = () => globalThis.crypto.randomUUID();

export function reissueSyncIds(snapshot: BoardSnapshot): BoardSnapshot {
    return {
        ...snapshot,
        memos: snapshot.memos.map((card) => ({ ...card, syncId: createSyncId() })),
        mermaids: snapshot.mermaids.map((card) => ({ ...card, syncId: createSyncId() })),
        tables: snapshot.tables.map((card) => ({ ...card, syncId: createSyncId() })),
        images: snapshot.images.map((card) => ({
            ...card, syncId: createSyncId(), assetId: card.assetId ? createAssetId() : "",
        })),
        strokes: snapshot.strokes.map((stroke) => ({ ...stroke, id: createStrokeId() })),
    };
}

export function assignSnapshotToBoard(snapshot: BoardSnapshot, board: BoardInfo): BoardSnapshot {
    return {
        ...snapshot,
        board,
        memos: snapshot.memos.map((card) => ({ ...card, boardId: board.boardId })),
        images: snapshot.images.map((card) => ({ ...card, boardId: board.boardId })),
        mermaids: snapshot.mermaids.map((card) => ({ ...card, boardId: board.boardId })),
        tables: snapshot.tables.map((card) => ({ ...card, boardId: board.boardId })),
    };
}

export function nextPositiveId(ids: number[]) {
    return Math.max(0, ...ids.filter((id) => id > 0)) + 1;
}
