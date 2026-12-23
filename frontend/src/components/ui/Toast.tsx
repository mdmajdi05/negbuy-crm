"use client";

import { AlertCircle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { dismissToast, type ToastVariant } from "@/store/uiSlice";

const variantStyles: Record<ToastVariant, string> = {
  success: "border-green-300 bg-green-50 text-green-950",
  error: "border-red-300 bg-red-50 text-red-950",
  warning: "border-amber-300 bg-amber-50 text-amber-950",
  info: "border-blue-300 bg-blue-50 text-blue-950",
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === "success") return <CheckCircle2 className="h-5 w-5 text-green-700 shrink-0" />;
  if (variant === "error") return <XCircle className="h-5 w-5 text-red-700 shrink-0" />;
  if (variant === "warning") return <AlertCircle className="h-5 w-5 text-amber-700 shrink-0" />;
  return <Info className="h-5 w-5 text-blue-700 shrink-0" />;
}

export function ToastContainer() {
  const toasts = useAppSelector((state) => state.ui.toasts);
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (toasts.length === 0) return;
    const latest = toasts[0];
    if (!latest) return;
    const timer = setTimeout(() => {
      dispatch(dismissToast(latest.id));
    }, 5000);
    return () => clearTimeout(timer);
  }, [toasts, dispatch]);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`flex items-start gap-3 rounded-xl border p-4 shadow-lg ${variantStyles[toast.variant]}`}
        >
          <ToastIcon variant={toast.variant} />
          <div className="flex-1 text-sm">
            <p className="font-semibold">{toast.title}</p>
            {toast.description && <p className="mt-0.5 text-xs opacity-90">{toast.description}</p>}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dispatch(dismissToast(toast.id))}
            className="rounded p-1 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
