import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GitBag",
    short_name: "GitBag",
    description: "Live GitHub dev fee claims on pump.fun",
    start_url: "/",
    display: "standalone",
    background_color: "#0d1117",
    theme_color: "#010409",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
