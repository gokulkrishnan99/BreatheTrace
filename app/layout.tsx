import type { Metadata } from "next";
import type { ReactNode } from "react";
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
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        <QueryProvider>
          <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-6 sm:px-6">
            <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div>
                <span className="text-xl font-bold tracking-tight">BreatheTrace</span>
                <p className="text-xs text-muted-foreground">
                  Civic Air Evidence Engine · Public, No Login
                </p>
              </div>
              <span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
                Attempt 1 Scaffold
              </span>
            </header>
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
