import mongoose, { Schema } from "mongoose";

export type Department = "SALES" | "PURCHASE";

const teamSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    department: { type: String, enum: ["SALES", "PURCHASE"], required: true },
    isActive: { type: Boolean, default: true },
    leaderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    memberIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true },
);

export const Team = mongoose.models.Team || mongoose.model("Team", teamSchema);
