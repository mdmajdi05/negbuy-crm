import { allowedOrigins } from "./allowedOrigins.ts";

export const corsOptions = {
  origin: allowedOrigins,
  credentials: true,
};
