import Groq from "groq-sdk";
import { formatResponse } from "../../utils/response.js";
import logger from "../../utils/logger.js";
import prisma from "../../config/db.js";

/**
 * Initialize Groq client
 * @returns {Groq} - Groq client instance
 */
const initializeGroq = () => {
  return new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });
};

// Months follow the calendar in India, matching what the dashboard shows
const toIndiaDate = (date) => new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Summarise the user's expenses for the AI. Totals are calculated here, over
 * every expense, so the AI reports the same numbers as the dashboard.
 */
const buildExpenseContext = async (userId) => {
  const expenses = await prisma.expense.findMany({
    where: { userId },
    select: { title: true, amount: true, expenseDate: true, tag: { select: { name: true } } },
    orderBy: { expenseDate: "desc" },
  });

  const today = toIndiaDate(new Date());
  const thisMonth = today.slice(0, 7);

  const months = new Map([[thisMonth, { total: 0, count: 0, categories: new Map() }]]);
  for (const expense of expenses) {
    const key = toIndiaDate(expense.expenseDate).slice(0, 7);
    if (!months.has(key)) months.set(key, { total: 0, count: 0, categories: new Map() });
    const month = months.get(key);
    const amount = Number(expense.amount);
    const category = expense.tag?.name || "Uncategorized";
    month.total += amount;
    month.count += 1;
    month.categories.set(category, (month.categories.get(category) || 0) + amount);
  }

  const monthLines = [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 12)
    .map(([key, { total, count, categories }]) => {
      const breakdown = [...categories.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, amount]) => `  - ${name}: ${amount.toFixed(2)} (${((amount / total) * 100).toFixed(1)}%)`);
      const label = key === thisMonth ? `${key} (this month)` : key;
      return [`${label}: total ${total.toFixed(2)}, ${count} transactions, ${categories.size} categories`, ...breakdown].join("\n");
    });

  const recentLines = expenses
    .slice(0, 10)
    .map((e) => `- ${toIndiaDate(e.expenseDate)} ${e.title}: ${Number(e.amount).toFixed(2)} (${e.tag?.name || "Uncategorized"})`);

  return `Today is ${today}. All amounts are in INR.

Exact spending by month:
${monthLines.join("\n\n")}

Latest expenses:
${recentLines.join("\n") || "- none yet"}`;
};

/**
 * Build messages array (system prompt + expense context + history + user message).
 * Shared between the JSON and streaming endpoints.
 */
const buildChatMessages = async ({ message, userId, conversationHistory = [] }) => {
  const expenseContext = await buildExpenseContext(userId);

  const systemPrompt = `You are a personal expense tracker assistant. Help users understand their spending, categorize expenses, and provide financial insights.
You are friendly, helpful, and knowledgeable about personal finance.
When users ask about their expenses, provide specific insights based on their expense data.
Keep responses concise and actionable.

The figures below are exact and complete for each month. Quote them as given instead of recalculating.
Unless the user asks about another period, answer about this month only, and say which month you mean.

IMPORTANT: Format your responses as follows:
- Use numbered lists for rankings, each item on a new line
- Use bold markdown for category names: **Category Name**
- Add blank lines between sections
- Example format:
  1. **Rent**: ₹5,000 (41% of total)
  2. **Transport**: ₹4,578 (38% of total)
  3. **Food & Dining**: ₹2,500 (21% of total)

${expenseContext}`;

  return [
    { role: "system", content: systemPrompt },
    // Only accept chat roles, so a client can't inject its own system prompt
    ...conversationHistory
      .filter((msg) => ["user", "assistant"].includes(msg?.role) && typeof msg.content === "string" && msg.content)
      .map((msg) => ({ role: msg.role, content: msg.content })),
    { role: "user", content: message },
  ];
};

/**
 * Send a chat message to Groq (non-streaming, used by HTTP endpoint).
 */
export const sendChatMessage = async ({ message, userId, conversationHistory = [] }) => {
  try {
    if (!message || message.trim().length === 0) {
      return formatResponse(false, "Message cannot be empty");
    }

    if (!userId) {
      return formatResponse(false, "User ID is required");
    }

    const messages = await buildChatMessages({ message, userId, conversationHistory });
    const groq = initializeGroq();

    const response = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
      messages,
      temperature: 0.7,
      max_tokens: 1024,
    });

    const aiResponse = response.choices[0]?.message?.content;

    if (!aiResponse) {
      return formatResponse(false, "Failed to get response from AI");
    }

    return formatResponse(true, "Chat message processed successfully", {
      message: aiResponse,
      timestamp: new Date(),
    });
  } catch (error) {
    logger.error("CHATBOT", "Error sending chat message", error);
    if (error.message.includes("API")) {
      return formatResponse(false, "AI service error. Please try again later.");
    }
    throw error;
  }
};

/**
 * Stream a chat response from Groq.
 * Calls onChunk(text) for each token delta; resolves with the full concatenated text.
 */
export const streamChatMessage = async (
  { message, userId, conversationHistory = [] },
  onChunk
) => {
  if (!message || message.trim().length === 0) {
    throw new Error("Message cannot be empty");
  }
  if (!userId) {
    throw new Error("User ID is required");
  }

  const messages = await buildChatMessages({ message, userId, conversationHistory });
  const groq = initializeGroq();

  const stream = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    messages,
    temperature: 0.7,
    max_tokens: 1024,
    stream: true,
  });

  let full = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) {
      full += delta;
      onChunk(delta);
    }
  }

  return full;
};
