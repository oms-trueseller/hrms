"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import DayTable from "@/components/DayTable";
import PunchCard from "@/components/PunchCard";
import { IconCalendar, IconTarget, IconTimer, IconTrend } from "@/components/icons";
import { PageHeader, SectionTitle, Stat } from "@/components/ui";
import {
  activeSession,
  buildMonth,
  summarizeDay,
  type DaySummary,
  attendanceAction,
  onBreak,
  useAttendance,
  workedMs,
  breakMs,
  summarizeMonth,
  activeReasons,
  BREAK_REASON_MS,
} from "@/lib/attendance";
import { useAuth } from "@/lib/auth";
import { useHolidayMap } from "@/lib/holidays";
import { useLeaveSpans } from "@/lib/leaves";
import { useOffice } from "@/lib/office";
import { ApiError, errorMessage, refresh } from "@/lib/api";
import ReasonDialog from "@/components/ReasonDialog";
import { dateKey, formatDate, formatDelta, formatHM, formatLongDate, formatTime, hourIST, monthKey, addDays, weekday, useNow } from "@/lib/time";

export default function Dashboard() {
  const { user } = useAuth();
  const now = useNow();
  const today = dateKey(now);
  const weekStart = addDays(today, -((weekday(today) + 6) % 7)); // Monday
  const monthStart = `${monthKey(now)}-01`;
  // Re-checked every 30s so a break started by the server (the 1 pm auto break) or by an admin shows up by itself.
  const { sessions: mine } = useAttendance(
    {
      from: weekStart < monthStart ? weekStart : monthStart,
      to: today,
    },
    30_000,
  );
  const myLeaves = useLeaveSpans();
  const holidays = useHolidayMap();
  const office = useOffice();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set while the "why was the break long?" dialog is open.
  const [ask, setAsk] = useState<"endBreak" | "punchOut" | null>(null);

  // The 1:00 pm break starts on the server. If this page is already open when the time passes, reload
  // the attendance so the break shows up straight away instead of waiting for the next refresh.
  // Check a few seconds after 1:00 pm: this computer's clock can be slightly ahead of the server's.
  const afterAutoBreak = hourIST(now - 5_000) >= 13;
  useEffect(() => {
    if (afterAutoBreak) refresh("/api/attendance");
  }, [afterAutoBreak]);

  if (!user) return null;
  const active = activeSession(mine, user.id);

  /** Runs a punch/break action. Ending a long break asks for a reason first. */
  async function act(a: Parameters<typeof attendanceAction>[0]) {
    const endsBreak = a === "endBreak" || (a === "punchOut" && !!active && onBreak(active));
    if (endsBreak && todayBreak > BREAK_REASON_MS && (a === "endBreak" || a === "punchOut")) return setAsk(a);
    setBusy(true);
    setError(null);
    try {
      await attendanceAction(a);
    } catch (e) {
      // The server may judge the break slightly longer than the screen did.
      if (e instanceof ApiError && e.code === "REASON_REQUIRED" && (a === "endBreak" || a === "punchOut")) setAsk(a);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const todaySessions = mine.filter((s) => s.date === today);
  const todayMs = todaySessions.reduce((n, s) => n + workedMs(s, now), 0);
  const todayBreak = todaySessions.reduce((n, s) => n + breakMs(s, now), 0);
  const breaking = !!active && onBreak(active);

  // Week (Mon–Sun) total and month attendance.
  const weekWorkedMs = mine.filter((s) => s.date >= weekStart).reduce((n, s) => n + workedMs(s, now), 0);
  const monthRows = buildMonth(monthKey(now), mine, myLeaves, now, holidays);
  const month = summarizeMonth(monthRows);

  // Only this week: Monday up to today, newest first. Built day by day so a week that spans two months still works.
  const thisWeek: DaySummary[] = [];
  for (let d = today; d >= weekStart; d = addDays(d, -1)) {
    thisWeek.push(summarizeDay(d, mine.filter((s) => s.date === d), myLeaves, now, undefined, holidays[d]));
  }
  // Hours that holidays add: today's (for the Today card) and this week's (for the This week card).
  const todayCredit = thisWeek[0]?.creditMs ?? 0;
  const weekMs = weekWorkedMs + thisWeek.reduce((n, r) => n + r.creditMs, 0);
  // Today is a holiday: show its note. Otherwise just point at the next one (if any).
  const todayHoliday = holidays[today];
  const nextHoliday = todayHoliday
    ? undefined
    : Object.values(holidays)
        .filter((h) => h.date > today)
        .sort((a, b) => a.date.localeCompare(b.date))[0];
  const hour = hourIST(now);
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        title={`${greeting}, ${user.name.split(" ")[0]}`}
        subtitle={formatLongDate(now)}
      />

      {todayHoliday && (
        <section
          role="status"
          className="mb-6 flex items-start gap-4 rounded-xl border border-violet-500/30 bg-violet-500/10 px-5 py-4"
        >
          <span aria-hidden="true" className="text-2xl leading-none">🎉</span>
          <div className="min-w-0">
            <p className="font-semibold text-violet-700 dark:text-violet-300">Today is a holiday · {todayHoliday.name}</p>
            {todayHoliday.message && <p className="mt-1 whitespace-pre-line text-sm text-foreground">{todayHoliday.message}</p>}
            <p className="mt-1 text-xs text-muted">
              {todayCredit > 0
                ? `${formatHM(todayCredit)} is added to your total time for today. If you do work, it comes on top as overtime.`
                : "No 8h target today. If you do work, all of it counts as overtime."}
            </p>
          </div>
        </section>
      )}
      {nextHoliday && (
        <p className="-mt-3 mb-6 text-sm text-muted">
          Next holiday: <span className="font-medium text-foreground">{nextHoliday.name}</span> · {formatDate(nextHoliday.date)}
        </p>
      )}

      <PunchCard
        state={!active ? "out" : breaking ? "break" : "working"}
        since={active ? formatTime(active.punchIn) : undefined}
        breakSince={active?.breakStart ? formatTime(active.breakStart) : undefined}
        breakAuto={active?.breakAuto}
        autoBreakNote={!afterAutoBreak ? "A break starts automatically at 1:00 pm. Tap End break when you are back." : undefined}
        workedMs={todayMs}
        breakMs={todayBreak}
        busy={busy}
        locked={
          office?.enforced && !office.allowed
            ? "You are not on the office network. Punch in/out and breaks work only from the office Wi-Fi, so please connect to it."
            : undefined
        }
        error={error}
        reasons={activeReasons(todaySessions, now)}
        onAction={act}
      />
      {ask && (
        <ReasonDialog
          totalMs={todayBreak}
          confirmLabel={ask === "punchOut" ? "Punch out" : "End break"}
          onSubmit={async (reason) => {
            await attendanceAction(ask, undefined, reason);
            setAsk(null);
          }}
          onClose={() => setAsk(null)}
        />
      )}

      <section className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Today"
          value={formatHM(todayMs + todayCredit)}
          hint={`${todaySessions.length} session(s)${todayCredit > 0 ? ` · incl. ${formatHM(todayCredit)} holiday` : ""}`}
          icon={<IconTimer />}
          color="sky"
        />
        <Stat label="This week" value={formatHM(weekMs)} icon={<IconCalendar />} color="cyan" />
        <Stat
          label="This month"
          value={formatHM(month.workedMs)}
          hint={`of 176h · ${formatHM(month.remainingMs)} to go${month.creditMs > 0 ? ` · incl. ${formatHM(month.creditMs)} holiday` : ""}`}
          icon={<IconTarget />}
          color={month.remainingMs === 0 ? "emerald" : "blue"}
        />
        <Stat
          label="Month balance"
          value={formatDelta(month.balanceMs)}
          hint="vs 8h on each completed working day"
          icon={<IconTrend />}
          color={month.balanceMs >= 0 ? "emerald" : "rose"}
          tone={month.balanceMs > 0 ? "good" : month.balanceMs < 0 ? "bad" : undefined}
        />
      </section>

      <section className="card p-0">
        <div className="flex items-center justify-between px-5 py-4">
          <SectionTitle>This week</SectionTitle>
          <Link href="/history" className="text-sm font-medium text-accent">
            Full history →
          </Link>
        </div>
        <DayTable rows={thisWeek} now={now} />
      </section>
    </>
  );
}
