import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BookOpen, ExternalLink, Mail } from "lucide-react";
import { tutorialEntryHref } from "@/features/board/board-entry";

export const metadata: Metadata = {
    title: "About Meldrift",
    description: "Meldrift is a spatial Markdown compiler. Organize Markdown on a canvas and compile it back into a single document, with optional Google Drive and GitHub integration, including a GitHub-only add-on to inspect relationships between parts of your code.",
    alternates: { canonical: "https://meldrift.com/about" },
};

const contactLink = "flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-neutral-100";
const policyLink = "inline-flex min-h-8 items-center rounded-md px-1.5 py-1 text-sky-800 hover:bg-sky-50";
const codeLanguages = [
    ["TypeScript / JavaScript", [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"], "TypeScript compiler"],
    ["Java", [".java"], "Tree-sitter"],
    ["C#", [".cs"], "Tree-sitter"],
    ["Python", [".py"], "Tree-sitter"],
] as const;

export default function AboutPage() {
    return (
        <div className="min-h-dvh bg-white text-neutral-900">
            <header className="border-b border-neutral-200">
                <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
                    <Link href={tutorialEntryHref} aria-label="Meldrift home" className="inline-flex shrink-0 items-center gap-2 rounded-md font-semibold">
                        <Image src="/meldrift-mascot.png" width={32} height={32} alt="" />
                        Meldrift
                    </Link>
                    <Link href={tutorialEntryHref} className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 px-2.5 py-1.5 text-sm font-medium text-sky-800 hover:bg-sky-50">
                        Open Meldrift
                        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                    </Link>
                </div>
            </header>
            <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
                <h1 className="text-3xl font-bold sm:text-4xl">Meldrift</h1>
                <div className="mt-5 space-y-3 text-base leading-7 text-neutral-700">
                    <p>Meldrift is a spatial Markdown compiler that brings structure to your Markdown workflow.</p>
                    <p>
                        Instead of working with a Markdown document as a single, continuous page, Meldrift lets you organize its
                        content across an interactive canvas. You can write, edit, rearrange, and review individual sections
                        independently while maintaining the structure of a unified Markdown document.
                    </p>
                </div>
                <Image
                    src="/about/meldrift-board.png"
                    width={1920}
                    height={1002}
                    sizes="(min-width: 768px) 704px, 100vw"
                    alt="A Meldrift board with memo, image, table, and diagram cards beside the compiled document in the Markdown Editor"
                    className="mt-8 h-auto w-full rounded-lg border border-neutral-200"
                />
                <section className="mt-8 space-y-3 text-sm leading-7 text-neutral-700" aria-labelledby="how-it-works">
                    <h2 id="how-it-works" className="text-lg font-bold text-neutral-900">How it works</h2>
                    <p>Meldrift transforms Markdown documents into spatial boards and compiles those boards back into Markdown.</p>
                    <ul className="list-disc space-y-2 pl-5">
                        <li>
                            <strong className="text-neutral-900">Spatial workspace.</strong> Open an existing Markdown document or start with an
                            empty canvas. Document sections are distributed across the canvas, allowing you to explore,
                            organize, and edit your content visually.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Four card types.</strong> Build your document using memo, image, table, and
                            Mermaid diagram cards. Memos define document sections, while associated images, tables, and
                            diagrams become part of those sections.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Flexible organization.</strong> Move and resize memos freely; their position on
                            the canvas does not change the document order. Images, tables, and diagrams belong to the memo
                            they are attached to.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Local storage and external integrations.</strong> Meldrift Free requires no
                            account and stores your work directly in your browser. You can also connect GitHub or Google
                            Drive to work with Markdown documents stored externally.
                        </li>
                    </ul>
                </section>
                <section className="mt-8 space-y-3 text-sm leading-7 text-neutral-700" aria-labelledby="canvas-to-markdown">
                    <h2 id="canvas-to-markdown" className="text-lg font-bold text-neutral-900">From canvas to Markdown</h2>
                    <p>Meldrift separates the way you organize your ideas from the way your final document is structured.</p>
                    <ul className="list-disc space-y-2 pl-5">
                        <li>
                            <strong className="text-neutral-900">Compilation.</strong> Each memo and its associated cards are compiled into a
                            document section. All sections are combined into a single Markdown document.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Document ordering.</strong> Sections follow the memo order rather than their
                            physical positions on the canvas. You can change the document sequence using Reorder Memos
                            without rearranging your workspace.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Bidirectional editing.</strong> Review and edit the compiled document section by
                            section in the Markdown Editor, then apply your changes back to the canvas.
                        </li>
                        <li>
                            <strong className="text-neutral-900">Download.</strong> Download your document as a ZIP archive containing the
                            Markdown file and its associated image assets.
                        </li>
                    </ul>
                </section>
                <section className="mt-8 space-y-3 text-sm leading-7 text-neutral-700" aria-labelledby="meldrift-code">
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Optional GitHub add-on</p>
                        <h2 id="meldrift-code" className="text-lg font-bold text-neutral-900">
                            Meldrift-code{" "}<span className="ml-1 text-xs font-semibold text-rose-700">beta</span>
                        </h2>
                    </div>
                    <p>
                        Meldrift-code is an optional add-on available only inside the GitHub connection. While Meldrift focuses
                        on Markdown documents, it lets you open supported source files from a connected repository to explore
                        function calls, references, and imports on a canvas alongside the code — and make quick edits and
                        commits when needed.
                    </p>
                    <p>
                        It does not affect local boards, Google Drive documents, or the core Markdown workflow. Code canvas
                        layouts stay in your browser and are not committed to the repository. Meldrift-code is in beta and
                        still under development.
                    </p>
                    <a href="/help/meldrift-code.png" className="block rounded-lg">
                        <Image
                            src="/help/meldrift-code.png"
                            width={4014}
                            height={2252}
                            sizes="(min-width: 768px) 704px, 100vw"
                            alt="Meldrift-code showing a GitHub file tree, a relationship canvas, and the corresponding source code"
                            className="h-auto w-full rounded-lg border border-neutral-200"
                        />
                    </a>
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left leading-6">
                            <thead className="bg-neutral-100 text-neutral-900">
                                <tr>
                                    <th scope="col" className="px-2 py-2 sm:px-3">Language</th>
                                    <th scope="col" className="px-2 py-2 sm:px-3">File extensions</th>
                                    <th scope="col" className="px-2 py-2 sm:px-3">Analysis</th>
                                </tr>
                            </thead>
                            <tbody>
                                {codeLanguages.map(([language, extensions, analyzer]) => (
                                    <tr key={language} className="border-b border-neutral-200">
                                        <th scope="row" className="px-2 py-2 align-top font-medium text-neutral-900 sm:px-3">{language}</th>
                                        <td className="px-2 py-2 align-top sm:px-3">
                                            {extensions.map((extension, index) => (
                                                <span key={extension}>{index > 0 && " "}<code>{extension}</code></span>
                                            ))}
                                        </td>
                                        <td className="px-2 py-2 align-top sm:px-3">{analyzer}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
                <section className="mt-8 space-y-3 text-sm leading-7 text-neutral-700" aria-labelledby="why-meldrift">
                    <h2 id="why-meldrift" className="text-lg font-bold text-neutral-900">Why Meldrift?</h2>
                    <p>
                        Traditional Markdown editors organize content linearly. Meldrift gives you the freedom to work
                        spatially while preserving the structure and portability of Markdown.
                    </p>
                    <p className="font-semibold text-neutral-900">Your workspace is a canvas. Your output is Markdown.</p>
                </section>
                <section className="mt-8" aria-labelledby="contact">
                    <h2 id="contact" className="mb-2 text-lg font-bold">Contact</h2>
                    <div className="space-y-3 text-sm">
                        <a href="mailto:kgh9002@icloud.com" className={contactLink}>
                            <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-sky-600" />
                            <span className="min-w-0 wrap-break-word"><strong>Email:</strong> kgh9002@icloud.com</span>
                        </a>
                        <a href="https://github.com/Kim-kyuho/" target="_blank" rel="noreferrer noopener" className={contactLink}>
                            <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-700" />
                            <span className="min-w-0 wrap-break-word"><strong>GitHub:</strong> github.com/Kim-kyuho</span>
                        </a>
                        <a href="https://kyulog.vercel.app" target="_blank" rel="noreferrer noopener" className={contactLink}>
                            <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0 text-pink-500" />
                            <span className="min-w-0 wrap-break-word"><strong>Blog:</strong> kyulog.vercel.app</span>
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
