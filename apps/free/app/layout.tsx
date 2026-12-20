import type { Metadata } from "next";
import FreeAnalytics from "@/features/analytics/FreeAnalytics";

import "./globals.css";

export const metadata: Metadata = {
    title: "Meldrift",
    description: "Meld your Drifting ideas into clarity. Write and manage Markdown on a canvas with memos, images, tables, and diagrams — plus an optional GitHub-only add-on to inspect relationships between parts of your code.",
    icons: {
        apple: "/apple-touch-icon.png?v=4",
    },
    verification: {
        google: "dpSt4TpSHhlxO_UeP3ICnviXTVueVG-wwTtg_xQ4CyU",
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html
            lang="en"
            className="h-full antialiased"
        >
            <body className="min-h-full flex flex-col">
                {children}
                <FreeAnalytics />
            </body>
        </html>
    );
}
