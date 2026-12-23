import { Router } from "express";
import {
  changeMyPassword,
  createUser,
  listUsers,
  logoutAllMyDevices,
  updateMyProfile,
  updateUser,
  uploadMyAvatar,
} from "../controller/users.controller.ts";
import { requireAuth, requireRole } from "../middleware/auth.ts";

export const usersRouter = Router();
export const meRouter = Router();

usersRouter.use(requireAuth, requireRole("SUPER_ADMIN", "ADMIN", "TEAM_LEADER"));
meRouter.use(requireAuth);

usersRouter.get("/", listUsers);
usersRouter.post("/", createUser);
usersRouter.patch("/:id", updateUser);

meRouter.patch("/", updateMyProfile);
meRouter.post("/avatar", uploadMyAvatar);
meRouter.post("/change-password", changeMyPassword);
meRouter.post("/logout-all", logoutAllMyDevices);
