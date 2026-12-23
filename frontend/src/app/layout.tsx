import type { Metadata } from "next";
import { headers } from "next/headers";
import { ToastContainer } from "@/components/ui/Toast";
import { StoreProvider } from "@/store/StoreProvider";
import "./globals.css";

const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "ERP";

export const metadata: Metadata = {
  title: `${appName} — HRMS · CMS · CRM`,
  description: "Modular enterprise workspace for CRM, CMS, and HRMS.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") ?? undefined;

  return (
    <html lang="en" data-nonce={nonce}>
      <body className="font-sans antialiased bg-slate-50 text-slate-900">
        <StoreProvider>
          {children}
          <ToastContainer />
        </StoreProvider>
      </body>
    </html>
  );
}
