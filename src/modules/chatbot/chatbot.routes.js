import { Router } from "express";
import { chatController, chatStreamController, healthController } from "./chatbot.controller.js";
import { authMiddleware } from "../auth/auth.js";

const router = Router();

/**
 * POST /api/chatbot/chat - Send a message to the chatbot (authenticated)
 */
router.post("/chat", authMiddleware, chatController);

/**
 * POST /api/chatbot/chat/stream - Same, streamed as NDJSON (authenticated)
 */
router.post("/chat/stream", authMiddleware, chatStreamController);

/**
 * GET /api/chatbot/health - Health check (public)
 */
router.get("/health", healthController);

export default router;
