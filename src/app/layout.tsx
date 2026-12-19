import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  Bebas_Neue,
  Inter,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
} from "next/font/google";
import "./globals.css";
import { TabiConciergeShell } from "@/components/ai/TabiConciergeShell";
import { SavedStaysProvider } from "@/context/SavedStaysContext";
import { SavedStaysDrawer } from "@/components/stays/SavedStaysDrawer";
import { CompareStaysProvider } from "@/context/CompareStaysContext";
import { AuthProvider } from "@/context/AuthContext";
import { AuthModal } from "@/components/auth/AuthModal";
import { CompareStaysUI } from "@/components/stays/CompareStaysUI";
import { TabiFooter } from "@/components/layout/TabiFooter";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

const bebasNeue = Bebas_Neue({
  variable: "--font-bebas",
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Tabi — Timeless Travel Discovery",
  description:
    "AI-first editorial travel marketplace. Discover curated destinations, stays, and effortless multi-city journeys.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading x-nonce forces per-request dynamic rendering so Next.js injects the matching CSP nonce onto scripts
  await headers();
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plusJakartaSans.variable} ${bebasNeue.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#FAF8F5] text-[#111827]">
        <AuthProvider>
          <SavedStaysProvider>
            <CompareStaysProvider>
              {children}
              <TabiFooter />
              <SavedStaysDrawer />
              <CompareStaysUI />
              <AuthModal />
              <TabiConciergeShell />
            </CompareStaysProvider>
          </SavedStaysProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
