import GithubExplorer from "@meldrift/ui/GithubExplorer";
import { persistentGithubEnabled } from "@meldrift/github-auth/server";

export default function GithubPage() {
    const basePath = process.env.PLUS_STANDALONE === "true" ? "" : "/plus";
    return <GithubExplorer homeHref="./" appSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
        sessionEndpoint={persistentGithubEnabled() ? `${basePath}/api/github/session` : undefined}
        codeAssetsPath={`${basePath}/code-engine`} />;
}
