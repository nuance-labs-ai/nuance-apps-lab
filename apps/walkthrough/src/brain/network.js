/**
 * Which of this computer's addresses a device on the same network can reach.
 *
 * A device in someone's hand reaches this computer by the address it has on
 * the network they share: Wi-Fi, a cable, a phone's hotspot. Such an address
 * is IPv4, is one of the three private ranges, and belongs to an interface
 * that has hardware behind it. A tunnel (a VPN, a mesh network) has none,
 * and says so with a hardware address of all zeros; what is at its far end
 * is not in the room. An IPv6 address is left out: a link-local one cannot
 * be written in an address a browser takes, and a global one may be reached
 * from outside the network.
 *
 * With more than one such address, the one the computer's own traffic
 * leaves by comes first: it is the network the person is on. That is asked
 * of the system with a UDP socket that is pointed at an address and sends
 * nothing.
 */
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";

/** The private ranges: 10/8, 172.16/12, 192.168/16. */
const PRIVATE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
/** The hardware address of an interface that has no hardware: a tunnel, the loopback. */
const NO_HARDWARE = "00:00:00:00:00:00";
/** An address that is routed nowhere (RFC 5737), for asking which way out the system would take. */
const ELSEWHERE = "192.0.2.1";
/** The loopback: where a sharing listens when it is tried on this computer alone. */
export const LOOPBACK = "127.0.0.1";

/**
 * @typedef {{address: string, name: string}} Reachable an address of this computer on a network it shares with
 *   other devices, and the interface that has it
 */

/**
 * @param {ReturnType<typeof networkInterfaces>} [interfaces]
 * @returns {Reachable[]} in the order the system lists them
 */
export function addressesOf(interfaces = networkInterfaces()) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces ?? {})) {
    for (const one of list ?? []) {
      const v4 = one.family === "IPv4" || one.family === 4;
      if (!v4 || one.internal || one.mac === NO_HARDWARE || !PRIVATE.test(one.address)) continue;
      if (!found.some((seen) => seen.address === one.address)) found.push({ address: one.address, name });
    }
  }
  return found;
}

/**
 * The address this computer's traffic to the world leaves by, or `null` when it has no way out. Nothing is sent:
 * a UDP socket pointed at an address only asks the system for the way.
 *
 * @returns {Promise<string|null>}
 */
export function routed() {
  return new Promise((done) => {
    const socket = createSocket("udp4");
    const end = (address) => {
      try {
        socket.close();
      } catch {
        // Closed already.
      }
      done(address);
    };
    socket.once("error", () => end(null));
    try {
      socket.connect(9, ELSEWHERE, () => {
        try {
          end(socket.address().address);
        } catch {
          end(null);
        }
      });
    } catch {
      end(null);
    }
  });
}

/**
 * The addresses in the order to try them: the one the computer's traffic leaves by, then the rest as listed.
 *
 * @param {Reachable[]} found
 * @param {string|null} way the address `routed` gave
 * @returns {Reachable[]}
 */
export function ordered(found, way) {
  return [...found.filter((one) => one.address === way), ...found.filter((one) => one.address !== way)];
}

/**
 * @typedef {object} Reach how a device could reach this computer now
 * @property {Reachable[]} found the addresses, the likeliest first
 * @property {boolean} away whether the computer's traffic leaves by an address that is none of them: a tunnel
 *   has the way out (a VPN), and may keep a device on the network from reaching this computer
 */

/**
 * @param {object} [options]
 * @param {() => ReturnType<typeof networkInterfaces>} [options.interfaces]
 * @param {() => Promise<string|null>} [options.way]
 * @returns {Promise<Reach>}
 */
export async function reach({ interfaces = networkInterfaces, way = routed } = {}) {
  const out = await way();
  const found = addressesOf(interfaces());
  return { found: ordered(found, out), away: out !== null && !found.some((one) => one.address === out) };
}

/**
 * How this computer is reached when a sharing is tried on it alone: by the loopback, where a browser of this
 * computer's stands in for the device. Nothing then listens on the network.
 *
 * @returns {Promise<Reach>}
 */
export async function alone() {
  return { found: [{ address: LOOPBACK, name: "loopback" }], away: false };
}
