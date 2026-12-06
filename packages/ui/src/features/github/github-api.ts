const api = "https://api.github.com";
const pageSize = 100;
const maxReadRetryWaitSeconds = 10;

export type GithubUser = { id: number; login: string };

export type GithubRepository = {
    id: number;
    owner: string;
    name: string;
    fullName: string;
    defaultBranch: string;
};

export type GithubBranch = { name: string; commitSha: string; protected: boolean };

export type GithubHead = { commitSha: string; treeSha: string };

export type GithubTreeEntry = {
    path: string;
    type: "blob" | "tree" | "commit";
    mode: string;
    sha: string;
    size?: number;
};

export type GithubTree = { entries: GithubTreeEntry[]; truncated: boolean };

export type GithubFileAddition = { path: string; contents: Uint8Array };

export type GithubCommitInput = {
    repository: GithubRepository;
    branch: string;
    expectedHeadOid: string;
    headline: string;
    body: string;
    additions: GithubFileAddition[];
    deletions: string[];
};

type ApiRepository = { id: number; name: string; full_name: string; default_branch: string; owner: { login: string } };
type GraphqlError = { type?: string; message?: string };

function githubErrorMessage(status: number, retryAfter?: number) {
    switch (status) {
        case 401:
            return "GitHub access expired. Reconnect to continue.";
        case 403:
            return retryAfter
                ? `GitHub is limiting requests. Try again in ${retryAfter} seconds.`
                : "GitHub did not allow this operation. Check that the Meldrift app is installed on this repository.";
        case 404:
            return "The GitHub repository or file is missing or no longer accessible.";
        case 409:
            return "The branch changed on GitHub.";
        case 422:
            return "GitHub rejected the request.";
        case 429:
            return `GitHub is limiting requests. Try again in ${retryAfter ?? 60} seconds.`;
        default:
            return `GitHub request failed (${status}).`;
    }
}

export class GithubError extends Error {
    constructor(readonly status: number, readonly retryAfter?: number, message?: string) {
        super(message ?? githubErrorMessage(status, retryAfter));
    }
}

/** createCommitOnBranch가 거절한 커밋. stale이면 브랜치 head가 바뀐 것이다. */
export class GithubCommitError extends Error {
    constructor(readonly stale: boolean, message: string) {
        super(message);
    }
}

function retryAfterSeconds(response: Response) {
    const retryAfter = Number(response.headers.get("retry-after"));
    if (retryAfter > 0) {
        return retryAfter;
    }
    if (response.headers.get("x-ratelimit-remaining") === "0") {
        const reset = Number(response.headers.get("x-ratelimit-reset"));
        return reset > 0 ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : 60;
    }
    return undefined;
}

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

const repositoryPath = (repository: GithubRepository) => {
    return `${api}/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}`;
};

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function toRepository(repository: ApiRepository): GithubRepository {
    return {
        id: repository.id,
        owner: repository.owner.login,
        name: repository.name,
        fullName: repository.full_name,
        defaultBranch: repository.default_branch,
    };
}

function toBase64(bytes: Uint8Array) {
    let binary = "";
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
}

