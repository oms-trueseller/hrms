"use client";

import useSWR from "swr";
import { api, refresh } from "./api";

export interface OfficeStatus {
  /** The "office network only" rule is switched on. */
  enforced: boolean;
  /** This device may punch in/out and take breaks (always true when the rule is off). */
  allowed: boolean;
  /** Admins only: this device's address as the server sees it. */
  ip?: string;
  /** Admins only: the network to add for "use my current network" (null if it can't be worked out). */
  suggestion?: string | null;
  /** Admins only: the allowed addresses / ranges. */
  networks?: string[];
}

/** Is the office rule on, and is this device inside it? Re-checked now and then (people move between networks). */
export function useOffice(): OfficeStatus | undefined {
  const { data } = useSWR<OfficeStatus>("/api/office", api, { refreshInterval: 60_000 });
  return data;
}

/** Admin: switch the rule on/off and set the allowed networks. Throws with the server's message on failure. */
export async function saveOffice(input: { enforced: boolean; networks: string[] }) {
  await api("/api/office", { method: "PUT", body: input });
  await refresh("/api/office");
}
