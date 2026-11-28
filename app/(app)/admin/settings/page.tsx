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
  const lan = office?.serverNetworks ?? [];
  const port = typeof window === "undefined" ? "" : window.location.port;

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
        {office?.ip?.includes(":") && (
          <p className="mt-2 text-xs text-muted">
            This is an <b>IPv6</b> address. A device changes its own IPv6 address every so often, so the button adds the whole
            network it belongs to (the <span className="font-mono">/64</span>) rather than this one address. If your office also
            uses IPv4, add that too (open this page again over IPv4, or add it by hand below).
          </p>
        )}
        {office?.local ? (
          <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-300">You are on the computer that runs this app</p>
            <p className="mt-1 text-xs text-muted">
              From here the server only sees <span className="font-mono">{office.ip}</span> (&ldquo;localhost&rdquo;): the computer
              talking to itself. That says nothing about your Wi-Fi, and this computer is always allowed. Phones and other computers
              reach the app through this computer&apos;s Wi-Fi address, so the server sees them with an address like{" "}
              <span className="font-mono">192.168.x.x</span>. Add the Wi-Fi network below: it covers <b>every</b> device on that
              Wi-Fi, so they do not need the same address. (Or open this page on the phone itself and press the button there.)
            </p>
            {lan.length === 0 ? (
              <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
                No Wi-Fi or office network found on this computer. Is it connected to the office Wi-Fi?
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-3">
                {lan.map((n) => (
                  <div key={n.network + n.address}>
                    <button className="btn btn-primary" disabled={busy || networks.includes(n.network)} onClick={() => add(n.network)}>
                      {networks.includes(n.network) ? `Added ${n.network}` : `Add ${n.network}`}
                    </button>
                    <p className="mt-1 text-xs text-muted">
                      {n.name} · phones open <span className="font-mono">http://{n.address}{port ? `:${port}` : ""}</span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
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
        )}
      </section>

      <section className="card mb-6">
        <SectionTitle>Does the office internet address keep changing?</SectionTitle>
        <p className="mt-3 text-sm text-muted">
          Most internet providers give the office a new public address whenever the router restarts, so a saved address soon stops
          matching. Don&apos;t save the address itself. Use a name that always points to the current one:
        </p>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted">
          <li>
            Make a free <b>dynamic DNS</b> name (for example at duckdns.org or noip.com) and enter it in the office router&apos;s
            &ldquo;Dynamic DNS&rdquo; settings. The router then keeps the name pointing at the current address. (No router
            option? Run the provider&apos;s small updater on a computer that stays on at the office.)
          </li>
          <li>
            Add that name below, like <span className="font-mono text-foreground">office.duckdns.org</span>. The server looks it up
            when someone punches in, so the rule follows the change. A new address can take a few minutes to be picked up.
          </li>
        </ol>
        <p className="mt-3 text-xs text-muted">
          Or ask your internet provider for a <b>static IP</b>. Then adding the one address is enough and it never changes.
        </p>
      </section>

      <section className="card p-0">
        <div className="px-5 py-4">
          <SectionTitle>Allowed networks</SectionTitle>
        </div>
        {networks.length === 0 ? (
          <p className="border-t border-border px-5 py-8 text-center text-sm text-muted">
            No networks yet. Add the office network above (or type an address or hostname below), then switch the rule on.
          </p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {networks.map((n) => (
              <li key={n} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <span className="font-mono text-sm">{n}</span>
                  {office?.resolved && n in office.resolved && (
                    <p className="mt-0.5 text-xs text-muted">
                      {office.resolved[n].length ? (
                        <>
                          currently <span className="font-mono text-foreground">{office.resolved[n].join(", ")}</span>
                        </>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">
                          no address found right now, so nobody can match this name until it works again
                        </span>
                      )}
                    </p>
                  )}
                </div>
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
            <label className="label" htmlFor="net">Add an address, range or hostname</label>
            <input
              id="net"
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              placeholder="203.0.113.5  ·  192.168.1.0/24  ·  office.duckdns.org"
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
