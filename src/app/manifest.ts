import type { MetadataRoute } from "next";

// Served at /manifest.webmanifest; Next adds the <link rel="manifest"> tag.
// Only list what the app actually does: every URL here must resolve.
const sizes = [72, 96, 128, 144, 152, 192, 384, 512];

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "RecipeBook",
    short_name: "RecipeBook",
    description:
      "Plan your week of meals with AI, from your food preferences and nutrition goals",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f06f19",
    theme_color: "#f06f19",
    categories: ["food", "health", "lifestyle"],
    icons: [
      ...sizes.map((size) => ({
        src: `/icons/icon-${size}x${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "any" as const,
      })),
      // The art is full-bleed with the glyph inside the maskable safe zone,
      // so the same files work when Android crops them to a shape.
      ...[192, 512].map((size) => ({
        src: `/icons/icon-${size}x${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "maskable" as const,
      })),
    ],
  };
}
