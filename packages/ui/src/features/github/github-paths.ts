import { screenshotFolder } from "@meldrift/board-data/board-markdown";
import { isSupportedImageMimeType, type SupportedImageMimeType } from "@meldrift/board-data/image-file";
import { isMarkdownName } from "../explorer/explorer-name";

export const internalFolder = "meldrift";

const canvasFolder = `${internalFolder}/canvases`;
const imageExtensions: Record<SupportedImageMimeType, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
};
const imageMimeTypes: Record<string, SupportedImageMimeType> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
};
// 받기 전에는 바이너리인지 알 수 없으므로 확장자로 알 수 있는 것만 뺀다. 나머지는 열 때 UTF-8로 읽히지 않으면 알린다.
const binaryExtensions = new Set([
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico", ".icns", ".tif", ".tiff", ".heic", ".psd",
    ".mp3", ".wav", ".ogg", ".flac", ".m4a", ".mp4", ".mov", ".webm", ".avi", ".mkv",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".zip", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar", ".tar", ".jar", ".war",
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    ".exe", ".dll", ".so", ".dylib", ".bin", ".class", ".o", ".a", ".wasm", ".pyc", ".node",
    ".sqlite", ".db", ".dmg", ".iso",
]);

export const isMarkdownPath = (path: string) => isMarkdownName(baseName(path));
/** 코드 화면에서 여는 파일. 코드 엔진이 분석하지 못하는 언어는 캔버스 없이 편집기로만 고친다. */
export const isCodePath = (path: string) => !isMarkdownPath(path) && !binaryExtensions.has(extensionOf(path));
export const isInternalPath = (path: string) => path === internalFolder || path.startsWith(`${internalFolder}/`);
export const isScreenshotPath = (path: string) => path.startsWith(`${screenshotFolder}/`);
export const canvasPathFor = (path: string) => `${canvasFolder}/${path}.json`;

export function baseName(path: string) {
    return path.slice(path.lastIndexOf("/") + 1);
}

/** 소문자 확장자. 예: src/App.TSX → .tsx, Dockerfile → "" */
export function extensionOf(path: string) {
    const name = baseName(path);
    const dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

export function directoryOf(path: string) {
    const slash = path.lastIndexOf("/");
    return slash < 0 ? "" : path.slice(0, slash);
}

export function joinPath(directory: string, name: string) {
    return directory ? `${directory}/${name}` : name;
}

export function screenshotPathFor(assetId: string, mimeType: string) {
    if (!/^[a-zA-Z0-9_-]{1,96}$/.test(assetId) || !isSupportedImageMimeType(mimeType)) {
        throw new Error("An image cannot be committed to GitHub.");
    }
    return `${screenshotFolder}/image-${assetId}.${imageExtensions[mimeType]}`;
}

export function imageMimeTypeFor(path: string) {
    return imageMimeTypes[extensionOf(path).slice(1)] ?? null;
}

/** 압축으로 형식이 바뀐 이미지의 확장자를 내용에 맞춘다. 예: photo.png를 WebP로 줄이면 photo.webp */
export function withImageExtension(path: string, mimeType: SupportedImageMimeType) {
    if (imageMimeTypeFor(path) === mimeType) {
        return path;
    }
    const extension = extensionOf(path);
    return `${path.slice(0, path.length - extension.length)}.${imageExtensions[mimeType]}`;
}

/** md 파일 위치에서 본 저장소 경로의 상대 링크. 예: docs/a.md에서 screenshot/x.png → ../screenshot/x.png */
export function relativeLink(fromFile: string, target: string) {
    const from = directoryOf(fromFile).split("/").filter(Boolean);
    const to = target.split("/");
    let common = 0;
    while (common < from.length && common < to.length - 1 && from[common] === to[common]) {
        common += 1;
    }
    const up = Array.from({ length: from.length - common }, () => "..");
    return [...up, ...to.slice(common)].map((segment) => segment === ".." ? segment : encodeURIComponent(segment)).join("/");
}

/**
 * md에 쓴 링크 대상을 저장소 경로로 바꾼다. 외부 URL, 저장소 밖을 가리키는 경로, 잘못된 인코딩이면 null이다.
 * `/`로 시작하면 저장소 최상단을 기준으로 본다(GitHub 화면과 같다).
 */
export function resolveLink(fromFile: string, target: string) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
        return null;
    }

    const pathPart = target.split(/[?#]/)[0];
    const segments = pathPart.startsWith("/") ? [] : directoryOf(fromFile).split("/").filter(Boolean);
    for (const raw of pathPart.split("/")) {
        let segment: string;
        try {
            segment = decodeURIComponent(raw);
        } catch {
            return null;
        }
        if (segment === "" || segment === ".") {
            continue;
        }
        if (segment === "..") {
            if (!segments.length) {
                return null;
            }
            segments.pop();
            continue;
        }
        segments.push(segment);
    }
    return segments.length ? segments.join("/") : null;
}
