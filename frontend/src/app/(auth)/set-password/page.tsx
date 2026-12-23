"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useSetPasswordMutation } from "@/features/auth/authApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";

const setPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password is too long"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type SetPasswordValues = z.infer<typeof setPasswordSchema>;

function SetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [setPassword, { isLoading }] = useSetPasswordMutation();

  const email = searchParams.get("email") ?? undefined;
  const token = searchParams.get("token") ?? undefined;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SetPasswordValues>({
    resolver: zodResolver(setPasswordSchema),
  });

  const onSubmit = async (values: SetPasswordValues) => {
    setFormError(null);
    try {
      await setPassword({
        email,
        token,
        password: values.password,
      }).unwrap();
      toast.success("Password updated", "You can now continue in your workspace.");
      router.replace("/");
    } catch (err) {
      setFormError(applyBackendFormErrors(err, setError));
    }
  };

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900">Set your password</h2>
      <p className="mt-1 text-sm text-slate-600">
        Choose a strong password for {email ? <strong>{email}</strong> : "your account"}.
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
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          hint="Minimum 8 characters"
          error={errors.password?.message}
          {...register("password")}
        />

        <Input
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          error={errors.confirmPassword?.message}
          {...register("confirmPassword")}
        />

        <Button type="submit" className="w-full" loading={isLoading}>
          Save password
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

export default function SetPasswordPage() {
  return (
    <Suspense fallback={<div className="py-8 text-center text-sm text-slate-500">Loading...</div>}>
      <SetPasswordForm />
    </Suspense>
  );
}
