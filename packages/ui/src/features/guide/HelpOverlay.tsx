"use client";

import { useCallback, useState } from "react";
import { CircleHelp } from "lucide-react";
import PressableButton from "../../shared/PressableButton";
import type { BoardGuide } from "./board-guide";
import HelpCanvasMenu from "./HelpCanvasMenu";
import HelpModal from "./HelpModal";
import { useHelpShortcut } from "./useHelpShortcut";

type HelpOverlayProps = {
    guide: BoardGuide;
    autoOpen: boolean;
    launcherAllowed: boolean;
    belowAssistant: boolean;
    closeOverlays: () => void;
    onStartTutorial: () => void;
};

export default function HelpOverlay({
    guide,
    autoOpen,
    launcherAllowed,
    belowAssistant,
    closeOverlays,
    onStartTutorial,
}: HelpOverlayProps) {
    const [helpOpen, setHelpOpen] = useState(autoOpen);
    const [launcherOpen, setLauncherOpen] = useState(false);
    const openHelp = useCallback(() => {
        closeOverlays();
        setLauncherOpen(false);
        setHelpOpen(true);
    }, [closeOverlays]);
    useHelpShortcut({ onOpenHelp: openHelp });

    return (
        <>
            <PressableButton
                aria-label="Open help"
                title="Help"
                className={`fixed right-5 z-50000 bg-white/75 px-3 py-3 shadow-md ${belowAssistant ? "top-29" : "top-17"}`}
                onClick={openHelp}
            >
                <CircleHelp aria-hidden="true" className="h-5 w-5 text-neutral-900" />
            </PressableButton>
            {helpOpen && (
                <HelpModal
                    guide={guide}
                    onClose={() => {
                        setHelpOpen(false);
                        setLauncherOpen(true);
                    }}
                />
            )}
            {launcherOpen && !helpOpen && launcherAllowed && (
                <HelpCanvasMenu
                    onStartTutorial={() => {
                        setLauncherOpen(false);
                        closeOverlays();
                        onStartTutorial();
                    }}
                    onClose={() => setLauncherOpen(false)}
                />
            )}
        </>
    );
}
