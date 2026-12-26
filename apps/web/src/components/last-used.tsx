"use client";

import { useEffect, useState } from "react";
import { StatusPill } from "@/components/status-pill";
import { lastMethod, type SignInMethod } from "@/lib/auth/device-memory";

/** "Last used", the shared green pill, on the top edge of the sign-in button this browser used before. Empty until the page has loaded: only the browser knows. */
export function LastUsed({ method }: { method: SignInMethod }) {
  const [show, setShow] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setShow(lastMethod() === method); }, [method]);
  return show ? <StatusPill value="Last used" tone="good" className="last-used" /> : null;
}
