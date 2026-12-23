import { baseApi } from "@/store/baseApi";
import type {
  BlogPost,
  Brand,
  Category,
  ContactInfo,
  Department,
  Mailbox,
  PageSeo,
  Paged,
  Product,
  Website,
} from "@/types/api";

export const cmsApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    uploadCmsFile: b.mutation<{ url: string }, FormData>({
      query: (data) => ({
        url: "/uploads",
        method: "POST",
        data,
        headers: { "Content-Type": "multipart/form-data" },
      }),
    }),
    getWebsites: b.query<Paged<Website>, { page?: number; q?: string } | void>({
      query: (params) => ({ url: "/cms/websites", method: "GET", params: params ?? undefined }),
      transformResponse: (items: Website[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Website"],
    }),
    getWebsite: b.query<Website, string>({
      query: (id) => ({ url: `/cms/websites/${id}`, method: "GET" }),
      providesTags: (_r, _e, id) => [{ type: "Website", id }],
    }),
    createWebsite: b.mutation<Website, { domain: string; title: string; metaDescription?: string }>({
      query: (data) => ({ url: "/cms/websites", method: "POST", data }),
      invalidatesTags: ["Website"],
    }),
    updateWebsite: b.mutation<
      Website,
      { id: string; domain?: string; title?: string; metaDescription?: string; logoUrl?: string }
    >({
      query: ({ id, ...data }) => ({ url: `/cms/websites/${id}`, method: "PATCH", data }),
      invalidatesTags: (_r, _e, { id }) => ["Website", { type: "Website", id }],
    }),
    getPagesSeo: b.query<Paged<PageSeo>, { websiteId: string; page?: number }>({
      query: ({ websiteId, page }) => ({
        url: `/cms/websites/${websiteId}/pages`,
        method: "GET",
        params: { page },
      }),
      transformResponse: (items: PageSeo[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Content"],
    }),
    savePageSeo: b.mutation<
      PageSeo,
      {
        websiteId: string;
        id?: string;
        path: string;
        title: string;
        metaDescription?: string;
        ogImageUrl?: string;
      }
    >({
      query: ({ websiteId, id, ...data }) => ({
        url: id ? `/cms/websites/${websiteId}/pages/${id}` : `/cms/websites/${websiteId}/pages`,
        method: id ? "PATCH" : "POST",
        data,
      }),
      invalidatesTags: ["Content"],
    }),
    deletePageSeo: b.mutation<void, { websiteId: string; id: string }>({
      query: ({ websiteId, id }) => ({
        url: `/cms/websites/${websiteId}/pages/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Content"],
    }),
    getProducts: b.query<Paged<Product>, { websiteId: string; page?: number; q?: string }>({
      query: ({ websiteId, ...params }) => ({
        url: `/cms/websites/${websiteId}/products`,
        method: "GET",
        params,
      }),
      transformResponse: (items: Product[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Product"],
    }),
    saveProduct: b.mutation<
      Product,
      { websiteId: string; id?: string } & Omit<Partial<Product>, "id" | "websiteId">
    >({
      query: ({ websiteId, id, ...data }) => ({
        url: id
          ? `/cms/websites/${websiteId}/products/${id}`
          : `/cms/websites/${websiteId}/products`,
        method: id ? "PATCH" : "POST",
        data,
      }),
      invalidatesTags: ["Product"],
    }),
    deleteProduct: b.mutation<void, { websiteId: string; id: string }>({
      query: ({ websiteId, id }) => ({
        url: `/cms/websites/${websiteId}/products/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Product"],
    }),
    importProductsJson: b.mutation<{ imported: number }, { websiteId: string; items: unknown[] }>({
      query: ({ websiteId, items }) => ({
        url: `/cms/websites/${websiteId}/products/import`,
        method: "POST",
        data: { items },
      }),
      invalidatesTags: ["Product"],
    }),
    getCategories: b.query<Paged<Category>, { websiteId: string; page?: number }>({
      query: ({ websiteId, page }) => ({
        url: `/cms/websites/${websiteId}/categories`,
        method: "GET",
        params: { page },
      }),
      transformResponse: (items: Category[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Category"],
    }),
    saveCategory: b.mutation<
      Category,
      { websiteId: string; id?: string } & Omit<Partial<Category>, "id" | "websiteId">
    >({
      query: ({ websiteId, id, ...data }) => ({
        url: id
          ? `/cms/websites/${websiteId}/categories/${id}`
          : `/cms/websites/${websiteId}/categories`,
        method: id ? "PATCH" : "POST",
        data,
      }),
      invalidatesTags: ["Category"],
    }),
    deleteCategory: b.mutation<void, { websiteId: string; id: string }>({
      query: ({ websiteId, id }) => ({
        url: `/cms/websites/${websiteId}/categories/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Category"],
    }),
    getBrands: b.query<Paged<Brand>, { page?: number; q?: string } | void>({
      query: (params) => ({ url: "/cms/brands", method: "GET", params: params ?? undefined }),
      transformResponse: (items: Brand[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Brand"],
    }),
    saveBrand: b.mutation<Brand, { id?: string } & Omit<Partial<Brand>, "id">>({
      query: ({ id, ...data }) => ({
        url: id ? `/cms/brands/${id}` : "/cms/brands",
        method: id ? "PATCH" : "POST",
        data,
      }),
      invalidatesTags: ["Brand"],
    }),
    deleteBrand: b.mutation<void, string>({
      query: (id) => ({ url: `/cms/brands/${id}`, method: "DELETE" }),
      invalidatesTags: ["Brand"],
    }),
    getBlogs: b.query<Paged<BlogPost>, { websiteId: string; page?: number }>({
      query: ({ websiteId, page }) => ({
        url: `/cms/websites/${websiteId}/blogs`,
        method: "GET",
        params: { page },
      }),
      transformResponse: (items: BlogPost[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Blog"],
    }),
    saveBlog: b.mutation<
      BlogPost,
      { websiteId: string; id?: string } & Omit<Partial<BlogPost>, "id" | "websiteId">
    >({
      query: ({ websiteId, id, ...data }) => ({
        url: id ? `/cms/websites/${websiteId}/blogs/${id}` : `/cms/websites/${websiteId}/blogs`,
        method: id ? "PATCH" : "POST",
        data,
      }),
      invalidatesTags: ["Blog"],
    }),
    deleteBlog: b.mutation<void, { websiteId: string; id: string }>({
      query: ({ websiteId, id }) => ({
        url: `/cms/websites/${websiteId}/blogs/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Blog"],
    }),
    getContacts: b.query<ContactInfo, string>({
      query: (websiteId) => ({ url: `/cms/websites/${websiteId}/contacts`, method: "GET" }),
      providesTags: ["Content"],
    }),
    saveContacts: b.mutation<ContactInfo, ContactInfo>({
      query: ({ websiteId, ...data }) => ({
        url: `/cms/websites/${websiteId}/contacts`,
        method: "PUT",
        data,
      }),
      invalidatesTags: ["Content"],
    }),
    getMailboxes: b.query<Mailbox[], string>({
      query: (websiteId) => ({ url: `/cms/websites/${websiteId}/mailboxes`, method: "GET" }),
      transformResponse: (res: Mailbox[] | { items?: Mailbox[] }) =>
        Array.isArray(res) ? res : (res.items ?? []),
      providesTags: ["Content"],
    }),
    createMailbox: b.mutation<
      Mailbox,
      { websiteId: string; address: string; department: Department }
    >({
      query: ({ websiteId, ...data }) => ({
        url: `/cms/websites/${websiteId}/mailboxes`,
        method: "POST",
        data,
      }),
      invalidatesTags: ["Content"],
    }),
    deleteMailbox: b.mutation<void, { websiteId: string; id: string }>({
      query: ({ websiteId, id }) => ({
        url: `/cms/websites/${websiteId}/mailboxes/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Content"],
    }),
  }),
});

export const {
  useUploadCmsFileMutation,
  useGetWebsitesQuery,
  useGetWebsiteQuery,
  useCreateWebsiteMutation,
  useUpdateWebsiteMutation,
  useGetPagesSeoQuery,
  useSavePageSeoMutation,
  useDeletePageSeoMutation,
  useGetProductsQuery,
  useSaveProductMutation,
  useDeleteProductMutation,
  useImportProductsJsonMutation,
  useGetCategoriesQuery,
  useSaveCategoryMutation,
  useDeleteCategoryMutation,
  useGetBrandsQuery,
  useSaveBrandMutation,
  useDeleteBrandMutation,
  useGetBlogsQuery,
  useSaveBlogMutation,
  useDeleteBlogMutation,
  useGetContactsQuery,
  useSaveContactsMutation,
  useGetMailboxesQuery,
  useCreateMailboxMutation,
  useDeleteMailboxMutation,
} = cmsApi;
