import { createDriveClient, DriveError } from "./drive-api";

type Credentials = { accessToken: string; expiresIn: number; connectionId: string };

const refreshMarginMs = 30_000;

async function sessionRequest(endpoint: string, action: "start" | "resume" | "disconnect", connectionId?: string) {
    const response = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Requested-With": "Meldrift" },
        body: JSON.stringify({ action, connectionId }),
    });
    if (!response.ok) {
        throw new Error("The Google Drive connection could not be updated. Try again shortly.");
    }
    return response;
}

export async function startDriveSession(endpoint: string) {
    const { authorizationUrl } = await (await sessionRequest(endpoint, "start")).json();
    const target = new URL(authorizationUrl);
    if (target.origin !== "https://accounts.google.com") {
        throw new Error("Invalid Google authorization URL.");
    }
    return target.href;
}

export async function disconnectDriveSession(endpoint: string) {
    await sessionRequest(endpoint, "disconnect");
}

async function readCredentials(endpoint: string, connectionId?: string): Promise<Credentials | null> {
    const response = await sessionRequest(endpoint, "resume", connectionId);
    return response.status === 204 ? null : response.json() as Promise<Credentials>;
}

function refreshTimeFor(credentials: Credentials) {
    return Date.now() + Math.max(0, credentials.expiresIn * 1000 - refreshMarginMs);
}

export async function resumeDriveClient(endpoint: string) {
    const initial = await readCredentials(endpoint);
    if (!initial) {
        return null;
    }

    let accessToken = initial.accessToken;
    let refreshAt = refreshTimeFor(initial);
    let refreshing: Promise<string> | null = null;

    return createDriveClient(async () => {
        if (Date.now() < refreshAt) {
            return accessToken;
        }

        refreshing ??= readCredentials(endpoint, initial.connectionId).then((next) => {
            if (!next) {
                throw new DriveError(401);
            }
            accessToken = next.accessToken;
            refreshAt = refreshTimeFor(next);
            return accessToken;
        }).finally(() => {
            refreshing = null;
        });
        return refreshing;
    });
}
