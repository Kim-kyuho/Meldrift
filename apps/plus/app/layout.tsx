import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";

import "./globals.css";

export const metadata: Metadata = {
    title: "Meldrift+",
    description: "Meld your Drifting ideas into clarity. Write and manage Markdown on a canvas with memos, images, tables, and diagrams — plus an optional GitHub-only add-on to inspect relationships between parts of your code.",
    icons: {
        icon: "/favicon.ico?v=4",
        apple: "/apple-touch-icon.png?v=4",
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
                <Analytics />
            </body>
        </html>
    );
}
