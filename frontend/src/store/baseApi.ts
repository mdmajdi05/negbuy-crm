import { createApi } from "@reduxjs/toolkit/query/react";
import { axiosBaseQuery } from "./axiosBaseQuery";

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: axiosBaseQuery,
  tagTypes: [
    "Me",
    "User",
    "Team",
    "Email",
    "Task",
    "Template",
    "Dashboard",
    "Website",
    "Product",
    "Category",
    "Brand",
    "Blog",
    "Content",
  ],
  endpoints: () => ({}),
});
