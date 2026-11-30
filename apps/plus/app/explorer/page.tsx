import DriveExplorer from "@meldrift/ui/DriveExplorer";
import { persistentDriveEnabled } from "@meldrift/drive-auth/server";

export default function ExplorerPage() {
    const basePath = process.env.PLUS_STANDALONE === "true" ? "" : "/plus";
    return <DriveExplorer homeHref="./" clientId={process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID}
        sessionEndpoint={persistentDriveEnabled() ? `${basePath}/api/drive/session` : undefined} />;
}
