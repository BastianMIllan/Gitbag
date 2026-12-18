// Devs a visitor chose to hide live in this cookie as GitHub user ids joined by dots.
// Shared by the server (to leave them out of lists) and the browser (to change the list).
export const HIDDEN_COOKIE = "hidden_devs";
export const MAX_HIDDEN = 200;

export function parseHidden(value: string | null | undefined): string[] {
  if (!value) return [];
  let raw = value;
  try {
    raw = decodeURIComponent(value);
  } catch {
    /* keep as is */
  }
  return [...new Set(raw.split(".").filter((x) => /^\d{1,20}$/.test(x)))].slice(-MAX_HIDDEN);
}
