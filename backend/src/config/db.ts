import mongoose from "mongoose";
import { env } from "./env.ts";

let connected = false;

export async function connectMongo(): Promise<void> {
  if (connected || mongoose.connection.readyState === 1) {
    connected = true;
    return;
  }
  await mongoose.connect(env.mongodbUri);
  connected = true;
  console.log(`[DB] Connected to MongoDB (${mongoose.connection.name})`);
}
