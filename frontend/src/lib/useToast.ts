"use client";

import { useCallback } from "react";
import { useAppDispatch } from "@/store/hooks";
import { addToast, type ToastVariant } from "@/store/uiSlice";

export function useToast() {
  const dispatch = useAppDispatch();

  const notify = useCallback(
    (variant: ToastVariant, title: string, description?: string) => {
      dispatch(addToast({ variant, title, description }));
    },
    [dispatch],
  );

  return {
    success: (title: string, description?: string) => notify("success", title, description),
    error: (title: string, description?: string) => notify("error", title, description),
    info: (title: string, description?: string) => notify("info", title, description),
    warning: (title: string, description?: string) => notify("warning", title, description),
  };
}
