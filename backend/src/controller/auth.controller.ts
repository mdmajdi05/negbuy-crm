import crypto from "node:crypto";
import type { Request, Response } from "express";
import { type AuthedRequest, toPublicMe } from "../middleware/auth.ts";
import { Session, User, type UserDoc } from "../models/user.model.ts";
import { hashPassword, isBcryptHash, verifyPassword } from "../utils/hash.ts";

export async function login(req: Request, res: Response) {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Email and password required" } });
    return;
  }

  const normalized = String(email).trim().toLowerCase();
  const user = (await User.findOne({ email: normalized }).lean()) as UserDoc | null;

  if (!user || !user.isActive || !verifyPassword(String(password), user.passwordHash)) {
    res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
    return;
  }

  // Seamlessly upgrade legacy SHA-256 hashes to 10-round bcrypt on login
  if (!isBcryptHash(user.passwordHash)) {
    await User.updateOne(
      { _id: user._id },
      { $set: { passwordHash: hashPassword(String(password)) } },
    );
  }

  if (!user.isVerified) {
    res.status(403).json({
      error: { code: "ACCOUNT_UNVERIFIED", message: "Please verify your invite OTP first" },
    });
    return;
  }

  const token = crypto.randomUUID();
  await Session.create({ token, userId: user._id });

  res.cookie("access_token", token, { httpOnly: true, sameSite: "lax", path: "/" });
  res.cookie("csrf_token", crypto.randomUUID(), { httpOnly: false, sameSite: "lax", path: "/" });

  res.json({ data: { user: await toPublicMe(user) } });
}

export async function getMe(req: AuthedRequest, res: Response) {
  res.json({ data: await toPublicMe(req.user!) });
}

export async function refreshSession(req: Request, res: Response) {
  const token = req.cookies?.access_token as string | undefined;
  const session = token ? await Session.findOne({ token }).lean() : null;
  if (!session) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid session" } });
    return;
  }
  res.json({ data: { ok: true } });
}

export async function logout(req: Request, res: Response) {
  const token = req.cookies?.access_token as string | undefined;
  if (token) {
    await Session.deleteOne({ token });
  }
  res.clearCookie("access_token", { path: "/" });
  res.clearCookie("csrf_token", { path: "/" });
  res.json({ data: { ok: true } });
}

export async function verifyOtp(req: Request, res: Response) {
  const { email, otp } = req.body ?? {};
  const normalized = String(email ?? "").trim().toLowerCase();
  const user = await User.findOne({ email: normalized });

  if (!user || !user.pendingOtp || user.pendingOtp !== String(otp ?? "").trim()) {
    res.status(400).json({ error: { code: "INVALID_OTP", message: "Invalid or expired OTP" } });
    return;
  }

  user.isVerified = true;
  user.pendingOtp = null;
  await user.save();

  res.json({
    data: {
      verified: true,
      requiresPasswordSetup: true,
      resetToken: crypto.randomUUID(),
      user: await toPublicMe(user.toObject() as UserDoc),
    },
  });
}

export async function resendOtp(req: Request, res: Response) {
  const { email } = req.body ?? {};
  const normalized = String(email ?? "").trim().toLowerCase();
  const user = await User.findOne({ email: normalized });
  if (user) {
    user.pendingOtp = "123456";
    await user.save();
    console.log(`[AUTH] OTP for ${user.email}: 123456`);
  }
  res.json({ data: { message: "OTP sent" } });
}

export async function setPassword(req: Request, res: Response) {
  const { email, password } = req.body ?? {};
  if (!email || !password || String(password).length < 8) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Valid email and password required" } });
    return;
  }

  const normalized = String(email).trim().toLowerCase();
  const user = await User.findOne({ email: normalized });
  if (!user) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
    return;
  }

  user.passwordHash = hashPassword(String(password));
  user.isVerified = true;
  await user.save();

  const token = crypto.randomUUID();
  await Session.create({ token, userId: user._id });

  res.cookie("access_token", token, { httpOnly: true, sameSite: "lax", path: "/" });
  res.json({ data: { user: await toPublicMe(user.toObject() as UserDoc) } });
}

export async function forgotPassword(req: Request, res: Response) {
  const { email } = req.body ?? {};
  const normalized = String(email ?? "").trim().toLowerCase();
  const user = await User.findOne({ email: normalized });
  if (user) {
    user.pendingOtp = "123456";
    await user.save();
    console.log(`[AUTH] Reset OTP for ${user.email}: 123456`);
  }
  res.json({ data: { message: "If the account exists, an OTP has been sent." } });
}
