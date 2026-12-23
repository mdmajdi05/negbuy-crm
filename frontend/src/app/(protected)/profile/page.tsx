"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Upload, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ChangeEvent, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useChangePasswordMutation,
  useLogoutAllDevicesMutation,
  useUpdateProfileMutation,
  useUploadAvatarMutation,
} from "@/features/profile/profileApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import { baseApi } from "@/store/baseApi";
import { useAppDispatch } from "@/store/hooks";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const profileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  phone: z.string().max(30).optional().or(z.literal("")),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z.string().min(8, "New password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type ProfileFormValues = z.infer<typeof profileSchema>;
type PasswordFormValues = z.infer<typeof passwordSchema>;

export default function ProfilePage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const toast = useToast();
  const { data: me } = useGetMeQuery();

  const [updateProfile, { isLoading: isSavingProfile }] = useUpdateProfileMutation();
  const [uploadAvatar, { isLoading: isUploadingAvatar }] = useUploadAvatarMutation();
  const [changePassword, { isLoading: isChangingPassword }] = useChangePasswordMutation();
  const [logoutAll, { isLoading: isLoggingOutAll }] = useLogoutAllDevicesMutation();

  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: me?.name ?? "", phone: me?.phone ?? "" },
  });

  useEffect(() => {
    if (me) {
      profileForm.reset({ name: me.name, phone: me.phone ?? "" });
    }
  }, [me, profileForm]);

  const passwordForm = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
  });

  const handleProfileSave = async (values: ProfileFormValues) => {
    try {
      await updateProfile({
        name: values.name.trim(),
        phone: values.phone?.trim() || null,
      }).unwrap();
      toast.success("Profile updated");
    } catch (err) {
      toast.error("Failed to update profile", applyBackendFormErrors(err, profileForm.setError));
    }
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setAvatarError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setAvatarError("Please choose an image file (PNG, JPG, WebP).");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarError("Avatar image must be 2 MB or smaller.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    try {
      await uploadAvatar(formData).unwrap();
      toast.success("Avatar updated");
    } catch {
      setAvatarError("Failed to upload avatar.");
    }
  };

  const handlePasswordChange = async (values: PasswordFormValues) => {
    try {
      await changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      }).unwrap();
      passwordForm.reset();
      toast.success("Password changed");
    } catch (err) {
      toast.error(
        "Could not change password",
        applyBackendFormErrors(err, passwordForm.setError),
      );
    }
  };

  const handleLogoutAllDevices = async () => {
    try {
      await logoutAll().unwrap();
      dispatch(baseApi.util.resetApiState());
      toast.info("Signed out of all devices");
      router.replace("/login");
    } catch {
      toast.error("Could not sign out of all devices");
    } finally {
      setConfirmLogoutAll(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Profile &amp; Security</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your contact information, avatar, password, and active sessions.
        </p>
      </div>

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center gap-4">
          {me?.avatarUrl ? (
            // biome-ignore lint/performance/noImgElement: dynamic uploaded user avatar URL
            <img
              src={me.avatarUrl}
              alt={me.name}
              className="h-16 w-16 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <User className="h-8 w-8" />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <p className="font-semibold text-slate-900">{me?.name}</p>
              {me && <Badge variant="info">{me.role.replace("_", " ")}</Badge>}
            </div>
            <p className="text-sm text-slate-600">{me?.email}</p>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>{isUploadingAvatar ? "Uploading..." : "Upload avatar (max 2 MB)"}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                disabled={isUploadingAvatar}
                className="sr-only"
              />
            </label>
            {avatarError && (
              <p className="text-xs font-medium text-red-700" role="alert">
                {avatarError}
              </p>
            )}
          </div>
        </div>

        <form onSubmit={profileForm.handleSubmit(handleProfileSave)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Full name"
              required
              error={profileForm.formState.errors.name?.message}
              {...profileForm.register("name")}
            />
            <Input
              label="Phone number"
              type="tel"
              placeholder="+1 555 0100"
              error={profileForm.formState.errors.phone?.message}
              {...profileForm.register("phone")}
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={isSavingProfile}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-slate-900">Change password</h2>
        <form onSubmit={passwordForm.handleSubmit(handlePasswordChange)} className="mt-4 space-y-4">
          <Input
            label="Current password"
            type="password"
            required
            error={passwordForm.formState.errors.currentPassword?.message}
            {...passwordForm.register("currentPassword")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="New password"
              type="password"
              required
              error={passwordForm.formState.errors.newPassword?.message}
              {...passwordForm.register("newPassword")}
            />
            <Input
              label="Confirm new password"
              type="password"
              required
              error={passwordForm.formState.errors.confirmPassword?.message}
              {...passwordForm.register("confirmPassword")}
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={isChangingPassword}>
              Update password
            </Button>
          </div>
        </form>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-4 border-red-200">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Active sessions</h2>
          <p className="text-sm text-slate-600">
            Revoke all refresh tokens across every browser and device.
          </p>
        </div>
        <Button variant="danger" onClick={() => setConfirmLogoutAll(true)}>
          Sign out of all devices
        </Button>
      </Card>

      <ConfirmDialog
        open={confirmLogoutAll}
        onClose={() => setConfirmLogoutAll(false)}
        onConfirm={handleLogoutAllDevices}
        title="Sign out of all devices?"
        message="You and anyone using your account on other devices will need to sign in again."
        confirmLabel="Sign out everywhere"
        loading={isLoggingOutAll}
      />
    </div>
  );
}
