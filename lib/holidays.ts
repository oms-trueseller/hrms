"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { api, refresh } from "./api";
import type { Holiday } from "./types";

/** Holidays by date (YYYY-MM-DD), for looking up a day while building attendance rows. */
export type HolidayMap = Record<string, Holiday>;

/** Every holiday the admin has set, oldest first. Open to all signed-in users. */
export function useHolidays() {
  const { data } = useSWR<{ holidays: Holiday[] }>("/api/holidays", api);
  return { holidays: data?.holidays ?? [], ready: !!data };
}

/** The same list keyed by date. Stable between renders while the data is unchanged. */
export function useHolidayMap(): HolidayMap {
  const { holidays } = useHolidays();
  return useMemo(() => Object.fromEntries(holidays.map((h) => [h.date, h])), [holidays]);
}

/** Admin: mark a day as a holiday, or change the name / message of an existing one. Throws with the server's message. */
export async function saveHoliday(input: Holiday) {
  await api("/api/holidays", { method: "POST", body: input });
  await refresh("/api/holidays");
}

/** Admin: remove the holiday on a day. Throws with the server's message. */
export async function deleteHoliday(date: string) {
  await api(`/api/holidays/${date}`, { method: "DELETE" });
  await refresh("/api/holidays");
}
