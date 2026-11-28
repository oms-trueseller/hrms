import { DATE_RE, fail, json, route } from "@/lib/server/api";
import { Holiday } from "@/models/Holiday";

/** Admin: take the holiday off this day (it becomes a normal working day again). */
export const DELETE = route(
  async (_req, _me, ctx: RouteContext<"/api/holidays/[date]">) => {
    const { date } = await ctx.params;
    if (!DATE_RE.test(date)) return fail("Invalid date");
    const res = await Holiday.deleteOne({ date });
    return res.deletedCount ? json({ ok: true }) : fail("There is no holiday on that day.", 404);
  },
  { admin: true },
);
