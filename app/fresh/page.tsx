import { permanentRedirect } from "next/navigation";

/** Fresh became the "Just launched" tab of Hunt. */
export default function Fresh() {
  permanentRedirect("/hunt?view=launches");
}
