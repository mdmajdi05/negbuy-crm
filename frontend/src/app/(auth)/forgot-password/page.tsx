"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useForgotPasswordMutation } from "@/features/auth/authApi";

const forgotSchema = z.object({
  email: z.email("Enter a valid email address"),
});

type ForgotValues = z.infer<typeof forgotSchema>;

const GENERIC_MESSAGE =
  "If an account exists for that email address, a 6-digit verification code has been sent.";

export default function ForgotPasswordPage() {
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [forgotPassword, { isLoading }] = useForgotPasswordMutation();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: ForgotValues) => {
    try {
      await forgotPassword(values).unwrap();
    } catch {
      // Always display the exact same message regardless of whether the account exists
    } finally {
      setSubmittedEmail(values.email);
    }
  };

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900">Reset your password</h2>
      <p className="mt-1 text-sm text-slate-600">
        Enter your work email and we will send a reset OTP if an account is registered.
      </p>

      {submittedEmail ? (
        <div className="mt-5 space-y-4">
          <div
            role="status"
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
          >
            {GENERIC_MESSAGE}
          </div>
          <Link
            href={`/verify-otp?email=${encodeURIComponent(submittedEmail)}&purpose=RESET_PASSWORD`}
            className="block"
          >
            <Button className="w-full">Continue to OTP verification</Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
          <Input
            label="Work email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            required
            error={errors.email?.message}
            {...register("email")}
          />

          <Button type="submit" className="w-full" loading={isLoading}>
            Send reset OTP
          </Button>
        </form>
      )}

      <p className="mt-5 text-center text-sm text-slate-600">
        <Link href="/login" className="font-medium text-blue-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
