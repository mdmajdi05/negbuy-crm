import { Router } from "express";
import { submitPublicEnquiry } from "../controller/public.controller.ts";
import { publicEnquiryLimiter } from "../middleware/rateLimit.ts";

export const publicRouter = Router();

publicRouter.post("/enquiries", publicEnquiryLimiter, submitPublicEnquiry);
