"use client";

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/States";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useAppSelector } from "@/store/hooks";
import type { ApiError } from "@/types/api";
import { AccessDenied } from "./AccessDenied";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function ProtectedShell({ children }: { children: ReactNode }) {
  const { data: me, isLoading, isError, error, refetch } = useGetMeQuery();
  const sidebarCollapsed = useAppSelector((s) => s.ui.sidebarCollapsed);

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-slate-50">
        <div className="hidden w-64 bg-slate-900 lg:block" />
        <div className="flex-1 p-6 space-y-6">
          <Skeleton className="h-12 w-full" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-36 w-full" />
          </div>
        </div>
      </div>
    );
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8">
        <AccessDenied />
      </div>
    );
  }

  if (isError && !me) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <ErrorState
          title="Could not load your workspace"
          message={apiError?.message ?? "Please check that the API server is running."}
          onRetry={refetch}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar me={me} />
      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64"
        }`}
      >
        <Topbar me={me} />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
