import { Router } from "express";
import {
  createBrand,
  createCategory,
  createProduct,
  deleteBrand,
  deleteCategory,
  deleteProduct,
  importProducts,
  listBrands,
  listCategories,
  listProducts,
  updateBrand,
  updateCategory,
  updateProduct,
} from "../../controller/cms/catalog.controller.ts";
import {
  createBlog,
  createMailbox,
  createPageSeo,
  deleteBlog,
  deleteMailbox,
  deletePageSeo,
  getContacts,
  listBlogs,
  listMailboxes,
  listPagesSeo,
  saveContacts,
  updateBlog,
  updatePageSeo,
} from "../../controller/cms/content.controller.ts";
import {
  createWebsite,
  getWebsite,
  listWebsites,
  updateWebsite,
  uploadAsset,
} from "../../controller/cms/websites.controller.ts";
import { requireAuth, requireModule } from "../../middleware/auth.ts";

export const cmsRouter = Router();
export const uploadsRouter = Router();

cmsRouter.use(requireAuth, requireModule("CMS"));
uploadsRouter.use(requireAuth);

uploadsRouter.post("/", uploadAsset);

cmsRouter.get("/websites", listWebsites);
cmsRouter.post("/websites", createWebsite);
cmsRouter.get("/websites/:id", getWebsite);
cmsRouter.patch("/websites/:id", updateWebsite);

cmsRouter.get("/websites/:id/pages", listPagesSeo);
cmsRouter.post("/websites/:id/pages", createPageSeo);
cmsRouter.patch("/websites/:id/pages/:itemId", updatePageSeo);
cmsRouter.delete("/websites/:id/pages/:itemId", deletePageSeo);

cmsRouter.get("/websites/:id/products", listProducts);
cmsRouter.post("/websites/:id/products", createProduct);
cmsRouter.patch("/websites/:id/products/:itemId", updateProduct);
cmsRouter.delete("/websites/:id/products/:itemId", deleteProduct);
cmsRouter.post("/websites/:id/products/import", importProducts);

cmsRouter.get("/websites/:id/categories", listCategories);
cmsRouter.post("/websites/:id/categories", createCategory);
cmsRouter.patch("/websites/:id/categories/:itemId", updateCategory);
cmsRouter.delete("/websites/:id/categories/:itemId", deleteCategory);

cmsRouter.get("/brands", listBrands);
cmsRouter.post("/brands", createBrand);
cmsRouter.patch("/brands/:id", updateBrand);
cmsRouter.delete("/brands/:id", deleteBrand);

cmsRouter.get("/websites/:id/blogs", listBlogs);
cmsRouter.post("/websites/:id/blogs", createBlog);
cmsRouter.patch("/websites/:id/blogs/:itemId", updateBlog);
cmsRouter.delete("/websites/:id/blogs/:itemId", deleteBlog);

cmsRouter.get("/websites/:id/contacts", getContacts);
cmsRouter.put("/websites/:id/contacts", saveContacts);

cmsRouter.get("/websites/:id/mailboxes", listMailboxes);
cmsRouter.post("/websites/:id/mailboxes", createMailbox);
cmsRouter.delete("/websites/:id/mailboxes/:itemId", deleteMailbox);
