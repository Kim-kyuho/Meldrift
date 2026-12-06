import { parseBoardSnapshot, type BoardSnapshot } from "./board-state";

export const canvasFileFormat = "meldrift-canvas";
export const canvasFileVersion = 1;

/**
 * 저장소에 함께 커밋하는 보드 배치 파일.
 * markdownSha는 함께 커밋한 md의 git blob sha이고, imageLinks는 이미지 카드 assetId마다 md에 쓴 링크 대상이다.
 * 이미지 바이트는 넣지 않는다. 열 때 imageLinks로 저장소의 이미지 파일을 받아 채운다.
 */
export type CanvasFile = {
    markdownSha: string;
    imageLinks: Record<string, string>;
    snapshot: BoardSnapshot;
};

const shaPattern = /^[0-9a-f]{40}$/;

function sortKeys(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sortKeys);
    }
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortKeys(record[key])]));
    }
    return value;
}

/** 키 순서를 고정하고 두 칸 들여쓰기로 써서 git diff가 줄 단위로 읽히게 한다. */
export function serializeCanvasFile(canvas: CanvasFile) {
    const snapshot = {
        ...canvas.snapshot,
        images: canvas.snapshot.images.map((image) => ({ ...image, data: null })),
    };
    const file = {
        format: canvasFileFormat,
        version: canvasFileVersion,
        markdownSha: canvas.markdownSha,
        imageLinks: sortKeys(canvas.imageLinks),
        snapshot: sortKeys(snapshot),
    };
    return `${JSON.stringify(file, null, 2)}\n`;
}

function isImageLinks(value: unknown): value is Record<string, string> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    return Object.values(value).every((target) => typeof target === "string" && target.length > 0);
}

export function parseCanvasFile(text: string): CanvasFile {
    const file = JSON.parse(text) as Record<string, unknown> | null;
    if (!file || file.format !== canvasFileFormat || file.version !== canvasFileVersion) {
        throw new Error("The canvas file has an unsupported format.");
    }
    if (typeof file.markdownSha !== "string" || !shaPattern.test(file.markdownSha) || !isImageLinks(file.imageLinks)) {
        throw new Error("The canvas file is invalid.");
    }

    return {
        markdownSha: file.markdownSha,
        imageLinks: file.imageLinks,
        snapshot: parseBoardSnapshot(file.snapshot, "references"),
    };
}
