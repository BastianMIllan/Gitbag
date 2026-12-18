import { redirect } from "next/navigation";

// Launching opens soon; until then the Launch button shows a Coming soon note.
export default function Launch() {
  redirect("/");
}
