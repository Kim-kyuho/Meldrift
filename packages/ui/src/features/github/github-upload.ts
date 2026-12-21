import { maxMarkdownImportBytes } from "@meldrift/board-data/board-markdown-import";
import { maxStoredImageBytes, prepareImageFile, type SupportedImageMimeType } from "@meldrift/board-data/image-file";
import { GithubError, type GithubClient, type GithubRepository } from "./github-api";
import type { GithubChange } from "./github-changes";
import { decodeCode, maxCodeFileBytes } from "./github-code";
import { imageMimeTypeFor, isCodePath, isMarkdownPath, withImageExtension } from "./github-paths";
import { decodeMarkdown, uploadedMarkdownChange, uploadPath, type GithubRepositoryTree } from "./github-project";

/** 올릴 파일을 읽은 결과. 이미지 이름은 줄이면서 형식이 바뀌면 확장자도 바뀐다. */
export type PreparedUpload =
    | { kind: "markdown"; name: string; text: string }
    | { kind: "code"; name: string; text: string }
    | { kind: "image"; name: string; data: Uint8Array; mimeType: SupportedImageMimeType };

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
    return signature.every((value, index) => bytes[offset + index] === value);
}

/** 확장자만 믿지 않도록 파일 앞부분으로 이미지 형식을 확인한다. */
export function imageMimeTypeOf(bytes: Uint8Array): SupportedImageMimeType | null {
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return "image/png";
    }
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
        return "image/jpeg";
    }
    // RIFF 머리 뒤 8바이트째에 WEBP가 온다.
    if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
        return "image/webp";
    }
    return null;
}

async function prepareImage(file: File, mimeType: SupportedImageMimeType): Promise<PreparedUpload> {
    if (imageMimeTypeOf(new Uint8Array(await file.slice(0, 12).arrayBuffer())) !== mimeType) {
        throw new Error("The image does not match its file extension.");
    }
    if (file.size <= maxStoredImageBytes) {
        return { kind: "image", name: file.name, data: new Uint8Array(await file.arrayBuffer()), mimeType };
    }

    // 상한을 넘으면 보드에 넣는 이미지와 같이 줄인다. 브라우저가 알려 준 형식 대신 확인한 형식을 넘긴다.
    const compressed = await prepareImageFile(new File([file], file.name, { type: mimeType }));
    return {
        kind: "image",
        name: withImageExtension(file.name, compressed.mimeType),
        data: compressed.data,
        mimeType: compressed.mimeType,
    };
}

/** 저장소에 올릴 파일을 읽는다. md와 텍스트 파일은 UTF-8이어야 하고, 이미지는 JPEG·PNG·WebP만 받는다. */
export async function prepareGithubUpload(file: File): Promise<PreparedUpload> {
    const imageType = imageMimeTypeFor(file.name);
    if (imageType) {
        return prepareImage(file, imageType);
    }
    if (isMarkdownPath(file.name)) {
        if (file.size > maxMarkdownImportBytes) {
            throw new Error("The Markdown file must be 2 MiB or smaller.");
        }
        return { kind: "markdown", name: file.name, text: decodeMarkdown(new Uint8Array(await file.arrayBuffer())) };
    }
    if (isCodePath(file.name)) {
        if (file.size > maxCodeFileBytes) {
            throw new Error("A text file must be 1 MiB or smaller.");
        }
        return { kind: "code", name: file.name, text: decodeCode(new Uint8Array(await file.arrayBuffer())) };
    }
    throw new Error("Only text files and JPEG, PNG, or WebP images can be uploaded.");
}

async function uploadedChange(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    directory: string,
    file: File,
    changes: GithubChange[],
): Promise<GithubChange> {
    // 줄이기 전에 이름과 자리를 확인한다. 줄이면서 확장자가 바뀌면 바뀐 이름으로 다시 확인한다.
    uploadPath(directory, file.name, tree.entries.keys(), changes);
    const prepared = await prepareGithubUpload(file);
    const path = uploadPath(directory, prepared.name, tree.entries.keys(), changes);
    if (prepared.kind === "markdown") {
        return uploadedMarkdownChange(client, repository, tree, path, prepared.text);
    }
    if (prepared.kind === "code") {
        return { kind: "code", path, origin: null, deleted: false, text: prepared.text, updatedAt: Date.now() };
    }
    return { kind: "image", path, origin: null, deleted: false, data: prepared.data, mimeType: prepared.mimeType, updatedAt: Date.now() };
}

/**
 * 고른 폴더에 둘 새 기록들을 만든다. 같이 올리는 파일끼리도 이름이 겹치면 안 된다.
 * 하나라도 올릴 수 없으면 그 파일 이름을 붙여 거부하므로, 호출한 쪽은 아무것도 기록하지 않게 된다.
 */
export async function uploadedChanges(
    client: GithubClient,
    repository: GithubRepository,
    tree: GithubRepositoryTree,
    directory: string,
    files: File[],
    changes: GithubChange[],
) {
    const uploaded: GithubChange[] = [];
    for (const file of files) {
        try {
            uploaded.push(await uploadedChange(client, repository, tree, directory, file, [...changes, ...uploaded]));
        } catch (cause) {
            throw cause instanceof Error && !(cause instanceof GithubError) ? new Error(`${file.name}: ${cause.message}`) : cause;
        }
    }
    return uploaded;
}
