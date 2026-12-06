import GithubExplorer from "@meldrift/ui/GithubExplorer";
import { persistentGithubEnabled } from "@meldrift/github-auth/server";

export default function GithubPage() {
    return <GithubExplorer homeHref="./" appSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
        sessionEndpoint={persistentGithubEnabled() ? "/api/github/session" : undefined} />;
}
