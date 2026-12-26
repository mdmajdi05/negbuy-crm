import { Router } from "express";
import {
  forgotPassword,
  getMe,
  login,
  logout,
  refreshSession,
  resendOtp,
  setPassword,
  verifyOtp,
} from "../controller/auth.controller.ts";
import { requireAuth } from "../middleware/auth.ts";
import { authRateLimiter } from "../middleware/rateLimit.ts";

export const authRouter = Router();

authRouter.post("/login", authRateLimiter, login);
authRouter.get("/me", requireAuth, getMe);
authRouter.post("/refresh", refreshSession);
authRouter.post("/logout", logout);
authRouter.post("/verify-otp", authRateLimiter, verifyOtp);
authRouter.post("/resend-otp", authRateLimiter, resendOtp);
authRouter.post("/set-password", authRateLimiter, setPassword);
authRouter.post("/forgot-password", authRateLimiter, forgotPassword);
