const api = "https://www.googleapis.com/drive/v3";
const uploads = "https://www.googleapis.com/upload/drive/v3";
const simpleUploadBytes = 5_000_000;
const resumableUploadOrigins = [new URL(api).origin, "https://content.googleapis.com"];
export const driveScope = "https://www.googleapis.com/auth/drive.file";
export const driveFolderMimeType = "application/vnd.google-apps.folder";

const capabilityFields = [
    "canModifyContent",
    "canRename",
    "canTrash",
    "canAddChildren",
    "canMoveItemWithinDrive",
].join(",");
const fields = [
    "id",
    "name",
    "mimeType",
    "parents",
    "trashed",
    "size",
    "version",
    "headRevisionId",
    "sha256Checksum",
    "appProperties",
    `capabilities(${capabilityFields})`,
].join(",");
const fieldsQuery = `fields=${encodeURIComponent(fields)}`;

export type DriveFile = {
    id: string;
    name: string;
    mimeType: string;
    parents?: string[];
    size?: string;
    trashed?: boolean;
    version?: string;
    headRevisionId?: string;
    sha256Checksum?: string;
    appProperties?: Record<string, string>;
    capabilities?: {
        canModifyContent?: boolean;
        canRename?: boolean;
        canTrash?: boolean;
        canAddChildren?: boolean;
        canMoveItemWithinDrive?: boolean;
    };
};

type Metadata = Pick<Partial<DriveFile>, "id" | "name" | "mimeType" | "parents" | "appProperties" | "trashed">;

export const driveLiteral = (value: string) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
export const driveParent = (id: string) => `${driveLiteral(id)} in parents`;
export const driveProperty = (key: string, value: string) =>
    `appProperties has { key=${driveLiteral(key)} and value=${driveLiteral(value)} }`;

function driveErrorMessage(status: number) {
    switch (status) {
        case 401:
            return "Google Drive access expired. Reconnect to continue.";
        case 403:
            return "Google Drive did not allow this operation.";
        case 404:
            return "The Drive file is missing or no longer accessible.";
        case 429:
            return "Google Drive is busy. Try again shortly.";
        default:
            return `Google Drive request failed (${status}).`;
    }
}

export class DriveError extends Error {
    constructor(readonly status: number) {
        super(driveErrorMessage(status));
    }
}

export function createDriveClient(accessToken: string | (() => Promise<string>)) {
    async function request(url: string, init: RequestInit = {}) {
        const headers = new Headers(init.headers);
        const token = typeof accessToken === "string" ? accessToken : await accessToken();
        headers.set("Authorization", `Bearer ${token}`);
        const response = await fetch(url, { ...init, headers, cache: "no-store", redirect: "error" });
        if (!response.ok) {
            throw new DriveError(response.status);
        }
        return response;
    }

    async function json<T>(url: string, init?: RequestInit): Promise<T> {
        return (await request(url, init)).json() as Promise<T>;
    }

    const fileUrl = (id: string) => `${api}/files/${encodeURIComponent(id)}`;
    const get = (id: string) => json<DriveFile>(`${fileUrl(id)}?${fieldsQuery}`);

    async function list(query: string) {
        const files: DriveFile[] = [];
        let pageToken: string | undefined;
        do {
            const params = new URLSearchParams({
                q: `trashed = false and (${query})`,
                fields: `nextPageToken,files(${fields})`,
                spaces: "drive",
                pageSize: "100",
            });
            if (pageToken) {
                params.set("pageToken", pageToken);
            }
            const page = await json<{ files?: DriveFile[]; nextPageToken?: string }>(`${api}/files?${params}`);
            files.push(...(page.files ?? []));
            pageToken = page.nextPageToken;
        } while (pageToken);
        return files;
    }

    function metadata(id: string | null, body: Metadata) {
        return json<DriveFile>(`${id ? fileUrl(id) : `${api}/files`}?${fieldsQuery}`, {
            method: id ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    }

    async function upload(id: string | null, data: Blob, details?: Metadata) {
        const endpoint = id ? `${uploads}/files/${encodeURIComponent(id)}` : `${uploads}/files`;
        const method = id ? "PATCH" : "POST";
        if (!details && id && data.size <= simpleUploadBytes) {
            return json<DriveFile>(`${endpoint}?uploadType=media&${fieldsQuery}`, {
                method,
                body: await data.arrayBuffer(),
                headers: { "Content-Type": data.type },
            });
        }

        if (data.size <= simpleUploadBytes) {
            const boundary = `meldrift-${crypto.randomUUID()}`;
            const body = new Blob([
                `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(details ?? {})}\r\n`,
                `--${boundary}\r\nContent-Type: ${data.type}\r\n\r\n`,
                data,
                `\r\n--${boundary}--\r\n`,
            ]);
            return json<DriveFile>(`${endpoint}?uploadType=multipart&${fieldsQuery}`, {
                method,
                body: await body.arrayBuffer(),
                headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
            });
        }

        const session = await request(`${endpoint}?uploadType=resumable&${fieldsQuery}`, {
            method,
            headers: {
                "Content-Type": "application/json; charset=UTF-8",
                "X-Upload-Content-Type": data.type,
                "X-Upload-Content-Length": String(data.size),
            },
            body: JSON.stringify(details ?? {}),
        });
        const location = session.headers.get("Location");
        const target = location ? new URL(location) : null;
        if (!target || !resumableUploadOrigins.includes(target.origin)) {
            throw new Error("Google Drive did not return a valid upload URL.");
        }
        return json<DriveFile>(target.href, { method: "PUT", body: data });
    }

    function move(file: DriveFile, parentId: string) {
        const params = new URLSearchParams({ fields, addParents: parentId });
        if (file.parents?.length) {
            params.set("removeParents", file.parents.join(","));
        }
        return json<DriveFile>(`${fileUrl(file.id)}?${params}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: "{}",
        });
    }

    function copy(id: string, body: Metadata) {
        return json<DriveFile>(`${fileUrl(id)}/copy?${fieldsQuery}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    }

    async function account() {
        const result = await json<{ user: { permissionId: string; displayName?: string } }>(
            `${api}/about?fields=user(permissionId,displayName)`,
        );
        if (!result.user?.permissionId) {
            throw new Error("Google Drive did not identify the connected account.");
        }
        return result.user;
    }

    async function newId() {
        const result = await json<{ ids: string[] }>(`${api}/files/generateIds?count=1&space=drive`);
        if (!result.ids?.[0]) {
            throw new Error("Google Drive did not allocate a file ID.");
        }
        return result.ids[0];
    }

    async function download(file: DriveFile, maxBytes: number) {
        const tooLarge = () => new Error("The Drive file is too large to open.");
        if (Number(file.size) > maxBytes) {
            throw tooLarge();
        }

        const body = await request(`${fileUrl(file.id)}?alt=media`);
        if (Number(body.headers.get("Content-Length")) > maxBytes) {
            throw tooLarge();
        }

        const bytes = await body.arrayBuffer();
        if (bytes.byteLength > maxBytes) {
            throw tooLarge();
        }
        return bytes;
    }

    return { get, list, metadata, upload, move, copy, account, newId, download };
}

export type DriveClient = ReturnType<typeof createDriveClient>;
