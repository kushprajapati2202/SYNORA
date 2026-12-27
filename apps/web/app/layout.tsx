import type { Metadata } from "next";
import { NavProgress } from "@/components/nav-progress";
import "./globals.css";

export const metadata: Metadata = {
  title: "SYNORA · DevMemory",
  description: "Shared, permission-aware project intelligence for AI-powered software teams.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans text-[13px] leading-relaxed">
        <NavProgress />
        {children}
      </body>
    </html>
  );
}
