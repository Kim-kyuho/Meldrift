import type { Metadata } from "next";
import LegalPage from "@/features/legal/LegalPage";

export const metadata: Metadata = {
    title: "Privacy Policy | Meldrift",
    description: "How Meldrift handles board content, account information, and data used by optional integrations.",
};

export default function PrivacyPage() {
    return (
        <LegalPage title="Privacy Policy" intro="This policy explains how the Meldrift project handles data in Meldrift Free, Meldrift Plus, and optional features such as Google Drive Explorer.">
            <section>
                <h2>Board content and accounts</h2>
                <p>
                    Meldrift Free does not require a Meldrift account. Its regular board is saved in browser storage on your device.
                    Exporting or importing a board works with the file you select. Optional cloud, AI, and sharing features use data
                    as described below.
                </p>
                <p>
                    Meldrift Plus uses your email address, a password hash, and account and session information to manage access.
                    A session cookie keeps you signed in. Plus stores synced board content, images, and access settings in Neon and may
                    also keep a local copy in browser storage. Cloudinary hosts board previews and some images from earlier versions.
                    Other people can access board content through the sharing permissions you set. A public board can be viewed by
                    people who can reach its address.
                </p>
            </section>
            <section>
                <h2>Google Drive</h2>
                <p>
                    When you choose to connect Google Drive, Google asks you to authorize the
                    {" "}<code>drive.file</code> permission. It gives Meldrift access to individual files it creates or that you authorize
                    it to access, not access to your entire Drive. Meldrift reads basic account information from Google Drive to
                    distinguish connected accounts and their drafts.
                </p>
                <p>
                    Meldrift uses authorized Drive data to list, open, create, rename, and save Markdown files and their associated
                    images and canvas files, and to move files or folders you select to Drive Trash. Your browser sends file requests directly
                    to Google. Access tokens are kept in browser memory while in use. Where automatic reconnection is enabled,
                    the server exchanges authorization codes and refreshes access tokens. The refresh token is held in an
                    encrypted browser cookie that is not accessible to JavaScript. Disconnecting clears the cookie in that browser.
                    Unsaved Drive drafts may remain in your browser so you can recover them later.
                </p>
                <p>
                    Meldrift does not sell Google Drive data or use it for advertising. Drive Explorer does not send Drive files to its
                    AI assistant or copy them to the Meldrift Plus database. Meldrift uses and transfers data obtained from Google APIs in
                    accordance with the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
                    including its Limited Use requirements.
                </p>
            </section>
            <section>
                <h2>AI and sharing</h2>
                <p>
                    When you send a message through the optional AI assistant, Meldrift passes the conversation and board context,
                    including card summaries, to Google Gemini to generate a response. Avoid sending private or sensitive information
                    through the assistant.
                </p>
                <p>
                    Live collaboration shares board content and activity with the people in the session. The service also processes
                    connection and session information needed to establish and manage live connections. Share invitation links only
                    with the people you intend to invite.
                </p>
            </section>
            <section>
                <h2>Analytics and service operations</h2>
                <p>
                    Meldrift uses <a href="https://vercel.com/docs/analytics/privacy-policy">Vercel Web Analytics</a> to understand site
                    usage, including page views and browser information. Hosting and service providers may process request or error data
                    to operate, secure, and troubleshoot the service.
                </p>
            </section>
            <section>
                <h2>Your controls and contact</h2>
                <ul>
                    <li>You can export your work and clear local copies or drafts through your browser settings. This does not delete server or Drive copies.</li>
                    <li>You can delete boards you own using the Plus board menu. Contact us for account or other data requests.</li>
                    <li>
                        You can disconnect Drive from Meldrift and revoke authorization in
                        {" "}<a href="https://myaccount.google.com/connections">your Google Account</a>. Disconnecting does not delete files
                        in Drive. Manage or restore those files in Google Drive.
                    </li>
                </ul>
                <p className="mt-3">
                    For privacy questions or requests to access, correct, or delete your data, email
                    {" "}<a href="mailto:kgh9002@icloud.com">kgh9002@icloud.com</a>. Do not include passwords, access tokens, or private board files
                    in your initial message.
                </p>
            </section>
        </LegalPage>
    );
}
