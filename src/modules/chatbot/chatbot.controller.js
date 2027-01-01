import { sendResponse } from "../../utils/response.js";
import logger from "../../utils/logger.js";
import { sendChatMessage, streamChatMessage } from "./chatbot.service.js";

/**
 * Controller for sending a chat message to the AI chatbot
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
export const chatController = async (req, res) => {
  try {
    const { message, conversationHistory } = req.body;
    const userId = req.user.id;

    if (!message) {
      return sendResponse(res, 400, false, "Message is required");
    }

    // Validate conversation history if provided
    if (conversationHistory && !Array.isArray(conversationHistory)) {
      return sendResponse(res, 400, false, "Conversation history must be an array");
    }

    const result = await sendChatMessage({
      message,
      userId,
      conversationHistory: conversationHistory || [],
    });

    if (!result.success) {
      return sendResponse(res, 500, false, result.message);
    }

    return sendResponse(res, 200, true, "Message processed successfully", result.data);
  } catch (error) {
    logger.error("CHATBOT_CONTROLLER", "Error in chat controller", error);
    return sendResponse(res, 500, false, "Internal server error");
  }
};

/**
 * Controller for streaming a chat reply over plain HTTP.
 * Responds with newline-delimited JSON:
 *   { type: "chunk", delta }      (repeated)
 *   { type: "done",  timestamp }  (once)
 *   { type: "error", message }    (on failure after the request was accepted)
 */
export const chatStreamController = async (req, res) => {
  const { message, conversationHistory } = req.body ?? {};

  if (typeof message !== "string" || !message.trim()) {
    return sendResponse(res, 400, false, "Message is required");
  }
  if (conversationHistory && !Array.isArray(conversationHistory)) {
    return sendResponse(res, 400, false, "Conversation history must be an array");
  }

  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const send = (event) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };

  try {
    await streamChatMessage(
      { message, userId: req.user.id, conversationHistory: conversationHistory || [] },
      (delta) => send({ type: "chunk", delta })
    );
    send({ type: "done", timestamp: new Date().toISOString() });
  } catch (error) {
    logger.error("CHATBOT_CONTROLLER", "Streaming error", error);
    send({ type: "error", message: "AI service error. Please try again later." });
  } finally {
    res.end();
  }
};

/**
 * Controller for chatbot health check
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
export const healthController = (req, res) => {
  return res.status(200).json({
    status: "ok",
    service: "chatbot",
    timestamp: new Date().toISOString(),
  });
};
