import { networkInterfaces } from "node:os";
import { isPrivateV4, networkOfCidr } from "./network";

export interface LanNetwork {
  /** The network adapter, e.g. "Wi-Fi" or "Ethernet". */
  name: string;
  /** This computer's address on it, e.g. 192.168.1.6 (what phones type to open the app). */
  address: string;
  /** The whole network to allow, e.g. 192.168.1.0/24. */
  network: string;
}

/**
 * The private (Wi-Fi / office LAN) IPv4 networks this computer is connected to.
 * Only meaningful when the app runs on a computer inside the office: other devices on the same Wi-Fi reach
 * it through one of these networks, so the server sees them with an address inside it.
 */
export function serverNetworks(): LanNetwork[] {
  const out: LanNetwork[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const i of list ?? []) {
      if (String(i.family) !== "IPv4" && String(i.family) !== "4") continue;
      if (i.internal || !isPrivateV4(i.address)) continue;
      const network = networkOfCidr(i.cidr ?? `${i.address}/24`);
      if (network && !out.some((o) => o.network === network && o.address === i.address)) {
        out.push({ name, address: i.address, network });
      }
    }
  }
  return out;
}
