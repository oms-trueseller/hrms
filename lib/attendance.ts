"use client";

import useSWR from "swr";
import { api, refresh } from "./api";
import { dateKey, daysInMonth, fromIST, weekday } from "./time";
import type { HolidayMap } from "./holidays";
import type { Holiday, LeaveSpan, LongBreak, Session } from "./types";

/** Work policy: 8h net work per day, up to 1h of break allowed, 176h net per month. */
export const DAY_TARGET_MS = 8 * 3600_000;
export const BREAK_ALLOWED_MS = 3600_000;
export const MONTH_TARGET_MS = 176 * 3600_000;
export const SHORT_DAY_MS = 4 * 3600_000;

/**
 * Sessions for a date range (YYYY-MM-DD, inclusive). Open sessions are always included.
 * Admins can pass `userId` ("all" or an id); employees only ever receive their own.
 */
export function useAttendance(range: { from: string; to: string; userId?: string } | null, refreshInterval = 0) {
  // A null range means "nothing to load yet" (SWR skips a null key).
  let key: string | null = null;
  if (range) {
    const q = new URLSearchParams({ from: range.from, to: range.to });
    if (range.userId) q.set("userId", range.userId);
    key = `/api/attendance?${q}`;
  }
  const { data } = useSWR<{ sessions: Session[] }>(key, api, {
    keepPreviousData: true,
    refreshInterval,
  });
  return { sessions: data?.sessions ?? [], ready: !!data };
}

type Action = "punchIn" | "punchOut" | "startBreak" | "endBreak";

/** A day's total break above this (65 min) needs a reason when the break ends. Keep equal to lib/server/breaks.ts. */
export const BREAK_REASON_MS = 65 * 60_000;

/**
 * Throws with the server's message on failure. Admins can pass `userId` to start/end a break for an employee.
 * `reason` is needed when ending a break (or punching out on one) that takes the day's total past the limit.
 */
export async function attendanceAction(action: Action, userId?: string, reason?: string) {
  await api("/api/attendance", { method: "POST", body: { action, userId, reason, date: dateKey(Date.now()) } });
  await refresh("/api/attendance");
}

/**
 * The long-break reasons to show for one day's sessions, but only while that day's total break is still
 * over the limit. If the break time is later edited down to the limit or less (for example by an admin),
 * the note no longer applies, so it is hidden everywhere. It is kept in the database, so it shows again
 * if the break time goes back over the limit.
 */
export function activeReasons(sessions: Session[], now: number): LongBreak[] {
  const total = sessions.reduce((n, s) => n + breakMs(s, now), 0);
  return total > BREAK_REASON_MS ? sessions.flatMap((s) => s.longBreaks ?? []) : [];
}

/** Net worked ms per day (IST date) from finished sessions. */
export function workedByDate(sessions: Session[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sessions) if (s.punchOut) out[s.date] = (out[s.date] ?? 0) + workedMs(s, 0);
  return out;
}

export const activeSession = (sessions: Session[], userId: string) =>
  sessions.find((s) => s.userId === userId && !s.punchOut);

/** A break is running right now. */
export const onBreak = (s: Session) => !!s.breakStart;

/** Break time so far: finished breaks plus the one running now (if any). */
export function breakMs(s: Session, now: number): number {
  const running = s.breakStart ? Math.max(0, now - new Date(s.breakStart).getTime()) : 0;
  return s.breakMs + running;
}

/** Worked time excluding breaks. */
export function workedMs(s: Session, now: number): number {
  const end = s.punchOut ? new Date(s.punchOut).getTime() : now;
  return Math.max(0, end - new Date(s.punchIn).getTime() - breakMs(s, now));
}


export type DayStatus =
  | "Working"
  | "Full day"
  | "Short"
  | "Very short"
  | "On leave"
  | "Holiday"
  | "Weekend"
  | "Not in yet"
  | "Absent";

