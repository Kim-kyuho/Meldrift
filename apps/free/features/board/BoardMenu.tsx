"use client";

import Image from "next/image";
import Link from "next/link";
import SharedBoardMenu, { boardMenuItemClass, type BoardMenuProps } from "@meldrift/ui/BoardMenu";

export default function BoardMenu({ showExplorer, showGithub, ...props }: Omit<BoardMenuProps, "brand"> & {
    showExplorer?: boolean;
    showGithub?: boolean;
}) {
    const connections = showExplorer || showGithub ? (
        <>
            {showExplorer && (
                <Link href="/explorer" title="Connect Google Drive" className={`ui-button-menu ${boardMenuItemClass}`}>
                    <span aria-hidden="true" className="google-drive-mark size-4 shrink-0" />
                    Google Drive
                </Link>
            )}
            {showGithub && (
                <Link href="/github" title="Connect GitHub" className={`ui-button-menu ${boardMenuItemClass}`}>
                    <span aria-hidden="true" className="github-mark size-4 shrink-0" />
                    GitHub
                </Link>
            )}
        </>
    ) : undefined;

    return (
        <SharedBoardMenu
            {...props}
            connections={connections}
            brand={
                <Link href="/" aria-label="Meldrift home"
                    className="flex items-center gap-1.5 transition duration-300 hover:opacity-75 active:scale-[0.98]"
                    style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }}>
                    <Image src="/meldrift-mascot.png" alt="" width={256} height={256} priority className="size-7 shrink-0" />
                    <Image src="/meldrift-wordmark.png" alt="meldrift" width={512} height={127} priority className="h-auto w-21 sm:w-24" />
                </Link>
            }
        />
    );
}
