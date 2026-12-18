import { githubRepoChoices } from "@/lib/enrich";

// The Launch form's repo picker: GET ?login=name → { repos: [...] }, or { repos: null } when GitHub can't be reached.
export async function GET(req: Request) {
  const login = (new URL(req.url).searchParams.get("login") ?? "").slice(0, 39);
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) return Response.json({ repos: [] });
  const repos = await githubRepoChoices(login);
  return Response.json({ repos }, { headers: { "Cache-Control": repos ? "public, max-age=600" : "no-store" } });
}
