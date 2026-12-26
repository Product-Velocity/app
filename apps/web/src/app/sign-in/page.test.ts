import { beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn();
let email: string | null = null;
let lately = true;
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: email ? { email } : null } }) } }) }));
vi.mock("@/components/auth-shell", () => ({ AuthShell: () => null }));
vi.mock("@/components/auth-providers", () => ({ AuthProviders: () => null }));
vi.mock("@/components/passkey-sign-in", () => ({ PasskeySignIn: () => null }));
vi.mock("./sign-in-form", () => ({ PasswordForm: () => null }));

vi.mock("@/lib/auth/recent-sign-in", () => ({ signedInLately: async () => lately }));

import SignInPage from "./page";

describe("/sign-in is a clean sign-in that the demo session never takes over", () => {
  beforeEach(() => {
    redirect.mockReset();
    process.env.DEMO_VIEWER_EMAIL = "demo@example.test";
  });
  const open = () => SignInPage({ searchParams: Promise.resolve({}) });

  it("lets a person sign in while the shared demo session is still in the browser", async () => {
    email = "Demo@Example.test";
    await open();
    expect(redirect).not.toHaveBeenCalled();
  });
  it("sends a real signed-in session on to the app", async () => {
    email = "person@example.test";
    await open();
    expect(redirect).toHaveBeenCalledWith("/app");
  });
  it("shows the form to somebody signed in only when a change needs a recent sign-in and theirs is old", async () => {
    email = "person@example.test";
    const again = () => SignInPage({ searchParams: Promise.resolve({ again: "1", next: "/settings/members" }) });
    lately = false;
    await again();
    expect(redirect).not.toHaveBeenCalled();
    lately = true;
    await again();
    expect(redirect).toHaveBeenCalledWith("/settings/members");
  });
  it("shows the form when nobody is signed in", async () => {
    email = null;
    await open();
    expect(redirect).not.toHaveBeenCalled();
  });
});
