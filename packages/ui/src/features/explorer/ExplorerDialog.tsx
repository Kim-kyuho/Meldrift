import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function ExplorerDialog({ title, onClose, children, wide = false }: {
    title: string;
    onClose: () => void;
    children: ReactNode;
    wide?: boolean;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const current = dialog.current;
        current?.showModal();
        return () => current?.close();
    }, []);

    return (
        <dialog
            ref={dialog}
            aria-label={title}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            className={`m-auto max-h-[90dvh] ${wide ? "w-[min(72rem,calc(100%-2rem))]" : "w-[min(42rem,calc(100%-2rem))]"} overflow-auto rounded-lg border border-neutral-200 bg-white text-neutral-900 shadow-xl backdrop:bg-neutral-950/35`}
        >
            <div className="flex min-w-0 items-center justify-between gap-3 border-b border-neutral-200 px-4 py-2.5">
                <h2 className="truncate text-sm font-semibold" title={title}>{title}</h2>
                <button type="button" aria-label="Close" title="Close" onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded hover:bg-neutral-100">
                    <X aria-hidden="true" className="size-4" />
                </button>
            </div>
            {children}
        </dialog>
    );
}
