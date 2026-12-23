import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { ApiError } from "@/types/api";

export function applyBackendFormErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): string {
  const apiErr = error as ApiError | undefined;
  const details = apiErr?.details;
  if (details && typeof details === "object" && !Array.isArray(details)) {
    for (const [field, message] of Object.entries(details)) {
      const text = Array.isArray(message) ? message[0] : typeof message === "string" ? message : null;
      if (text) {
        setError(field as Path<T>, { type: "server", message: text });
      }
    }
  }
  return apiErr?.message ?? "Request failed";
}
