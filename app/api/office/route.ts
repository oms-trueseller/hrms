import { fail, json, route } from "@/lib/server/api";
import { resolveHost, resolveHosts } from "@/lib/server/hostnames";
import { serverNetworks } from "@/lib/server/lan";
import { isHostname, isLoopback, isLoopbackEntry, parseNetwork, suggestNetwork } from "@/lib/server/network";
import { getOffice, invalidateOffice, officeStatus } from "@/lib/server/office";
import { Setting } from "@/models/Setting";

/**
 * GET → { enforced, allowed } for everyone: is the office rule on, and is this device inside it.
 * Admins also get their own address, a suggested network to add, the allowed list, and for every hostname
 * in that list the addresses it points to right now (`resolved`).
 * When the admin is on the server computer itself (localhost) the address says nothing about the Wi-Fi, so they
 * also get the networks that computer is on (`serverNetworks`), which is what phones on the same Wi-Fi match.
 */
export const GET = route(async (req, me) => {
  const { cfg, ip, allowed } = await officeStatus(req);
  if (me.role !== "admin") return json({ enforced: cfg.enforced, allowed });
  const local = isLoopback(ip);
  return json({
    enforced: cfg.enforced,
    allowed,
    ip,
    local,
    ...(local ? { serverNetworks: serverNetworks() } : {}),
    suggestion: suggestNetwork(ip),
    networks: cfg.networks,
    resolved: await resolveHosts(cfg.networks),
  });
});

/**
 * Admin: turn the rule on/off and set the allowed networks. Body: { enforced: boolean, networks: string[] }
 * Each entry is an IPv4 / IPv6 address or range, or a hostname (for an office whose internet address changes).
 */
export const PUT = route(
  async (req) => {
    const b = await req.json();
    if (typeof b.enforced !== "boolean" || !Array.isArray(b.networks) || b.networks.length > 20) {
      return fail("Invalid request");
    }
    const networks: string[] = [];
    for (const raw of b.networks) {
      const net = parseNetwork(String(raw));
      if (!net) {
        return fail(
          `"${String(raw).slice(0, 40)}" is not a valid IP address, network or hostname (like 203.0.113.5, 192.168.1.0/24 or office.duckdns.org).`,
        );
      }
      if (isLoopbackEntry(net)) {
        return fail(
          `"${net}" is this computer's own address, which is always allowed. Add the office Wi-Fi network instead (for example 192.168.1.0/24).`,
        );
      }
      if (!networks.includes(net)) networks.push(net);
    }
    // A newly added hostname must exist right now, which catches typos. Names already saved are not re-checked,
    // so a DNS hiccup never stops the admin from changing other settings.
    const known = (await getOffice()).networks;
    for (const net of networks) {
      if (isHostname(net) && !known.includes(net) && (await resolveHost(net)).length === 0) {
        return fail(`Could not find an IP address for "${net}". Check the spelling and that its dynamic DNS is up to date.`);
      }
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
