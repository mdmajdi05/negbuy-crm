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

export const authRouter = Router();

authRouter.post("/login", login);
authRouter.get("/me", requireAuth, getMe);
authRouter.post("/refresh", refreshSession);
authRouter.post("/logout", logout);
authRouter.post("/verify-otp", verifyOtp);
authRouter.post("/resend-otp", resendOtp);
authRouter.post("/set-password", setPassword);
authRouter.post("/forgot-password", forgotPassword);
