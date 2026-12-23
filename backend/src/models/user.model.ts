import mongoose, { type InferSchemaType, Schema } from "mongoose";

export type Role = "SUPER_ADMIN" | "ADMIN" | "TEAM_LEADER" | "MEMBER";
export type ModuleKey = "HRMS" | "CMS" | "CRM";
export type Department = "SALES" | "PURCHASE";

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["SUPER_ADMIN", "ADMIN", "TEAM_LEADER", "MEMBER"],
      required: true,
    },
    department: {
      type: String,
      enum: ["SALES", "PURCHASE"],
      default: null,
    },
    teamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    modules: { type: [String], enum: ["HRMS", "CMS", "CRM"], default: [] },
    permissions: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
    isVerified: { type: Boolean, default: false },
    pendingOtp: { type: String, default: null },
  },
  { timestamps: true },
);

const sessionSchema = new Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true },
);

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
export type SessionDoc = InferSchemaType<typeof sessionSchema> & { _id: mongoose.Types.ObjectId };

export const User = mongoose.models.User || mongoose.model("User", userSchema);
export const Session = mongoose.models.Session || mongoose.model("Session", sessionSchema);
