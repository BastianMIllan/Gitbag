import { notFound } from "next/navigation";

// Checked here rather than in the page: the page's loading screen streams first, which would turn a 404 into a 200.
export default async function DevLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return children;
}
