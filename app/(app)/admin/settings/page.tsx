"use client";

import { useState } from "react";
import AdminOnly from "@/components/AdminOnly";
import { PageHeader, SectionTitle } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { saveOffice, useOffice } from "@/lib/office";

/** Admin: only let employees punch in/out and take breaks from the office network. */
export default function OfficeNetworkPage() {
  const office = useOffice();
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const networks = office?.networks ?? [];
  const enforced = !!office?.enforced;

  async function save(next: { enforced: boolean; networks: string[] }) {
    setBusy(true);
    setError(null);
    try {
      await saveOffice(next);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(value: string) {
    const v = value.trim();
    if (!v || networks.includes(v)) return setEntry("");
    if (await save({ enforced, networks: [...networks, v] })) setEntry("");
  }

  return (
    <AdminOnly>
      <PageHeader
        title="Office network"
        subtitle="Make sure people punch in, punch out and take breaks only while they are at the office."
      />

      <section className="card mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl">
            <p className="font-semibold">Only allow attendance from the office network</p>
            <p className="mt-1 text-sm text-muted">
              When this is on, an employee can punch in, punch out, start or end a break (and fix their own entry) only from a
              device on the networks listed below. Admins can still do it for any employee from the Employees page.
            </p>
          </div>
          <button
            role="switch"
            aria-checked={enforced}
            aria-label="Only allow attendance from the office network"
            disabled={busy || !office}
            onClick={() => save({ enforced: !enforced, networks })}
            className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${enforced ? "bg-emerald-500" : "bg-foreground/20"}`}
          >
            <span
              className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${enforced ? "left-[22px]" : "left-0.5"}`}
            />
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </section>

      <section className="card mb-6">
        <SectionTitle>This device</SectionTitle>
        <p className="mt-3 text-sm text-muted">
          The server sees you at <span className="font-mono font-semibold text-foreground">{office?.ip || "…"}</span>
          {enforced && office && (
            <span
              className={`ml-2 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                office.allowed ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
              }`}
            >
              {office.allowed ? "inside the office network" : "outside the office network"}
            </span>
          )}
        </p>
        <p className="mt-2 text-xs text-muted">
          Open this page from a phone or computer that is connected to the <b>office Wi-Fi</b>, then press the button, so the right
          network is added. (If the app runs on the office computer, an address like 192.168.x.x adds the whole Wi-Fi; a
          public address adds that one internet connection.)
        </p>
        <button
          className="btn btn-primary mt-4"
          disabled={busy || !office?.suggestion || networks.includes(office.suggestion)}
          onClick={() => office?.suggestion && add(office.suggestion)}
        >
          {office?.suggestion && networks.includes(office.suggestion)
            ? "Already added"
            : office?.suggestion
              ? `Add my current network (${office.suggestion})`
              : "Add my current network"}
        </button>
      </section>

      <section className="card p-0">
        <div className="px-5 py-4">
          <SectionTitle>Allowed networks</SectionTitle>
        </div>
        {networks.length === 0 ? (
          <p className="border-t border-border px-5 py-8 text-center text-sm text-muted">
            No networks yet. Add the office network above (or type one below), then switch the rule on.
          </p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {networks.map((n) => (
              <li key={n} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="font-mono text-sm">{n}</span>
                <button
                  className="text-sm text-red-600 disabled:opacity-50"
                  disabled={busy || (enforced && networks.length === 1)}
                  title={enforced && networks.length === 1 ? "Switch the rule off before removing the last network" : undefined}
                  onClick={() => save({ enforced, networks: networks.filter((x) => x !== n) })}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-end gap-3 border-t border-border px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add(entry);
          }}
        >
          <div className="min-w-56 flex-1">
            <label className="label" htmlFor="net">Add by hand</label>
            <input
              id="net"
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              placeholder="203.0.113.5   or   192.168.1.0/24"
              className="input font-mono"
              autoComplete="off"
            />
          </div>
          <button className="btn" disabled={busy || !entry.trim()}>Add</button>
        </form>
      </section>
    </AdminOnly>
  );
}
