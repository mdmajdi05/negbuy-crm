import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "ERP";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-10">
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 text-lg font-bold text-white shadow-sm">
          {appName.slice(0, 2).toUpperCase()}
        </div>
        <h1 className="mt-3 text-xl font-bold text-slate-900">{appName} Portal</h1>
        <p className="text-sm text-slate-600">HRMS · CMS · CRM</p>
      </div>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {children}
      </div>
    </div>
  );
}
