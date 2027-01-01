import crypto from "crypto";
import bcryptjs from "bcryptjs";
import prisma from "../../config/db.js";
import { formatResponse } from "../../utils/response.js";

// One shared account that anyone can enter without credentials.
const GUEST_EMAIL = "guest@expenly.demo";
const GUEST_NAME = "Guest User";
const RESET_AFTER_MS = 60 * 60 * 1000; // restore the sample data at most once an hour

const guestSelect = { id: true, name: true, email: true, role: true, createdAt: true };

// [monthsAgo, day, title, amount, tag, notes]
const SAMPLE_EXPENSES = [
  [0, 1, "House rent", 15000, "Rent", "Monthly rent"],
  [0, 2, "Weekly groceries", 2350, "Groceries", "Vegetables, rice and dal"],
  [0, 4, "Netflix subscription", 649, "Subscriptions"],
  [0, 6, "Petrol", 1500, "Fuel"],
  [0, 9, "Dinner with friends", 1840, "Food & Dining", "Birthday treat"],
  [0, 12, "Electricity bill", 1720, "Electricity"],
  [0, 15, "Cab to airport", 890, "Cab / Taxi"],
  [0, 19, "Running shoes", 3499, "Shopping"],
  [0, 23, "Coffee", 280, "Coffee & Tea"],
  [1, 1, "House rent", 15000, "Rent", "Monthly rent"],
  [1, 5, "Broadband bill", 999, "Internet"],
  [1, 8, "Monthly groceries", 4200, "Groceries"],
  [1, 14, "Gym membership", 1800, "Fitness"],
  [1, 18, "Movie night", 760, "Movies"],
  [1, 25, "Health insurance", 2600, "Insurance"],
  [2, 1, "House rent", 15000, "Rent", "Monthly rent"],
  [2, 7, "Online course", 1299, "Education"],
  [2, 13, "Medicines", 640, "Medical"],
  [2, 20, "Gift for sister", 2000, "Gifts"],
];

const buildSampleExpenses = (userId, tags) => {
  const tagIds = new Map(tags.map((tag) => [tag.name, tag.id]));
  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000); // calendar date in India

  return SAMPLE_EXPENSES.map(([monthsAgo, day, title, amount, tag, notes]) => ({
    title,
    amount,
    notes,
    userId,
    tagId: tagIds.get(tag),
    // Never date this month's samples in the future
    expenseDate: new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth() - monthsAgo,
        monthsAgo === 0 ? Math.min(day, today.getUTCDate()) : day
      )
    ),
  }));
};

const findOrCreateGuest = async () => {
  const find = () => prisma.user.findUnique({ where: { email: GUEST_EMAIL }, select: guestSelect });

  const existing = await find();
  if (existing) return existing;

  try {
    return await prisma.user.create({
      data: {
        name: GUEST_NAME,
        email: GUEST_EMAIL,
        // Random and never stored, so nobody can sign in as the guest with a password
        password: await bcryptjs.hash(crypto.randomBytes(32).toString("hex"), 10),
        updatedAt: new Date(0), // marks the sample data as due
      },
      select: guestSelect,
    });
  } catch (error) {
    if (error.code === "P2002") return find(); // created by a simultaneous request
    throw error;
  }
};

/**
 * Get the shared guest user, restoring its sample expenses when they are due.
 */
export const enterAsGuest = async () => {
  const guest = await findOrCreateGuest();

  await prisma.$transaction(async (tx) => {
    // updatedAt records the last reset. Claiming it here means only one of
    // several simultaneous requests does the reset.
    const claimed = await tx.user.updateMany({
      where: { id: guest.id, updatedAt: { lt: new Date(Date.now() - RESET_AFTER_MS) } },
      data: { name: GUEST_NAME },
    });
    if (claimed.count === 0) return;

    const tags = await tx.tag.findMany({ select: { id: true, name: true } });
    await tx.expense.deleteMany({ where: { userId: guest.id } });
    await tx.expense.createMany({ data: buildSampleExpenses(guest.id, tags) });
  });

  return formatResponse(true, "Welcome! You're browsing as a guest", { ...guest, isGuest: true });
};
