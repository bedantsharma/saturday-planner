import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Perfect Saturday Planner",
  description: "An agent that plans a realistic Saturday from your city, budget, time and mood.",
  // Place photos come from other sites; many refuse to show them when a referrer is sent.
  referrer: "no-referrer",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased font-sans">{children}</body>
    </html>
  );
}
