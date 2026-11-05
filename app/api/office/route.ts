import { fail, json, route } from "@/lib/server/api";
import { parseNetwork, suggestNetwork } from "@/lib/server/network";
import { invalidateOffice, officeStatus } from "@/lib/server/office";
import { Setting } from "@/models/Setting";

/**
 * GET → { enforced, allowed } for everyone: is the office rule on, and is this device inside it.
 * Admins also get their own address, a suggested network to add, and the allowed list.
 */
export const GET = route(async (req, me) => {
  const { cfg, ip, allowed } = await officeStatus(req);
  if (me.role !== "admin") return json({ enforced: cfg.enforced, allowed });
  return json({ enforced: cfg.enforced, allowed, ip, suggestion: suggestNetwork(ip), networks: cfg.networks });
});

/** Admin: turn the rule on/off and set the allowed networks. Body: { enforced: boolean, networks: string[] } */
export const PUT = route(
  async (req) => {
    const b = await req.json();
    if (typeof b.enforced !== "boolean" || !Array.isArray(b.networks) || b.networks.length > 20) {
      return fail("Invalid request");
    }
    const networks: string[] = [];
    for (const raw of b.networks) {
      const net = parseNetwork(String(raw));
      if (!net) return fail(`"${String(raw).slice(0, 40)}" is not a valid IP address or network (like 203.0.113.5 or 192.168.1.0/24).`);
      if (!networks.includes(net)) networks.push(net);
    }
    if (b.enforced && networks.length === 0) {
      return fail("Add at least one office network first, otherwise nobody could punch in.");
    }
    await Setting.updateOne({ key: "office" }, { $set: { enforced: b.enforced, networks } }, { upsert: true });
    invalidateOffice();
    return json({ ok: true });
  },
  { admin: true },
);
