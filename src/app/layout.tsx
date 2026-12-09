import type { Metadata, Viewport } from "next";
import { Cal_Sans, DM_Sans } from "next/font/google";
import FoodBackground from "@/components/FoodBackground";
import MeshGradient from "@/components/MeshGradient";
import "./globals.css";

const calSans = Cal_Sans({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-cal-sans",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RecipeBook - Your AI Meal Planner",
  description:
    "A PWA that lets you enter your nutrition preferences and leverages AI to generate personalized recipes and week plans",
  // The manifest comes from src/app/manifest.ts (Next links it itself).
  // black-translucent lets the mesh run under the status bar in the installed
  // iOS app; pages and overlays pad their top by env(safe-area-inset-top).
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "RecipeBook",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
      {
        url: "/icons/apple-touch-icon-167x167.png",
        sizes: "167x167",
        type: "image/png",
      },
    ],
  },
  // appleWebApp already emits mobile-web-app-capable and the status bar
  // style; only the legacy Apple tag is missing from Next's output.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

// No maximumScale/userScalable: they block pinch zoom on Android (WCAG
// 1.4.4). Text inputs are 16px on mobile so iOS doesn't zoom on focus.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f06f19",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // Browser extensions (e.g. LanguageTool's data-lt-installed) add attributes
    // to <html> before React hydrates; this only silences that one element.
    <html
      lang="en"
      className={`${dmSans.variable} ${calSans.variable}`}
      suppressHydrationWarning
    >
      <body className={`${dmSans.className} antialiased`}>
        {/* Same matte mesh as the Recap, behind everything (the food shapes
            come after it in DOM order, so they stay on top). */}
        <div className="pointer-events-none fixed inset-0 z-0 opacity-45">
          <MeshGradient />
        </div>
        <FoodBackground />
        {children}
      </body>
    </html>
  );
}
