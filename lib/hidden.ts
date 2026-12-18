import { cache } from "react";
import { cookies } from "next/headers";
import { HIDDEN_COOKIE, parseHidden } from "./hidden-ids";

/**
 * GitHub ids of the devs this visitor hid. Reading the cookie keeps the page per-visitor.
 * Read once per request (React cache): later callers, like the side column rendering after the page
 * has handed a slow build to after(), reuse it instead of touching cookies() again, which Next forbids.
 */
export const hiddenDevIds = cache(async (): Promise<string[]> => parseHidden((await cookies()).get(HIDDEN_COOKIE)?.value));
