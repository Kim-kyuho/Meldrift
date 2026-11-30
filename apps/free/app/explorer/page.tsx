import DriveExplorer from "@meldrift/ui/DriveExplorer";
import { persistentDriveEnabled } from "@meldrift/drive-auth/server";

export default function ExplorerPage() {
    return <DriveExplorer homeHref="./" clientId={process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID}
        sessionEndpoint={persistentDriveEnabled() ? "/api/drive/session" : undefined} />;
}