export interface DaySummary {
  date: string;
  userId?: string;
  status: DayStatus;
  /** Set when the admin marked this day as a holiday (name and the note employees see). */
  holiday?: Holiday;
  /**
   * Hours a holiday adds to the totals: 8h on a weekday holiday that counts hours, else 0. It is added to the
   * day's and the month's total time, on top of anything actually worked. It is not overtime and not a punch.
   */
  creditMs: number;
  sessions: Session[];
  firstIn?: string;
  lastOut?: string;
  /** Net worked time (breaks excluded). */
  workedMs: number;
  breakMs: number;
  /** On-site time: worked + break. */
  grossMs: number;
  /** Break taken beyond the 1h allowance. */
  breakOverMs: number;
  /** Net work expected on this day (8h on a working weekday, else 0). */
  expectedMs: number;
  /** worked − expected; null while the day is still in progress. */
  deltaMs: number | null;
}

export function summarizeDay(
  date: string,
  daySessions: Session[],
  leaves: LeaveSpan[],
  now: number,
  userId?: string,
  holiday?: Holiday,
): DaySummary {
  const sorted = [...daySessions].sort((a, b) => a.punchIn.localeCompare(b.punchIn));
  const worked = sorted.reduce((n, s) => n + workedMs(s, now), 0);
  const brk = sorted.reduce((n, s) => n + breakMs(s, now), 0);
  const active = sorted.some((s) => !s.punchOut);
  const dow = weekday(date);
  const weekend = dow === 0 || dow === 6;
  const onLeave = leaves.some((l) => l.status === "approved" && l.from <= date && date <= l.to);
  const isToday = date === dateKey(now);
  // Weekends and holidays expect nothing, so any work there is extra. An approved leave day also expects nothing
  // unless the employee comes in anyway: then the work covers the day (a full day is "on target",
  // not 8h of extra) and only time beyond 8h counts as extra. They are never marked short on a leave day.
  const weekdayLeave = onLeave && !weekend;
  const credit = holiday?.countHours && !weekend ? DAY_TARGET_MS : 0;
  const expected = weekend || holiday ? 0 : weekdayLeave ? Math.min(worked, DAY_TARGET_MS) : DAY_TARGET_MS;

  let status: DayStatus;
  if (sorted.length) {
    status = active
      ? "Working"
      : worked >= DAY_TARGET_MS
        ? "Full day"
        : holiday
          ? "Holiday" // came in for part of a holiday: never "short", the day expects nothing
          : weekdayLeave
            ? "On leave" // came in for part of an approved leave day
            : worked >= SHORT_DAY_MS
              ? "Short"
              : "Very short";
  } else if (holiday) status = "Holiday";
  else if (onLeave) status = "On leave";
  else if (weekend) status = "Weekend";
  else if (isToday) status = "Not in yet";
  else status = "Absent";

  const inProgress = status === "Working" || status === "Not in yet";
  return {
    date,
    userId,
    status,
    ...(holiday ? { holiday } : {}),
    creditMs: credit,
    sessions: sorted,
    firstIn: sorted[0]?.punchIn,
    lastOut: active ? undefined : sorted[sorted.length - 1]?.punchOut,
    workedMs: worked,
    breakMs: brk,
    grossMs: worked + brk,
    breakOverMs: Math.max(0, brk - BREAK_ALLOWED_MS),
    expectedMs: inProgress ? 0 : expected,
    deltaMs: inProgress ? null : worked - expected,
  };
}

/** Day-by-day rows for a month (YYYY-MM), newest first, never past today. */
export function buildMonth(
  month: string,
  userSessions: Session[],
  userLeaves: LeaveSpan[],
  now: number,
  holidays: HolidayMap = {},
): DaySummary[] {
  const today = dateKey(now);
  const days = daysInMonth(month);
  const rows: DaySummary[] = [];
  for (let d = days; d >= 1; d--) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    if (date > today) continue;
    rows.push(
      summarizeDay(date, userSessions.filter((s) => s.date === date), userLeaves, now, undefined, holidays[date]),
    );
  }
  return rows;
}

/**
 * Overtime building up right now: if the newest row is today and the person is still working past 8h,
 * the hours beyond 8h. Finished days are already counted in `summarizeMonth().extraMs`; a day in progress
 * is not, so admin views add this to show overtime as it happens.
 */
