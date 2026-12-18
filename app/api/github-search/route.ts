import { githubUserSearch } from "@/lib/enrich";

// The Launch form's dev picker: GET ?q=name → { users: [{ login, id, avatar }] }.
// { users: null } means GitHub search is busy right now; the form then just takes what was typed.
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 60);
  const users = await githubUserSearch(q);
  return Response.json({ users }, { headers: { "Cache-Control": users ? "public, max-age=600" : "no-store" } });
}
