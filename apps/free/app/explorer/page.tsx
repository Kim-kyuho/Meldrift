import DriveExplorer from "@meldrift/ui/DriveExplorer";

export default function ExplorerPage() {
    return <DriveExplorer homeHref="./" localHref="./explorer/local" clientId={process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID} />;
}