/** git이 blob에 매기는 sha. 커밋 전에 md의 sha를 알아 배치 파일에 적는다. */
export async function gitBlobSha(bytes: Uint8Array) {
    const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
    const object = new Uint8Array(header.byteLength + bytes.byteLength);
    object.set(header);
    object.set(bytes, header.byteLength);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", object));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createGithubClient(accessToken: () => Promise<string>) {
    async function request(url: string, init: RequestInit = {}, accept = "application/vnd.github+json"): Promise<Response> {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${await accessToken()}`);
        headers.set("Accept", accept);
        headers.set("X-GitHub-Api-Version", "2022-11-28");
        const response = await fetch(url, { ...init, headers, cache: "no-store", redirect: "error" });
        if (response.ok) {
            return response;
        }

        const retryAfter = response.status === 403 || response.status === 429 ? retryAfterSeconds(response) : undefined;
        const readRequest = !init.method || init.method === "GET";
        if (readRequest && retryAfter && retryAfter <= maxReadRetryWaitSeconds && !init.signal?.aborted) {
            await wait(retryAfter);
            return request(url, { ...init, signal: AbortSignal.timeout(30_000) }, accept);
        }
        throw new GithubError(response.status, retryAfter);
    }

    async function json<T>(url: string, init?: RequestInit): Promise<T> {
        return (await request(url, init)).json() as Promise<T>;
    }

    async function pages<T>(url: string, read: (page: unknown) => T[]) {
        const items: T[] = [];
        for (let page = 1; ; page += 1) {
            const separator = url.includes("?") ? "&" : "?";
            const batch = read(await json(`${url}${separator}per_page=${pageSize}&page=${page}`));
            items.push(...batch);
            if (batch.length < pageSize) {
                return items;
            }
        }
    }

    async function user(): Promise<GithubUser> {
        const result = await json<{ id: number; login: string }>(`${api}/user`);
        return { id: result.id, login: result.login };
    }

    async function repositories() {
        const installations = await pages(`${api}/user/installations`, (page) => {
            return (page as { installations: { id: number }[] }).installations;
        });
        const repositories = new Map<number, GithubRepository>();
        for (const installation of installations) {
            const items = await pages(`${api}/user/installations/${installation.id}/repositories`, (page) => {
                return (page as { repositories: ApiRepository[] }).repositories;
            });
            for (const item of items) {
                repositories.set(item.id, toRepository(item));
            }
        }
        return [...repositories.values()].sort((left, right) => left.fullName.localeCompare(right.fullName));
    }

    async function branches(repository: GithubRepository) {
        const items = await pages(`${repositoryPath(repository)}/branches`, (page) => {
            return page as { name: string; commit: { sha: string }; protected: boolean }[];
        });
        return items.map((branch) => ({ name: branch.name, commitSha: branch.commit.sha, protected: branch.protected }));
    }

    async function head(repository: GithubRepository, branch: string): Promise<GithubHead> {
        const result = await json<{ commit: { sha: string; commit: { tree: { sha: string } } } }>(
            `${repositoryPath(repository)}/branches/${encodePath(branch)}`,
        );
        return { commitSha: result.commit.sha, treeSha: result.commit.commit.tree.sha };
    }

    async function createBranch(repository: GithubRepository, name: string, commitSha: string) {
        await json(`${repositoryPath(repository)}/git/refs`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ref: `refs/heads/${name}`, sha: commitSha }),
        });
    }

    async function tree(repository: GithubRepository, treeSha: string, recursive: boolean): Promise<GithubTree> {
        const result = await json<{ tree: GithubTreeEntry[]; truncated: boolean }>(
            `${repositoryPath(repository)}/git/trees/${treeSha}${recursive ? "?recursive=1" : ""}`,
        );
        return { entries: result.tree, truncated: result.truncated };
    }

    async function blob(repository: GithubRepository, sha: string, maxBytes: number) {
        const response = await request(`${repositoryPath(repository)}/git/blobs/${sha}`, {}, "application/vnd.github.raw+json");
        if (Number(response.headers.get("Content-Length")) > maxBytes) {
            throw new Error("The GitHub file is too large to open.");
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > maxBytes) {
            throw new Error("The GitHub file is too large to open.");
        }
        return bytes;
    }

    async function commit(input: GithubCommitInput) {
        const query = `mutation ($input: CreateCommitOnBranchInput!) {
            createCommitOnBranch(input: $input) { commit { oid } }
        }`;
        const variables = {
            input: {
                branch: { repositoryNameWithOwner: input.repository.fullName, branchName: input.branch },
                expectedHeadOid: input.expectedHeadOid,
                message: input.body ? { headline: input.headline, body: input.body } : { headline: input.headline },
                fileChanges: {
                    additions: input.additions.map((file) => ({ path: file.path, contents: toBase64(file.contents) })),
                    deletions: input.deletions.map((path) => ({ path })),
                },
            },
        };
        const result = await json<{ data?: { createCommitOnBranch?: { commit?: { oid: string } } }; errors?: GraphqlError[] }>(
            `${api}/graphql`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query, variables }),
            },
        );

        const oid = result.data?.createCommitOnBranch?.commit?.oid;
        if (oid) {
            return oid;
        }
        const error = result.errors?.[0];
        throw new GithubCommitError(error?.type === "STALE_DATA", error?.message ?? "GitHub did not create the commit.");
    }

    return { user, repositories, branches, head, createBranch, tree, blob, commit };
}

export type GithubClient = ReturnType<typeof createGithubClient>;
