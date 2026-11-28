import { Setting } from "@/models/Setting";
import { json } from "./api";
import { expandNetworks } from "./hostnames";
import { clientIp, ipInNetworks, isLoopback } from "./network";

export interface OfficeConfig {
  enforced: boolean;
  networks: string[];
}

// Read often (every attendance action), changed rarely: keep it for a few seconds.
const TTL_MS = 15_000;
const g = globalThis as unknown as { _office?: { cfg: OfficeConfig; expires: number } };

export async function getOffice(): Promise<OfficeConfig> {
  if (g._office && g._office.expires > Date.now()) return g._office.cfg;
  const doc = await Setting.findOne({ key: "office" }).select("enforced networks").lean<Partial<OfficeConfig>>();
  const cfg = { enforced: !!doc?.enforced, networks: doc?.networks ?? [] };
  g._office = { cfg, expires: Date.now() + TTL_MS };
  return cfg;
}

export const invalidateOffice = () => {
  g._office = undefined;
};

/** Is this request allowed to do attendance actions under the current rule? */
export async function officeStatus(req: Request) {
  const cfg = await getOffice();
  const ip = clientIp(req);
  // The server computer itself (loopback) counts as being in the office. Hostnames in the list are
  // looked up here (cached), so an office whose internet address changes keeps working.
  const allowed = !cfg.enforced || isLoopback(ip) || ipInNetworks(ip, await expandNetworks(cfg.networks));
  return { cfg, ip, allowed };
}

/** Returns a 403 response when the office rule is on and this request is from outside it, otherwise null. */
export async function officeGuard(req: Request): Promise<Response | null> {
  const { allowed } = await officeStatus(req);
  if (allowed) return null;
  return json(
    {
      error: "You can punch in/out and take breaks only from the office network. Please connect to the office Wi-Fi.",
      code: "OUTSIDE_OFFICE",
    },
    403,
  );
}
