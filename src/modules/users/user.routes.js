import { Router } from "express";
import {
  signupUserController,
  signinUserController,
  guestUserController,
  getUserById,
  updateUserProfileController,
  changePasswordController,
} from "./user.controller.js";
import { authMiddleware, blockGuest } from "../auth/auth.js";

const router = Router();

// User signup route
router.post("/signup", signupUserController);

// User signin route
router.post("/signin", signinUserController);

// Enter as the shared guest user (no credentials needed)
router.post("/guest", guestUserController);

// Change password (protected) — must come before /:id so it doesn't match as an id
router.post("/change-password", authMiddleware, blockGuest, changePasswordController);

// Get user by ID (protected)
router.get("/:id", authMiddleware, getUserById);

// Update user profile (protected)
router.put("/:id", authMiddleware, blockGuest, updateUserProfileController);

export default router;