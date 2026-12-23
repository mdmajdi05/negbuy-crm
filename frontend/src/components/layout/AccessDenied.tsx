"use client";

import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

export function AccessDenied({
  title = "Access denied",
  description = "You do not have permission to view this page. Contact your administrator if you believe this is an error.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div
      role="alert"
      className="mx-auto my-12 flex max-w-lg flex-col items-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
        <ShieldAlert className="h-7 w-7" />
      </div>
      <h1 className="mt-5 text-xl font-bold text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">{description}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/">
          <Button variant="primary">Back to Module Catalog</Button>
        </Link>
        <Link href="/profile">
          <Button variant="outline">View Profile</Button>
        </Link>
      </div>
    </div>
  );
}
