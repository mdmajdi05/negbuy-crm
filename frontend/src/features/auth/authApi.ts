import { baseApi } from "@/store/baseApi";
import type { Me } from "@/types/api";

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse {
  user?: Me;
  requiresOtp?: boolean;
  requiresPasswordSetup?: boolean;
  email?: string;
}

export interface VerifyOtpPayload {
  email: string;
  otp: string;
  purpose?: "VERIFY_EMAIL" | "INVITE" | "RESET_PASSWORD";
}

export interface VerifyOtpResponse {
  verified: boolean;
  requiresPasswordSetup?: boolean;
  resetToken?: string;
  user?: Me;
}

export interface SetPasswordPayload {
  email?: string;
  token?: string;
  password: string;
}

export const authApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    getMe: b.query<Me, void>({
      query: () => ({ url: "/auth/me", method: "GET" }),
      providesTags: ["Me"],
    }),
    login: b.mutation<LoginResponse, LoginPayload>({
      query: (data) => ({ url: "/auth/login", method: "POST", data }),
      invalidatesTags: ["Me"],
    }),
    verifyOtp: b.mutation<VerifyOtpResponse, VerifyOtpPayload>({
      query: (data) => ({ url: "/auth/verify-otp", method: "POST", data }),
      invalidatesTags: ["Me"],
    }),
    resendOtp: b.mutation<{ message?: string }, { email: string; purpose?: string }>({
      query: (data) => ({ url: "/auth/resend-otp", method: "POST", data }),
    }),
    setPassword: b.mutation<{ user?: Me }, SetPasswordPayload>({
      query: (data) => ({ url: "/auth/set-password", method: "POST", data }),
      invalidatesTags: ["Me"],
    }),
    forgotPassword: b.mutation<{ message?: string }, { email: string }>({
      query: (data) => ({ url: "/auth/forgot-password", method: "POST", data }),
    }),
    logout: b.mutation<void, void>({
      query: () => ({ url: "/auth/logout", method: "POST" }),
    }),
  }),
});

export const {
  useGetMeQuery,
  useLoginMutation,
  useVerifyOtpMutation,
  useResendOtpMutation,
  useSetPasswordMutation,
  useForgotPasswordMutation,
  useLogoutMutation,
} = authApi;
