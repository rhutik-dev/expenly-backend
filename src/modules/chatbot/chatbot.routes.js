import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { chatController, chatStreamController, healthController } from "./chatbot.controller.js";
import { authMiddleware } from "../auth/auth.js";

const router = Router();

// Guests need no account, so limit how much of the AI quota each visitor can use
const guestChatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skip: (req) => !req.user?.isGuest,
  message: { success: false, message: "Guest chat limit reached. Sign up to keep chatting." },
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * POST /api/chatbot/chat - Send a message to the chatbot (authenticated)
 */
router.post("/chat", authMiddleware, guestChatLimiter, chatController);

/**
 * POST /api/chatbot/chat/stream - Same, streamed as NDJSON (authenticated)
 */
router.post("/chat/stream", authMiddleware, guestChatLimiter, chatStreamController);

/**
 * GET /api/chatbot/health - Health check (public)
 */
router.get("/health", healthController);

export default router;
