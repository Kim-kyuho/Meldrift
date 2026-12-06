import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

export default function LegalPage({ title, intro, children }: {
    title: "Privacy Policy" | "Terms of Service";
    intro: string;
    children: ReactNode;
}) {
    const isPrivacy = title === "Privacy Policy";

    return (
        <div className="min-h-dvh bg-white text-neutral-900">
            <header className="border-b border-neutral-200">
                <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
                    <Link href="/" aria-label="Meldrift home" className="inline-flex shrink-0 items-center gap-2 rounded-md font-semibold">
                        <Image src="/meldrift-mascot.png" width={32} height={32} alt="" />
                        Meldrift
                    </Link>
                    <nav aria-label="Legal" className="min-w-0 text-right text-sm font-medium text-sky-800">
                        <Link href={isPrivacy ? "/terms" : "/privacy"} className="underline decoration-sky-300 underline-offset-4 hover:decoration-current">
                            {isPrivacy ? "Terms of Service" : "Privacy Policy"}
                        </Link>
                    </nav>
                </div>
            </header>
            <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
                <article aria-labelledby="legal-title">
                    <h1 id="legal-title" className="text-3xl font-bold sm:text-4xl">{title}</h1>
                    <p className="mt-2 text-sm text-neutral-600">Last updated <time dateTime="2026-11-30">November 30, 2026</time></p>
                    <p className="mt-5 text-base leading-7 text-neutral-700">{intro}</p>
                    <div className="mt-8 space-y-7 text-sm leading-7 text-neutral-700 [&_a]:wrap-break-word [&_a]:font-medium [&_a]:text-sky-800 [&_a]:underline [&_a]:underline-offset-3 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-neutral-900 [&_li+li]:mt-1 [&_p+p]:mt-3 [&_ul]:ml-5 [&_ul]:list-disc">
                        {children}
                    </div>
                </article>
            </main>
        </div>
    );
}
