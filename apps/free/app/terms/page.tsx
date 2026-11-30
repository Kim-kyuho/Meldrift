import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/features/legal/LegalPage";

export const metadata: Metadata = {
    title: "Terms of Service | Meldrift",
    description: "Terms for using Meldrift Free, Meldrift Plus, and connected features.",
};

export default function TermsPage() {
    return (
        <LegalPage title="Terms of Service" intro="These terms apply when you use Meldrift, a canvas for arranging memos and other cards into Markdown documents.">
            <section>
                <h2>Your account</h2>
                <p>
                    You can use Meldrift Free without a Meldrift account. Some Plus features require an account and approval.
                    Keep your sign-in credentials private, and contact us if you believe someone is using your account without permission.
                </p>
            </section>
            <section>
                <h2>Your content</h2>
                <p>
                    You keep ownership of the content you bring to Meldrift. You allow Meldrift to process, store, and display it as
                    needed to provide the features you choose, such as syncing, sharing, or exporting a board. Only upload or share
                    content you have permission to use. Check your board permissions and invitation links before sharing.
                </p>
            </section>
            <section>
                <h2>Acceptable use</h2>
                <ul>
                    <li>Do not access accounts, boards, or files without permission.</li>
                    <li>Do not distribute malware, interfere with the service, or abuse its sharing or collaboration features.</li>
                    <li>Do not use Meldrift to violate the law or the rights of others.</li>
                </ul>
                <p className="mt-3">We may restrict access if necessary to protect users or the service from abuse, or to comply with the law.</p>
            </section>
            <section>
                <h2>Google Drive and AI</h2>
                <p>
                    Drive features use the Google account you authorize and are also subject to applicable Google terms. Only
                    connect accounts and work with files you are allowed to use. Review your changes before saving to Drive or moving
                    a file to Trash.
                </p>
                <p>
                    The AI assistant can produce incorrect or incomplete results. Review its suggestions before using them or applying
                    changes to a board. The <Link href="/privacy">Privacy Policy</Link> explains what data is processed by these features.
                </p>
            </section>
            <section>
                <h2>Backups and availability</h2>
                <p>
                    Keep your own copies of important work. Clearing browser storage can remove local boards and unsynced changes.
                    A network or service interruption can prevent cloud saves. Features may change or become unavailable, and Meldrift
                    does not guarantee uninterrupted service or recovery of unsaved work. Nothing in these terms limits rights that
                    cannot be waived under applicable law.
                </p>
            </section>
            <section>
                <h2>Changes and contact</h2>
                <p>
                    We may update these terms as the service changes. The date at the top shows when this page was last updated.
                    For questions about these terms, email <a href="mailto:kgh9002@icloud.com">kgh9002@icloud.com</a>.
                </p>
            </section>
        </LegalPage>
    );
}
