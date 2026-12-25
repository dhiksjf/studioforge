import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "StudioForge — GoldSrc MDL Converter for CS 1.6",
  description:
    "Convert FBX, OBJ, GLB, DAE and more into valid GoldSrc / Counter-Strike 1.6 MDL (IDST v10) models. ZIP-aware asset finder, bypass mode for huge models.",
  robots: { index: true, follow: true },
  openGraph: {
    title: "StudioForge — GoldSrc MDL Converter",
    description: "Turn 3D models into Counter-Strike 1.6 / Half-Life MDL files, right in your browser.",
    type: "website",
  },
};
export const viewport: Viewport = { themeColor: "#111215" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-[#111215] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
