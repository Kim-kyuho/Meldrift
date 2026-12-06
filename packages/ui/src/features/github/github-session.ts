import { createGithubClient, GithubError } from "./github-api";

type Credentials = { accessToken: string; expiresIn: number; connectionId: string };

const refreshMarginMs = 30_000;
const retryDelayMs = 300;

async function sessionRequest(endpoint: string, body: { action: "start" | "resume" | "disconnect"; connectionId?: string; retry?: boolean }) {
    const response = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Requested-With": "Meldrift" },
        body: JSON.stringify(body),
    });
    if (!response.ok && response.status !== 409) {
        throw new Error("The GitHub connection could not be updated. Try again shortly.");
    }
    return response;
}

export async function startGithubSession(endpoint: string) {
    const { authorizationUrl } = await (await sessionRequest(endpoint, { action: "start" })).json();
    const target = new URL(authorizationUrl);
    if (target.origin !== "https://github.com") {
        throw new Error("Invalid GitHub authorization URL.");
    }
    return target.href;
}

export async function disconnectGithubSession(endpoint: string) {
    await sessionRequest(endpoint, { action: "disconnect" });
}

// 다른 탭이 refresh token을 먼저 교체하면 서버가 409를 준다. 그 탭이 새 쿠키를 심을 시간을 두고 한 번만 다시 묻는다.
async function readCredentials(endpoint: string, connectionId?: string): Promise<Credentials | null> {
    let response = await sessionRequest(endpoint, { action: "resume", connectionId });
    if (response.status === 409) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        response = await sessionRequest(endpoint, { action: "resume", connectionId, retry: true });
    }
    if (response.status === 409) {
        throw new Error("The GitHub connection could not be updated. Try again shortly.");
    }
    return response.status === 204 ? null : response.json() as Promise<Credentials>;
}

function refreshTimeFor(credentials: Credentials) {
    return Date.now() + Math.max(0, credentials.expiresIn * 1000 - refreshMarginMs);
}

export async function resumeGithubClient(endpoint: string) {
    const initial = await readCredentials(endpoint);
    if (!initial) {
        return null;
    }

    let accessToken = initial.accessToken;
    let refreshAt = refreshTimeFor(initial);
    let refreshing: Promise<string> | null = null;

    return createGithubClient(async () => {
        if (Date.now() < refreshAt) {
            return accessToken;
        }

        refreshing ??= readCredentials(endpoint, initial.connectionId).then((next) => {
            if (!next) {
                throw new GithubError(401);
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
