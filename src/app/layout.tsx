import type { Metadata, Viewport } from "next";
import "./globals.css";
import PWARegister from "./pwa-register";
import AppUpdater from "@/components/common/AppUpdater";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";
import { NetworkProvider } from "@/providers/NetworkProvider";
import { AppEventBusProvider } from "@/contexts/AppEventBusContext";

import { Toaster } from "sonner";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "QC Manager",
  description: "Secure leave tracking system for office staff",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "QC Manager",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className="h-full antialiased">
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/theme-init.js" />
      </head>
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-theme-page-bg text-theme-text-primary">
        <PWARegister />
        <AppUpdater />
        <NetworkProvider>
          <AppEventBusProvider>
            {children}
          </AppEventBusProvider>
        </NetworkProvider>
        <Toaster position="bottom-right" richColors theme="dark" closeButton />
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
