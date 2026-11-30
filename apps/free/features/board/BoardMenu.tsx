"use client";

import Image from "next/image";
import Link from "next/link";
import { Cloud } from "lucide-react";
import SharedBoardMenu, { type BoardMenuProps } from "@meldrift/ui/BoardMenu";

export default function BoardMenu({ showExplorer, ...props }: Omit<BoardMenuProps, "brand"> & { showExplorer?: boolean }) {
    return (
        <SharedBoardMenu
            {...props}
            authControls={showExplorer ? (
                <>
                    <Link href="/explorer" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
                        <Cloud aria-hidden="true" className="size-4" />
                        Connect Google Drive
                    </Link>
                    {props.authControls}
                </>
            ) : props.authControls}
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
