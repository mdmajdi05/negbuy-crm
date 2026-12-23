import type { ReactNode } from "react";

type BadgeVariant = "neutral" | "success" | "danger" | "warning" | "info" | "solid-light";

const badgeStyles: Record<BadgeVariant, string> = {
  neutral: "bg-slate-100 text-slate-800 border-slate-200",
  success: "bg-green-100 text-green-900 border-green-300",
  danger: "bg-red-100 text-red-900 border-red-300",
  warning: "bg-amber-100 text-amber-900 border-amber-300",
  info: "bg-blue-100 text-blue-900 border-blue-300",
  "solid-light": "bg-white/20 text-white border-white/40",
};

export interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

export function Badge({ variant = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
