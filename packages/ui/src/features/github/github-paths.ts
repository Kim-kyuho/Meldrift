import { screenshotFolder } from "@meldrift/board-data/board-markdown";
import { isSupportedImageMimeType, type SupportedImageMimeType } from "@meldrift/board-data/image-file";
import { findFileLanguage } from "@meldrift/code-engine";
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

export const isMarkdownPath = (path: string) => isMarkdownName(baseName(path));
export const isCodePath = (path: string) => findFileLanguage(baseName(path)) !== null;
export const isInternalPath = (path: string) => path === internalFolder || path.startsWith(`${internalFolder}/`);
export const isScreenshotPath = (path: string) => path.startsWith(`${screenshotFolder}/`);
export const canvasPathFor = (path: string) => `${canvasFolder}/${path}.json`;

export function baseName(path: string) {
    return path.slice(path.lastIndexOf("/") + 1);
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
    const extension = baseName(path).split(".").pop()?.toLowerCase() ?? "";
    return imageMimeTypes[extension] ?? null;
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
