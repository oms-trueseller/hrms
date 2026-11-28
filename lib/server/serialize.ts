/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Holiday, Leave, LeaveSpan, Session, User, UserListItem } from "@/lib/types";

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : undefined);

// Each serializer returns only the fields the UI reads. Pair every one with a matching
// `select` projection on the query so unused fields are never fetched from the database either.

/** Fields to select for toUser. */
export const USER_FIELDS = "name email role department designation phone createdAt";
export const USER_LIST_FIELDS = "name email role department designation createdAt";

export const toUser = (u: any): User => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  department: u.department ?? "",
  designation: u.designation ?? "",
  phone: u.phone ?? "",
  joinedAt: iso(u.createdAt)!,
});

export const toUserListItem = (u: any): UserListItem => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  department: u.department ?? "",
  designation: u.designation ?? "",
  joinedAt: iso(u.createdAt)!,
});

/** Fields to select for toSession. */
// `open` and `autoBreak` are read only to decide whether the automatic break is due; they are not sent on.
export const SESSION_FIELDS = "userId date punchIn punchOut open autoBreak breaks longBreaks";

export const toSession = (s: any): Session => {
  let breakMs = 0;
  let breakStart: string | undefined;
  let breakAuto = false;
  for (const b of s.breaks ?? []) {
    if (b.end) breakMs += new Date(b.end).getTime() - new Date(b.start).getTime();
    else {
      breakStart = iso(b.start);
      breakAuto = !!b.auto;
    }
  }
  return {
    id: String(s._id),
    userId: String(s.userId),
    date: s.date,
    punchIn: iso(s.punchIn)!,
    punchOut: iso(s.punchOut),
    breakMs,
    breakStart,
    ...(breakAuto ? { breakAuto } : {}),
    ...(s.longBreaks?.length
      ? {
          longBreaks: s.longBreaks.map((l: any) => ({
            at: iso(l.at)!,
            minutes: l.minutes,
            totalMinutes: l.totalMinutes,
            reason: l.reason,
          })),
        }
      : {}),
  };
};

/** Fields to select for toLeave (add `userId` for the admin list). */
export const LEAVE_FIELDS = "type from to reason status";

export const toLeave = (l: any, withUser = false): Leave => ({
  id: String(l._id),
  type: l.type,
  from: l.from,
  to: l.to,
  reason: l.reason,
  status: l.status,
  ...(withUser ? { userId: String(l.userId) } : {}),
});

/** Fields to select for toLeaveSpan. */
export const LEAVE_SPAN_FIELDS = "from to status type";

export const toLeaveSpan = (l: any, withUser = false): LeaveSpan => ({
  from: l.from,
  to: l.to,
  status: l.status,
  type: l.type,
  ...(withUser ? { userId: String(l.userId) } : {}),
});

/** Fields to select for toHoliday. */
export const HOLIDAY_FIELDS = "date name message countHours";

export const toHoliday = (h: any): Holiday => ({
  date: h.date,
  name: h.name,
  message: h.message ?? "",
  countHours: !!h.countHours,
});
