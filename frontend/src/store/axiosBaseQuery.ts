import type { BaseQueryFn } from "@reduxjs/toolkit/query";
import axios, { type AxiosError, type AxiosRequestConfig } from "axios";
import type { ApiError, PageMeta } from "@/types/api";

export const http = axios.create({
  baseURL: "/api/v1",
  withCredentials: true,
  xsrfCookieName: "csrf_token",
  xsrfHeaderName: "X-CSRF-Token",
});

let refreshing: Promise<unknown> | null = null;

export type AxiosBaseQueryArgs = Pick<
  AxiosRequestConfig,
  "url" | "method" | "data" | "params" | "headers"
>;

export interface AxiosBaseQueryMeta {
  meta?: PageMeta;
}

export const axiosBaseQuery: BaseQueryFn<
  AxiosBaseQueryArgs,
  unknown,
  ApiError,
  unknown,
  AxiosBaseQueryMeta
> = async (args) => {
  try {
    const res = await http(args);
    return {
      data: res.data?.data ?? res.data,
      meta: res.data?.meta ? { meta: res.data.meta as PageMeta } : undefined,
    };
  } catch (e) {
    let err = e as AxiosError<{ error?: Partial<ApiError>; message?: string }>;
    if (err.response?.status === 401 && args.url === "/auth/me" && typeof window !== "undefined") {
      const nextPath = `${window.location.pathname}${window.location.search}`;
      const loginUrl =
        nextPath && nextPath !== "/login"
          ? `/login?next=${encodeURIComponent(nextPath)}`
          : "/login";
      window.location.assign(loginUrl);
    }

    if (err.response?.status === 401 && !args.url?.startsWith("/auth/")) {
      try {
        refreshing ??= http.post("/auth/refresh").finally(() => {
          refreshing = null;
        });
        await refreshing;
        const retry = await http(args);
        return {
          data: retry.data?.data ?? retry.data,
          meta: retry.data?.meta ? { meta: retry.data.meta as PageMeta } : undefined,
        };
      } catch (retryError) {
        err = retryError as AxiosError<{ error?: Partial<ApiError>; message?: string }>;
        if (err.response?.status === 401 && typeof window !== "undefined") {
          const nextPath = `${window.location.pathname}${window.location.search}`;
          const loginUrl =
            nextPath && nextPath !== "/login"
              ? `/login?next=${encodeURIComponent(nextPath)}`
              : "/login";
          window.location.assign(loginUrl);
        }
      }
    }

    return {
      error: {
        status: err.response?.status,
        code: err.response?.data?.error?.code ?? "NETWORK_ERROR",
        message:
          err.response?.data?.error?.message ??
          err.response?.data?.message ??
          err.message ??
          "Request failed",
        details: err.response?.data?.error?.details,
      },
    };
  }
};
