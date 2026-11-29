import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/layout/Header";
import { QueryProvider } from "@/components/providers/QueryProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "BreatheTrace — Civic Air Evidence Engine",
  description:
    "Verifiable, neutral, authority-ready air quality evidence packs for schools, resident associations, NGOs, and communities.",
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        <QueryProvider>
          <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-6 sm:px-6">
            <Header />
            <main id="main-content" className="flex-1">
              {children}
            </main>
            <footer className="mt-12 border-t border-border pt-4 text-xs text-muted-foreground">
              BreatheTrace provides informational environmental evidence to support—not replace—official
              monitoring. Not medical or legal advice.
            </footer>
          </div>
        </QueryProvider>
      </body>
    </html>
  );
}
