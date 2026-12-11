import type { Metadata, Viewport } from "next";
import { Inter, Libre_Franklin, Playfair_Display, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { SITE_NAME } from "@/lib/site";

// Fonts are downloaded at build time and served from this site, so pages do not wait on a third party.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-grotesk", display: "swap" });
const playfair = Playfair_Display({ subsets: ["latin"], weight: ["700"], variable: "--font-playfair", display: "swap" });
const franklin = Libre_Franklin({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-franklin", display: "swap" });

export const metadata: Metadata = {
  title: SITE_NAME,
  description: "Every book I have read, and the ones waiting.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable} ${playfair.variable} ${franklin.variable}`}>
      <body>{children}</body>
    </html>
  );
}
