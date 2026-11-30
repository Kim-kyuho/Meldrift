import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BookOpen, ExternalLink, Mail } from "lucide-react";

export const metadata: Metadata = {
    title: "About Meldrift",
    description: "Meldrift is a canvas-based Markdown compiler with optional Google Drive access.",
    alternates: { canonical: "https://meldrift.com/about" },
};

const contactLink = "flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-neutral-100";
const policyLink = "inline-flex min-h-8 items-center rounded-md px-1.5 py-1 text-sky-800 hover:bg-sky-50";

export default function AboutPage() {
    return (
        <div className="min-h-dvh bg-white text-neutral-900">
            <header className="border-b border-neutral-200">
                <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
                    <Link href="/" aria-label="Meldrift home" className="inline-flex shrink-0 items-center gap-2 rounded-md font-semibold">
                        <Image src="/meldrift-mascot.png" width={32} height={32} alt="" />
                        Meldrift
                    </Link>
                    <Link href="/" className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 px-2.5 py-1.5 text-sm font-medium text-sky-800 hover:bg-sky-50">
                        Open Meldrift
                        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                    </Link>
                </div>
            </header>
            <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
                <h1 className="text-3xl font-bold sm:text-4xl">Meldrift</h1>
                <p className="mt-5 text-base leading-7 text-neutral-700">
                    Meldrift is a canvas-based Markdown compiler. Arrange memos, images, tables, and Mermaid diagrams on a board
                    and compile them into a single Markdown document. The Free board works without an account and saves its data
                    in your browser.
                </p>
                <section className="mt-8 space-y-3 text-sm leading-7 text-neutral-700" aria-labelledby="drive-access">
                    <h2 id="drive-access" className="text-lg font-bold text-neutral-900">Google Drive access</h2>
                    <p>
                        Google Drive is optional. Connecting it lets you create, open, rename, and edit Markdown documents in a
                        Meldrift folder in your own Drive, or move a document you select to Drive Trash.
                    </p>
                    <p>
                        Meldrift requests the <code>drive.file</code> permission so it can read and save the files used by Drive
                        Explorer, including associated images and canvas files. It does not request access to your entire Drive.
                        Files are saved when you choose to save, and you can disconnect Drive from Meldrift.
                    </p>
                </section>
                <section className="mt-8" aria-labelledby="contact">
                    <h2 id="contact" className="mb-2 text-lg font-bold">Contact</h2>
                    <div className="space-y-3 text-sm">
                        <a href="mailto:kgh9002@icloud.com" className={contactLink}>
                            <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-sky-600" />
                            <span className="min-w-0 break-words"><strong>Email:</strong> kgh9002@icloud.com</span>
                        </a>
                        <a href="https://github.com/Kim-kyuho/" target="_blank" rel="noreferrer noopener" className={contactLink}>
                            <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-700" />
                            <span className="min-w-0 break-words"><strong>GitHub:</strong> github.com/Kim-kyuho</span>
                        </a>
                        <a href="https://kyulog.vercel.app" target="_blank" rel="noreferrer noopener" className={contactLink}>
                            <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0 text-pink-500" />
                            <span className="min-w-0 break-words"><strong>Blog:</strong> kyulog.vercel.app</span>
                        </a>
                    </div>
                </section>
                <nav aria-label="Legal" className="mt-4 flex flex-wrap justify-end gap-x-3 gap-y-1 border-t border-neutral-200 pt-2 text-xs font-medium">
                    <Link href="/privacy" target="_blank" rel="noopener noreferrer" className={policyLink}>Privacy Policy</Link>
                    <Link href="/terms" target="_blank" rel="noopener noreferrer" className={policyLink}>Terms of Service</Link>
                </nav>
            </main>
        </div>
    );
}
