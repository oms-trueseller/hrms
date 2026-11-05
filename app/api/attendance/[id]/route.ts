import { isValidObjectId } from "mongoose";
import { DATE_RE, fail, json, route } from "@/lib/server/api";
import { findOverlap, istToday, parseEntry } from "@/lib/server/manual";
import { officeGuard } from "@/lib/server/office";
import { Attendance } from "@/models/Attendance";

/**
 * Edit a session. Body: { date, punchIn, punchOut?, breakMinutes? }.
 * - With punchOut: replaces the session's times and break (closes it if it was running).
 * - Without punchOut, on a running session: the in time and (optionally) the break total are changed;
 *   it keeps running. A break that is in progress right now is left as is.
 *
 * Admins can edit any employee's session on any date. Employees can edit only their own session
 * for today, or their own session left running from an earlier day (so it can be closed).
 */
export const PATCH = route(async (req, me, ctx: RouteContext<"/api/attendance/[id]">) => {
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return fail("Invalid request");
  const body = await req.json();

  const existing = await Attendance.findById(id).select("userId date punchOut breaks")
    .lean<{ userId: unknown; date: string; punchOut?: Date; breaks?: { start: Date; end?: Date }[] }>();
  const admin = me.role === "admin";
  if (!existing || (!admin && String(existing.userId) !== me.id)) return fail("Entry not found.", 404);

  const running = !existing.punchOut;
  if (!admin) {
    const today = istToday();
    const ok =
      (existing.date === today && (body.date ?? today) === today) || (running && body.date === existing.date);
    if (!ok) return fail("You can only edit today's entry here. Ask an admin to change other dates.", 403);
  }

  const owner = String(existing.userId);

  // Office rule: changing your own attendance needs the office network; an admin fixing someone else's does not.
  if (owner === me.id) {
    const blocked = await officeGuard(req);
    if (blocked) return blocked;
  }

  if (running && !body.punchOut) {
    const punchIn = new Date(String(body.punchIn ?? ""));
    const date = String(body.date ?? "");
    if (!DATE_RE.test(date) || isNaN(punchIn.getTime())) return fail("Enter a valid in time.");
    const now = new Date();
    if (punchIn >= now) return fail("In time must be in the past.");
    if (await findOverlap(owner, { date, punchIn, punchOut: now, breaks: [] }, id)) {
      return fail("This overlaps another entry on the same day.", 409);
    }
    let finishedBreak: { start: Date; end: Date }[] | null = null; // null = leave the breaks alone
    if (body.breakMinutes !== undefined) {
      const breakMin = Number(body.breakMinutes);
      if (!Number.isFinite(breakMin) || breakMin < 0) return fail("Break must be 0 or more minutes.");
      // The Edit dialog always sends the break minutes, even when only the in time was changed. Only an
      // actually different number is a break edit; otherwise the breaks (and the automatic 1 pm break) stay as they are.
      const currentMin = Math.round(
        (existing.breaks ?? []).reduce((n, b) => n + (b.end ? new Date(b.end).getTime() - new Date(b.start).getTime() : 0), 0) / 60_000,
      );
      if (breakMin !== currentMin) {
        // Replace the finished breaks with one block; keep a break that is in progress right now.
        const inProgress = (existing.breaks ?? []).filter((b) => !b.end);
        const limit = inProgress[0] ? new Date(inProgress[0].start).getTime() : now.getTime();
        const available = limit - punchIn.getTime();
        if (breakMin * 60_000 > available) return fail("Break cannot be longer than the time since the in time.");
        const start = punchIn.getTime() + (available - breakMin * 60_000) / 2;
        finishedBreak = breakMin > 0 ? [{ start: new Date(start), end: new Date(start + breakMin * 60_000) }] : [];
      }
    }
    // One atomic update that works on the breaks as they are *now*. (Reading them here and writing a whole new
    // list back would wipe a break that was added in between, such as the automatic 1 pm break.)
    // It swaps the finished breaks for the new block and keeps any break that has no end time.
    await Attendance.updateOne({ _id: id }, [
      {
        $set: {
          date,
          punchIn,
          manual: true,
          ...(finishedBreak
            ? {
                // Someone set the break time by hand, so it counts as handled: never add the automatic
                // 1 pm break on top of it afterwards.
                autoBreak: true,
                breaks: {
                  $concatArrays: [
                    { $literal: finishedBreak },
                    {
                      $filter: {
                        input: { $ifNull: ["$breaks", []] },
                        as: "b",
                        cond: { $not: [{ $gt: ["$$b.end", null] }] }, // no end time yet = still running
                      },
                    },
                  ],
                },
              }
            : {}),
        },
      },
    ], { updatePipeline: true }); // the UI reloads afterwards; nothing to send back
    return json({ ok: true });
  }

  const e = parseEntry(body);
  if (typeof e === "string") return fail(e);
  if (await findOverlap(owner, e, id)) return fail("This overlaps another entry on the same day.", 409);
  await Attendance.updateOne({ _id: id }, { $set: { ...e, manual: true }, $unset: { open: "" } });
  return json({ ok: true });
});

/** Delete one of your own finished sessions. */
export const DELETE = route(async (req, me, ctx: RouteContext<"/api/attendance/[id]">) => {
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return fail("Invalid request");
  const filter = me.role === "admin" ? { _id: id } : { _id: id, userId: me.id };
  if (me.role !== "admin") {
    const blocked = await officeGuard(req); // an employee deleting their own entry
    if (blocked) return blocked;
  }
  const r = await Attendance.deleteOne({ ...filter, punchOut: { $exists: true } });
  return r.deletedCount ? json({ ok: true }) : fail("Entry not found, or it is still running.", 404);
});
