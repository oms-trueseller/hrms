import { DATE_RE, fail, isRealDate, json, route } from "@/lib/server/api";
import { HOLIDAY_FIELDS, toHoliday } from "@/lib/server/serialize";
import { Holiday } from "@/models/Holiday";

/**
 * GET [?from=YYYY-MM-DD&to=YYYY-MM-DD] → { holidays: [{ date, name, message }] }, oldest first.
 * Open to every signed-in user: employees see the same holidays and notes the admin set.
 */
export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const from = q.get("from");
  const to = q.get("to");
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) return fail("from/to must be YYYY-MM-DD");

  const filter: Record<string, unknown> = {};
  if (from || to) filter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const rows = await Holiday.find(filter).select(HOLIDAY_FIELDS).sort({ date: 1 }).limit(1000).lean();
  return json({ holidays: rows.map(toHoliday) });
});

/**
 * Admin: mark a day as a holiday, or change its name / note if it already is one.
 * Body: { date: YYYY-MM-DD, name: string, message?: string, countHours?: boolean }
 * `countHours`: add 8 hours to that day's and the month's total time (weekdays only). Off when left out.
 */
export const POST = route(
  async (req, me) => {
    const b = await req.json();
    const date = String(b.date ?? "");
    const name = String(b.name ?? "").trim();
    const message = String(b.message ?? "").trim();
    if (b.countHours !== undefined && typeof b.countHours !== "boolean") return fail("countHours must be true or false.");
    const countHours = b.countHours === true;
    if (!isRealDate(date)) return fail("Pick a valid date.");
    if (!name) return fail("Give the holiday a name, for example Diwali.");
    if (name.length > 80) return fail("The name can be at most 80 characters.");
    if (message.length > 300) return fail("The message can be at most 300 characters.");

    await Holiday.updateOne({ date }, { $set: { name, message, countHours }, $setOnInsert: { createdBy: me.id } }, { upsert: true });
    return json({ ok: true }, 201);
  },
  { admin: true },
);
