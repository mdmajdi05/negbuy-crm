"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useResendOtpMutation, useVerifyOtpMutation } from "@/features/auth/authApi";
import { useToast } from "@/lib/useToast";
import type { ApiError } from "@/types/api";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;
const EXPIRY_SECONDS = 600;

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function VerifyOtpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const initialEmail = searchParams.get("email") ?? "";
  const purposeParam =
    (searchParams.get("purpose") as "VERIFY_EMAIL" | "INVITE" | "RESET_PASSWORD" | null) ??
    "VERIFY_EMAIL";

  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [expiry, setExpiry] = useState(EXPIRY_SECONDS);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [verifyOtp, { isLoading }] = useVerifyOtpMutation();
  const [resendOtp, { isLoading: isResending }] = useResendOtpMutation();

  useEffect(() => {
    const timer = setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
      setExpiry((e) => (e > 0 ? e - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < OTP_LENGTH - index && i < cleaned.length; i++) {
        next[index + i] = cleaned[i] ?? "";
      }
      setDigits(next);
      const focusIdx = Math.min(index + cleaned.length, OTP_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill("");
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i] ?? "";
    }
    setDigits(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const otp = digits.join("");
    if (!email.trim()) {
      setErrorMsg("Enter your email address.");
      return;
    }
    if (otp.length !== OTP_LENGTH) {
      setErrorMsg("Enter the full 6-digit verification code.");
      return;
    }

    try {
      const res = await verifyOtp({ email: email.trim(), otp, purpose: purposeParam }).unwrap();
      toast.success("Verification successful");
      if (res.requiresPasswordSetup || res.resetToken) {
        const params = new URLSearchParams({ email: email.trim() });
        if (res.resetToken) params.set("token", res.resetToken);
        router.push(`/set-password?${params.toString()}`);
        return;
      }
      router.replace("/");
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(apiErr?.message ?? "Invalid or expired verification code.");
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setErrorMsg("Enter your email address before resending.");
      return;
    }
    setErrorMsg(null);
    try {
      await resendOtp({ email: email.trim(), purpose: purposeParam }).unwrap();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setExpiry(EXPIRY_SECONDS);
      toast.info("Code sent", "Check your inbox for a fresh 6-digit OTP.");
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(apiErr?.message ?? "Could not resend OTP.");
    }
  };

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900">Verify 6-digit OTP</h2>
      <p className="mt-1 text-sm text-slate-600">
        Enter the verification code sent to your email. You can paste all 6 digits at once.
      </p>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-5">
        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          required
        />

        <div>
          <span className="block text-sm font-medium text-slate-800">Verification code</span>
          <div className="mt-2 grid grid-cols-6 gap-2">
            {digits.map((digit, index) => (
              <input
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed 6-slot OTP input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                maxLength={6}
                aria-label={`OTP digit ${index + 1}`}
                value={digit}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={handlePaste}
                className="h-12 w-full rounded-lg border border-slate-300 text-center text-lg font-semibold text-slate-900 focus:border-blue-700"
              />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
            <span>
              {expiry > 0 ? `Code expires in ${formatTimer(expiry)}` : "Code expired — request a new one"}
            </span>
            <button
              type="button"
              disabled={cooldown > 0 || isResending}
              onClick={handleResend}
              className="font-medium text-blue-700 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
            </button>
          </div>
        </div>

        <Button type="submit" className="w-full" loading={isLoading}>
          Verify code
        </Button>

        <p className="text-center text-sm text-slate-600">
          <Link href="/login" className="font-medium text-blue-700 hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </div>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense fallback={<div className="py-8 text-center text-sm text-slate-500">Loading...</div>}>
      <VerifyOtpForm />
    </Suspense>
  );
}
