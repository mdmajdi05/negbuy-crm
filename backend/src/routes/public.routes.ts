import { Router } from "express";
import { submitPublicEnquiry } from "../controller/public.controller.ts";

export const publicRouter = Router();

publicRouter.post("/enquiries", submitPublicEnquiry);
