import { baseApi } from "@/store/baseApi";
import type { Department, ModuleKey, Paged, Role, UserRecord } from "@/types/api";

export interface CreateUserPayload {
  email: string;
  name: string;
  phone?: string;
  password?: string;
  role: Role;
  department?: Department;
  teamId?: string;
  modules: ModuleKey[];
}

export interface UpdateUserPayload {
  id: string;
  role?: Role;
  department?: Department | null;
  modules?: ModuleKey[];
  isActive?: boolean;
}

export const usersApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    getUsers: b.query<
      Paged<UserRecord>,
      { page?: number; q?: string; role?: string; department?: Department | "" }
    >({
      query: (params) => ({ url: "/users", method: "GET", params }),
      transformResponse: (items: UserRecord[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["User"],
    }),
    createUser: b.mutation<UserRecord, CreateUserPayload>({
      query: (data) => ({ url: "/users", method: "POST", data }),
      invalidatesTags: ["User", "Team"],
    }),
    updateUser: b.mutation<UserRecord, UpdateUserPayload>({
      query: ({ id, ...data }) => ({ url: `/users/${id}`, method: "PATCH", data }),
      invalidatesTags: ["User", "Team"],
    }),
  }),
});

export const { useGetUsersQuery, useCreateUserMutation, useUpdateUserMutation } = usersApi;
