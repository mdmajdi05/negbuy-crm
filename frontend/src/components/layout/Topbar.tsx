"use client";

import { LogOut, Menu, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useLogoutMutation } from "@/features/auth/authApi";
import { useToast } from "@/lib/useToast";
import { baseApi } from "@/store/baseApi";
import { useAppDispatch } from "@/store/hooks";
import { toggleSidebarOpen } from "@/store/uiSlice";
import type { Me } from "@/types/api";
import { ModuleSwitcher } from "./ModuleSwitcher";

export function Topbar({ me }: { me?: Me }) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const toast = useToast();
  const [logout, { isLoading }] = useLogoutMutation();

  const handleLogout = async () => {
    try {
      await logout().unwrap();
    } catch {
      // Clear client state even if backend cookie was already expired
    } finally {
      dispatch(baseApi.util.resetApiState());
      toast.info("Signed out", "Your session has ended.");
      router.replace("/login");
    }
  };

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => dispatch(toggleSidebarOpen())}
          aria-label="Open navigation menu"
          className="rounded-lg border border-slate-300 p-2 text-slate-700 hover:bg-slate-100 lg:hidden cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>
        <ModuleSwitcher me={me} />
      </div>

      <div className="flex items-center gap-3">
        {me && (
          <div className="hidden items-center gap-2 sm:flex">
            <Badge variant="neutral">{me.role.replace("_", " ")}</Badge>
            <Link
              href="/profile"
              className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <User className="h-4 w-4 text-slate-500" />
              <span className="max-w-36 truncate">{me.name}</span>
            </Link>
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={handleLogout}
          loading={isLoading}
          aria-label="Sign out"
        >
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Sign out</span>
        </Button>
      </div>
    </header>
  );
}