export function liveOvertimeMs(rows: DaySummary[], now: number): number {
  const today = rows[0];
  if (!today || today.date !== dateKey(now) || today.status !== "Working") return 0;
  return Math.max(0, today.workedMs - DAY_TARGET_MS);
}

export interface MonthSummary {
  /** Net time worked plus the hours holidays add (`creditMs`). This is what counts toward the 176h target. */
  workedMs: number;
  /** Hours added by holidays that count 8 hours; already included in `workedMs`. */
  creditMs: number;
  breakMs: number;
  grossMs: number;
  /** 176h monthly target. */
  targetMs: number;
  remainingMs: number;
  /** Net work expected for completed days so far (8h per working weekday, minus approved leave). */
  expectedSoFarMs: number;
  /** Time beyond 8h on completed days (weekend work counts fully as extra). */
  extraMs: number;
  /** Time under 8h on completed working days, absent days counting as 8h short. */
  shortMs: number;
  /** extra − short (= actual work − expectedSoFar; holiday hours are not counted): positive = ahead, negative = behind. */
  balanceMs: number;
  daysWorked: number;
  fullDays: number;
  shortDays: number;
  absentDays: number;
  leaveDays: number;
  breakOverDays: number;
  breakOverMs: number;
}

export function summarizeMonth(rows: DaySummary[]): MonthSummary {
  const sum = (f: (r: DaySummary) => number) => rows.reduce((n, r) => n + f(r), 0);
  const count = (s: DayStatus) => rows.filter((r) => r.status === s).length;
  const credit = sum((r) => r.creditMs);
  const worked = sum((r) => r.workedMs) + credit;
  const expected = sum((r) => r.expectedMs);
  return {
    workedMs: worked,
    creditMs: credit,
    breakMs: sum((r) => r.breakMs),
    grossMs: sum((r) => r.grossMs),
    targetMs: MONTH_TARGET_MS,
    remainingMs: Math.max(0, MONTH_TARGET_MS - worked),
    expectedSoFarMs: expected,
    // An in-progress day (delta null) never counts as extra or short.
    extraMs: sum((r) => Math.max(0, r.deltaMs ?? 0)),
    shortMs: sum((r) => Math.max(0, -(r.deltaMs ?? 0))),
    balanceMs: sum((r) => r.deltaMs ?? 0),
    // Completed days only: has punches and nothing still running.
    daysWorked: rows.filter((r) => r.sessions.length > 0 && r.status !== "Working").length,
    fullDays: count("Full day"),
    shortDays: count("Short") + count("Very short"),
    absentDays: count("Absent"),
    leaveDays: count("On leave"),
    breakOverDays: rows.filter((r) => r.breakOverMs > 0).length,
    breakOverMs: sum((r) => r.breakOverMs),
  };
}

export interface EntryInput {
  date: string; // YYYY-MM-DD
  inTime: string; // HH:MM (IST)
  /** Omit on a running session to keep it running (in time and break are still updated). */
  outTime?: string;
  breakMinutes?: number;
}

// Times typed by the user are interpreted as IST.
const entryBody = (e: EntryInput) => ({
  date: e.date,
  punchIn: fromIST(e.date, e.inTime).toISOString(),
  breakMinutes: e.breakMinutes ?? 0,
  ...(e.outTime ? { punchOut: fromIST(e.date, e.outTime).toISOString() } : {}),
});

/** Add a day's attendance by hand (admins can pass `userId` to add for an employee). Throws with the server's message. */
export async function addEntry(e: EntryInput, userId?: string) {
  await api("/api/attendance", { method: "POST", body: { action: "manual", userId, ...entryBody(e) } });
  await refresh("/api/attendance");
}

export async function updateEntry(id: string, e: EntryInput) {
  await api(`/api/attendance/${id}`, { method: "PATCH", body: entryBody(e) });
  await refresh("/api/attendance");
}

export async function deleteEntry(id: string) {
  await api(`/api/attendance/${id}`, { method: "DELETE" });
  await refresh("/api/attendance");
}
