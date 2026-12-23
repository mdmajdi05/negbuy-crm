import { baseApi } from "@/store/baseApi";
import type { Me } from "@/types/api";

export const profileApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    updateProfile: b.mutation<Me, { name: string; phone?: string | null }>({
      query: (data) => ({ url: "/me", method: "PATCH", data }),
      invalidatesTags: ["Me"],
    }),
    uploadAvatar: b.mutation<{ avatarUrl: string }, FormData>({
      query: (data) => ({
        url: "/me/avatar",
        method: "POST",
        data,
        headers: { "Content-Type": "multipart/form-data" },
      }),
      invalidatesTags: ["Me"],
    }),
    changePassword: b.mutation<void, { currentPassword: string; newPassword: string }>({
      query: (data) => ({ url: "/me/change-password", method: "POST", data }),
    }),
    logoutAllDevices: b.mutation<void, void>({
      query: () => ({ url: "/me/logout-all", method: "POST" }),
    }),
  }),
});

export const {
  useUpdateProfileMutation,
  useUploadAvatarMutation,
  useChangePasswordMutation,
  useLogoutAllDevicesMutation,
} = profileApi;
