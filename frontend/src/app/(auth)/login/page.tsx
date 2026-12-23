"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useLoginMutation } from "@/features/auth/authApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { sanitizeRedirectPath } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError } from "@/types/api";

const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [login, { isLoading }] = useLoginMutation();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);
    try {
      const res = await login(values).unwrap();
      if (res.requiresOtp) {
        router.push(`/verify-otp?email=${encodeURIComponent(res.email ?? values.email)}`);
        return;
      }
      if (res.requiresPasswordSetup) {
        router.push(`/set-password?email=${encodeURIComponent(res.email ?? values.email)}`);
        return;
      }
      toast.success("Signed in");
      const target = sanitizeRedirectPath(searchParams.get("next"), "/");
      router.replace(target);
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr?.code === "ACCOUNT_UNVERIFIED" || apiErr?.code === "OTP_REQUIRED") {
        router.push(`/verify-otp?email=${encodeURIComponent(values.email)}`);
        return;
      }
      setFormError(applyBackendFormErrors(err, setError));
    }
  };

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900">Sign in to your account</h2>
      <p className="mt-1 text-sm text-slate-600">
        Access is by administrator invitation only.
      </p>

      {formError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"
        >
          {formError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          required
          error={errors.email?.message}
          {...register("email")}
        />

        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          required
          error={errors.password?.message}
          {...register("password")}
        />

        <div className="flex items-center justify-between text-sm">
          <Link href="/verify-otp" className="font-medium text-blue-700 hover:underline">
            Verify invite OTP
          </Link>
          <Link href="/forgot-password" className="font-medium text-blue-700 hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" className="w-full" loading={isLoading}>
          Sign in
        </Button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-8 text-center text-sm text-slate-500">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
