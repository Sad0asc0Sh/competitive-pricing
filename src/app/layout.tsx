import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { isAuthEnabled } from "@/lib/auth";
import "@fontsource-variable/vazirmatn";
import "./globals.css";

export const metadata: Metadata = {
  title: "سامانه قیمت‌گذاری هوشمند",
  description: "اتوماسیون قیمت‌گذاری رقابتی بر اساس بازار ترب",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#5844dc",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-dvh bg-[#f6f7fb] text-slate-900 antialiased">
        <AppShell authEnabled={isAuthEnabled()}>{children}</AppShell>
      </body>
    </html>
  );
}
