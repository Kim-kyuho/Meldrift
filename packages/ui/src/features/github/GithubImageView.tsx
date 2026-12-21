import { useEffect, useRef, useState } from "react";
import { imageBytesToBlob } from "@meldrift/board-data/image-file";
import { baseName } from "./github-paths";
import GithubFileHeader from "./GithubFileHeader";

/** 이미지 파일을 보여 준다. 고칠 수는 없다. 파일을 바꾸면 key로 새로 그린다. */
export default function GithubImageView({ path, mimeType, data, locked, sidebarHidden, onShowSidebar }: {
    path: string;
    mimeType: string;
    data: Uint8Array;
    locked: boolean;
    sidebarHidden: boolean;
    onShowSidebar: () => void;
}) {
    const image = useRef<HTMLImageElement>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const element = image.current;
        if (!element) {
            return;
        }
        const url = URL.createObjectURL(imageBytesToBlob(data, mimeType));
        element.src = url;
        return () => URL.revokeObjectURL(url);
    }, [data, mimeType]);

    return (
        <div className="flex min-w-0 flex-1 flex-col bg-white contain-[layout]" inert={locked}>
            <GithubFileHeader path={path} sidebarHidden={sidebarHidden} onShowSidebar={onShowSidebar} />
            <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-neutral-50 p-4">
                {failed && <p role="alert" className="text-sm text-rose-700">The image could not be shown.</p>}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    ref={image}
                    alt={baseName(path)}
                    hidden={failed}
                    onError={() => setFailed(true)}
                    className="max-h-full max-w-full object-contain"
                />
            </div>
        </div>
    );
}
