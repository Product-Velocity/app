import Link from "next/link";
import { PublicPage } from "@/components/public-page";
import { CONNECTOR_URL, TERMS_UPDATED } from "@/lib/public-contact";

export const metadata = {
  title: "Terms of service · Product Velocity",
  description: "Terms governing use of Product Velocity and its AI assistant connector: accounts, workspace content, AI guardrails, integrations, acceptable use and governing law.",
  alternates: { canonical: "/terms" },
};

/**
 * The public terms of service, required by connected-app directories (including Google Connected Console) and Google Auth branding verification.
 * Every statement matches what the product enforces in code and database rules today; formal legal review before commercial go-live is tracked in
 * docs/14-GO-LIVE-CHECKLIST.md. Change the text and TERMS_UPDATED together.
 */
export default function TermsPage() {
  return (
    <PublicPage
      title="Terms of service"
      intro={`Last updated ${TERMS_UPDATED}. These terms govern your access to and use of Product Velocity at productvelocity.app and its Model Context Protocol connector (${CONNECTOR_URL}).`}
    >
      <h2 id="who">Who these terms are with</h2>
      <p>Product Velocity provides a web platform for product management. When you create an account, join a workspace or connect an AI assistant to Product Velocity, you agree to these terms on behalf of yourself and, where you act for your employer or organisation, that organisation.</p>
      <p>Product Velocity is a business tool and is not offered to children or for personal household use. For questions about these terms, use the <Link href="/contact?subject=general">contact form</Link>.</p>

      <h2 id="accounts">Accounts and workspaces</h2>
      <ul>
        <li>Keep your sign-in credentials confidential and turn on two-factor authentication where your organisation expects it. You are responsible for activity under your account unless you tell us promptly of unauthorised use.</li>
        <li>Each workspace is isolated from other workspaces. Workspace administrators control who is invited, each member&rsquo;s role, which email domains belong to the workspace, which external tools are connected, and whether AI assistants are allowed.</li>
        <li>If your workspace lists an authorised company email domain, only list domains your organisation owns and controls.</li>
      </ul>

      <h2 id="content">Your workspace content</h2>
      <p>Your organisation keeps all rights to the initiatives, documents, files, company profile, alignment votes, decisions and other material entered into its workspace. You grant Product Velocity the limited right to host, store, back up, display and transmit that content solely to provide, secure and support the service according to your workspace settings.</p>
      <p>We do not sell personal data or workspace content, and we do not use workspace content to train AI models. How we handle personal data is set out in our <Link href="/privacy">Privacy policy</Link>.</p>

      <h2 id="ai">AI assistants and the connector</h2>
      <ul>
        <li>When you connect an AI assistant (such as Claude, Gemini or ChatGPT) to <code>{CONNECTOR_URL}</code>, you authorise Product Velocity to answer requests from that assistant under your own workspace role, in the workspaces you select on the consent screen.</li>
        <li>Information your assistant reads is sent to that assistant&rsquo;s provider as part of your conversation and is governed by your own agreement and privacy terms with that provider (such as Anthropic, Google or OpenAI), not by Product Velocity.</li>
        <li>Initiatives and documents created through an AI assistant are marked as AI drafts until a person accepts them, and changes to existing values require confirmation. You and your organisation remain responsible for reviewing AI drafts and for the decisions you make.</li>
        <li>No AI assistant or service account may hold approval rights, decide or move a decision gate, mark work ready for build, or set Stack Rank, Decision or Value. People decide; AI prepares.</li>
        <li>You or a workspace administrator can revoke an AI assistant connection at any time under <strong>Connect an AI assistant</strong> in the account menu.</li>
      </ul>

      <h2 id="integrations">Connected delivery tools</h2>
      <p>A workspace administrator may connect third-party services such as GitHub, Jira or Confluence. Those services are governed by your organisation&rsquo;s agreements with their providers. By turning a sync or publish action on, your organisation instructs Product Velocity to read from and write to the repositories, projects or spaces configured for that workspace. Commercial fields (value, confidence, customer names, decisions and their reasons, key results and outcomes) are kept in Product Velocity and are not synced as tracker fields.</p>

      <h2 id="acceptable-use">Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>attempt to read, probe or interfere with another workspace, another user&rsquo;s session, or the security and rate limits of the platform or its connector;</li>
        <li>use the platform or its email features to send unlawful, deceptive or unsolicited bulk messages, or invite alignment participants without a lawful basis under your organisation&rsquo;s policies;</li>
        <li>upload malware, unlawful content, or material you do not have the right to store and share; or</li>
        <li>misrepresent the identity or model of an automated client connecting to the platform.</li>
      </ul>
      <p>We may suspend an account, connection or workspace where needed to stop abuse, protect security or comply with the law, telling the workspace administrators where we reasonably can.</p>

      <h2 id="support-access">Support and platform administration</h2>
      <p>Product Velocity staff are not members of customer workspaces. A platform administrator can open a workspace only for a time-limited session (up to eight hours) to support you or improve the product. Every entry and exit is recorded in your workspace&rsquo;s audit log with the administrator&rsquo;s name and email, visible to workspace administrators, and can never approve gates, change members or roles, send tracker changes or read integration secrets.</p>

      <h2 id="liability">Availability, early access and liability</h2>
      <p>We run Product Velocity with reasonable care and skill, but while the platform is in early access it is provided &ldquo;as is&rdquo; and features may change, pause or be retired. Keep your own copies of critical documents and exports, and do not rely on the service as the sole archive of regulated records.</p>
      <p>To the fullest extent permitted by applicable law, Product Velocity is not liable for indirect, incidental, special or consequential loss, or loss of profits, revenue, goodwill or data arising from your use of the service or of third-party AI assistants and integrations. Where early access is provided free of charge, Product Velocity&rsquo;s total aggregate liability for claims arising out of or relating to the service is limited to one hundred euros (EUR 100), or the fees paid by your organisation for the service in the twelve months before the event giving rise to the claim if higher. Nothing in these terms excludes or limits liability that cannot be excluded or limited under applicable law, including liability for wilful misconduct or gross negligence.</p>

      <h2 id="ending">Ending use and deletion</h2>
      <p>You may stop using Product Velocity, revoke connected AI assistants or integrations, or ask a workspace administrator to remove your membership or delete your workspace at any time. How data is retained and deleted when a workspace ends is described in the <Link href="/privacy">Privacy policy</Link>.</p>

      <h2 id="changes">Changes and governing law</h2>
      <p>When we update these terms we change the date at the top, and for material changes we notify workspace administrators in advance where practicable. Continuing to use the service after an update takes effect means you accept the updated terms.</p>
      <p>These terms and any dispute arising out of or in connection with them are governed by the laws of the Netherlands, without regard to conflict-of-law rules. Unless mandatory law gives you the right to bring proceedings elsewhere, the competent courts in the Netherlands have exclusive jurisdiction.</p>
    </PublicPage>
  );
}
