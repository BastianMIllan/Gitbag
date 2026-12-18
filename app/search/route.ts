import { NextResponse, type NextRequest } from "next/server";
import { githubByLogin } from "@/lib/enrich";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().replace(/^@/, "").replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").split("/")[0];
  if (/^\d+$/.test(q)) return NextResponse.redirect(new URL(`/dev/${q}`, req.url));
  const user = await githubByLogin(q);
  if (!user) return NextResponse.redirect(new URL(`/find?notfound=${encodeURIComponent(q)}`, req.url));
  return NextResponse.redirect(new URL(`/dev/${user.id}`, req.url));
}
