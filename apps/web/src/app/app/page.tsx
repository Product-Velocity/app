import { redirect } from "next/navigation";
import { withUxPrefix } from "@/lib/account-path";
import { requestedUx, requireWorkspace } from "@/lib/session";
import { lastLocationFromMetadata } from "@/lib/user-prefs";

export const metadata = { title: "Product Velocity", robots: { index: false, follow: false } };

/**
 * The way into the app (issue #570). The public website lives at `/` for everyone, signed in or not; this is where signed-in people go:
 * back to the screen and saved view they were on in this account, and leadership viewers otherwise start on their portfolio-level view.
 * Opening `/v1` enters the preserved classic v1 UX at the same screen.
 */
export default async function OpenApp() {
  const ux = await requestedUx();
  const { active, user } = await requireWorkspace("/app");
  const last = lastLocationFromMetadata(user.user_metadata, active.tenantId);
  const dest = last ?? (active.role === "leadership" ? "/leadership" : "/portfolio");
  redirect(withUxPrefix(dest, ux));
}
