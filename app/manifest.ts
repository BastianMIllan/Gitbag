import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GitBag",
    short_name: "GitBag",
    description: "Real-time tracking of GitHub developer fee claims on Solana",
    start_url: "/",
    display: "standalone",
    background_color: "#0d1117",
    theme_color: "#010409",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
