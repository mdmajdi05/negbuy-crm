import rateLimit, { ipKeyGenerator } from "express-rate-limit";

function rateLimitHandler(message: string) {
  return (_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message,
      },
    });
  };
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitHandler("Too many authentication attempts. Please try again in 15 minutes."),
});

export const publicEnquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitHandler("Too many enquiries submitted. Please try again shortly."),
});

export const apiGeneralLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitHandler("Too many requests. Please slow down."),
});

export const credentialTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitHandler("Too many credential connection tests. Please try again in 15 minutes."),
});

export const credentialTestUserLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = (req as { user?: { _id?: unknown } }).user?._id;
    return userId ? `user:${String(userId)}` : ipKeyGenerator(req.ip ?? "unknown");
  },
  handler: rateLimitHandler("Too many credential connection tests for this account. Please try again in 15 minutes."),
});

export const credentialTestGlobalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: () => "global-credential-test",
  handler: rateLimitHandler("Global credential connection test limit reached. Please try again in 15 minutes."),
});
