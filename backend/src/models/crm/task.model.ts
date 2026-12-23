import mongoose, { Schema } from "mongoose";

const templateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    isDefault: { type: Boolean, default: false },
    variables: { type: [String], default: [] },
  },
  { timestamps: true },
);

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    status: { type: String, enum: ["TODO", "IN_PROGRESS", "DONE"], default: "TODO" },
    priority: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "URGENT"], default: "MEDIUM" },
    dueDate: { type: String, default: null },
    assigneeId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    teamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    emailId: { type: Schema.Types.ObjectId, ref: "Email", default: null },
  },
  { timestamps: true },
);

export const Template = mongoose.models.Template || mongoose.model("Template", templateSchema);
export const Task = mongoose.models.Task || mongoose.model("Task", taskSchema);
