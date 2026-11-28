"use client";

import { useState, type FormEvent } from "react";
import AdminOnly from "@/components/AdminOnly";
import { Badge, Empty, PageHeader, SectionTitle } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { deleteHoliday, saveHoliday, useHolidays } from "@/lib/holidays";
import { dateKey, formatDate, useNow, weekday } from "@/lib/time";
import type { Holiday } from "@/lib/types";

const NAME_MAX = 80;
const MESSAGE_MAX = 300;

/** Admin: mark days as holidays and set the message employees see on those days. */
export default function HolidaysPage() {
  const { holidays, ready } = useHolidays();
  const today = dateKey(useNow(false));
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  // Most holidays are paid ones, so the box starts on Yes.
  const [countHours, setCountHours] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = holidays.find((h) => h.date === date);
  // Hours are only added on weekdays: a Saturday or Sunday is already a day off.
  const isWeekend = !!date && [0, 6].includes(weekday(date));
  const upcoming = holidays.filter((h) => h.date >= today); // already oldest first
  const past = holidays.filter((h) => h.date < today).reverse(); // most recent first

  function reset() {
    setDate("");
    setName("");
    setMessage("");
    setCountHours(true);
    setError(null);
  }

  function edit(h: Holiday) {
    setDate(h.date);
    setName(h.name);
    setMessage(h.message);
    setCountHours(h.countHours);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveHoliday({ date, name: name.trim(), message: message.trim(), countHours });
      reset();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(h: Holiday) {
    if (!confirm(`Remove the holiday "${h.name}" on ${formatDate(h.date)}? It becomes a normal working day again.`)) return;
    setBusy(true);
    setError(null);
    try {
      await deleteHoliday(h.date);
      if (date === h.date) reset();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const row = (h: Holiday) => (
    <li key={h.date} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{formatDate(h.date)}</span>
          <Badge tone="violet">{h.name}</Badge>
          <span className="text-xs text-muted">
            {!h.countHours ? "no hours added" : [0, 6].includes(weekday(h.date)) ? "weekend: no hours added" : "counts 8h"}
          </span>
        </p>
        {h.message && <p className="mt-1 whitespace-pre-line text-sm text-muted">{h.message}</p>}
      </div>
      <div className="flex gap-4 text-sm">
        <button className="font-medium text-accent disabled:opacity-50" disabled={busy} onClick={() => edit(h)}>
          Edit
        </button>
        <button className="text-red-600 disabled:opacity-50" disabled={busy} onClick={() => remove(h)}>
          Remove
        </button>
      </div>
    </li>
  );

  return (
    <AdminOnly>
      <PageHeader
        title="Holidays"
        subtitle="Mark a day as a holiday and set the message employees see on that day."
      />

      <form onSubmit={submit} className="card mb-6">
        <SectionTitle>{existing ? "Update holiday" : "Add a holiday"}</SectionTitle>
        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div>
            <label className="label" htmlFor="hol-date">Date</label>
            <input
              id="hol-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input w-auto"
            />
          </div>
          <div>
            <label className="label" htmlFor="hol-name">Name</label>
            <input
              id="hol-name"
              required
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Diwali"
              className="input"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="mt-4">
          <label className="label" htmlFor="hol-message">Message for employees (optional)</label>
          <textarea
            id="hol-message"
            rows={3}
            maxLength={MESSAGE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="The office is closed today. Happy Diwali to you and your family!"
            className="input resize-y"
          />
          <p className="mt-1 text-right text-xs text-muted">{message.length}/{MESSAGE_MAX}</p>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-background/50 p-4">
          <div className="max-w-xl">
            <p className="text-sm font-medium">Count 8 hours for this holiday?</p>
            <p className="mt-1 text-xs text-muted">
              <b>Yes:</b> everyone gets 8 hours added to that day&apos;s total time, and to the month&apos;s total, without punching in.
              <b> No:</b> nothing is added. Either way nobody is expected to work that day, and any time someone does work counts
              as overtime.
            </p>
            {isWeekend && countHours && (
              <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                This date is a weekend, which is already a day off, so no hours will be added.
              </p>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={countHours}
            aria-label="Count 8 hours for this holiday"
            onClick={() => setCountHours(!countHours)}
            className="flex shrink-0 items-center gap-3"
          >
            <span className="text-sm font-medium">{countHours ? "Yes" : "No"}</span>
            <span className={`relative h-7 w-12 rounded-full transition ${countHours ? "bg-emerald-500" : "bg-foreground/20"}`}>
              <span
                className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${countHours ? "left-[22px]" : "left-0.5"}`}
              />
            </span>
          </button>
        </div>
        {existing && (
          <p className="mt-2 text-xs text-muted">This date already has a holiday: saving replaces its name, message and setting.</p>
        )}
        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn btn-primary" disabled={busy || !date || !name.trim()}>
            {existing ? "Update holiday" : "Add holiday"}
          </button>
          {(date || name || message || !countHours) && (
            <button type="button" className="btn" disabled={busy} onClick={reset}>
              Clear
            </button>
          )}
        </div>
      </form>

      <section className="card mb-6 p-0">
        <div className="px-5 py-4">
          <SectionTitle>Upcoming holidays</SectionTitle>
        </div>
        {!ready ? (
          <div className="border-t border-border"><Empty>Loading…</Empty></div>
        ) : upcoming.length === 0 ? (
          <div className="border-t border-border"><Empty>No upcoming holidays. Add one above.</Empty></div>
        ) : (
          <ul className="divide-y divide-border border-t border-border">{upcoming.map(row)}</ul>
        )}
      </section>

      {past.length > 0 && (
        <details className="card p-0">
          <summary className="cursor-pointer px-5 py-4 font-semibold">Past holidays ({past.length})</summary>
          <ul className="divide-y divide-border border-t border-border">{past.map(row)}</ul>
        </details>
      )}
    </AdminOnly>
  );
}
