import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  BootDrive,
  findBootDrives,
  mountDrive,
  usbIdentity,
} from "../device/bootloader";
import { candidates } from "../device/discovery";
import { Session } from "../device/session";
import { scan, usb } from "../device/transport";
import { Board, bootBoard } from "../providers/firmware";
import { Target, Station, serialGate } from "./batch";
import type { ExtensionContext } from "vscode";
import type { images } from "./source";

export async function serialTargets(): Promise<Target[]> {
  const discovered = candidates(await scan());
  return Promise.all(
    discovered.map(async (p) => ({
      label: p.path,
      serial: p.serialNumber,
      ...(await usbIdentity("tty", p.path)),
    })),
  );
}

export async function bootTargets(): Promise<Target[]> {
  return (await findBootDrives()).map((d) => ({
    label: d.mount ?? d.device,
    drive: d.device,
    board: d.board,
    location: d.location,
    generation: d.generation,
  }));
}
async function waitFor<T>(
  stage: string,
  find: () => Promise<T | undefined>,
  ms = 45000,
) {
  const end = Date.now() + ms;
  do {
    const result = await find();
    if (result !== undefined) return result;
    await delay(350);
  } while (Date.now() < end);
  throw Error(
    "Timed out waiting for " +
      stage +
      ". Reconnect this board in BOOTSEL and retry.",
  );
}
function unique<T>(matches: T[]) {
  if (matches.length > 1)
    throw Error("Ambiguous USB devices. Check the hub and try again.");
  return matches[0];
}
export function samePort(t: Target, d: BootDrive) {
  return t.location
    ? d.location === t.location
    : !t.drive || t.drive === d.device;
}
async function findDrive(t: Target, board: Board) {
  const match = unique((await findBootDrives()).filter((d) => samePort(t, d)));
  if (match && match.board !== board)
    throw Error("Unexpected controller model on this port");
  return match;
}
async function copyImage(
  t: Target,
  d: BootDrive,
  image: Buffer,
  cancelled?: () => boolean,
) {
  const root = await mountDrive(d);
  const current = await findDrive(t, d.board);
  if (
    !current ||
    current.device !== d.device ||
    current.generation !== d.generation ||
    current.mount !== root
  )
    throw Error("BOOTSEL device changed. Select the robot again.");
  if (bootBoard(await readFile(join(root, "INFO_UF2.TXT"), "utf8")) !== d.board)
    throw Error("BOOTSEL identity mismatch");
  if (cancelled?.()) throw Error("Cancelled before erase");
  // Never replace an existing host file, even if a mount disappears.
  await writeFile(join(root, "XRP.UF2"), image, { flag: "wx", flush: true });
}
export function createStation(
  c: ExtensionContext,
  bundle: Awaited<ReturnType<typeof images>> | undefined,
  cancelled: () => boolean,
): Station {
  // Systems without a physical location must isolate re-enumeration.
  const gate = serialGate();
  const open = async (t: Target) => {
    const port = unique(
      (await serialTargets()).filter(
        (p) =>
          p.label === t.label &&
          p.serial === t.serial &&
          p.location === t.location &&
          p.generation === t.generation,
      ),
    );
    if (!port) throw Error("Device changed or unplugged before connection");
    return new Session(await usb(c, port.label));
  };
  return {
    open,
    async enter(t, board, session) {
      await session.bootloader();
      if (t.location) await waitFor("BOOTSEL", () => findDrive(t, board));
    },
    async reset(t, board, session, report) {
      const work = async () => {
        if (!bundle) throw Error("Missing images");
        if (cancelled()) throw Error("Cancelled");
        if (session) {
          if (!t.location && (await findBootDrives()).length)
            throw Error("Disconnect other BOOTSEL drives before starting.");
          report("Entering BOOTSEL");
          await session.bootloader();
        }
        const first = await waitFor("BOOTSEL", () => findDrive(t, board));
        if (
          t.drive &&
          (first.device !== t.drive || first.generation !== t.generation)
        )
          throw Error("Selected drive changed");
        if (cancelled()) throw Error("Cancelled before erase");
        report("Erasing flash");
        await copyImage(t, first, bundle.nuke, cancelled);
        // From this point finish firmware recovery even when cancellation was requested.
        let gone = false;
        const fresh = await waitFor(
          "the erased board to return in BOOTSEL",
          async () => {
            const d = await findDrive(t, board);
            if (!d) {
              gone = true;
              return;
            }
            if (
              first.generation
                ? d.generation && d.generation !== first.generation
                : gone
            )
              return d;
          },
          90000,
        );
        const before = t.location || t.serial ? [] : await serialTargets();
        report("Installing " + board + " MicroPython");
        await copyImage(t, fresh, bundle.firmware[board]);
        report("Waiting for MicroPython");
        const next = await waitFor("the new USB serial port", async () => {
          const ports = await serialTargets();
          return unique(
            ports.filter((p) => {
              if (t.location) return p.location === t.location;
              if (t.serial) return p.serial === t.serial;
              return !before.some(
                (old) =>
                  old.label === p.label ||
                  (old.serial && old.serial === p.serial),
              );
            }),
          );
        });
        await delay(1000);
        return open(next);
      };
      return t.location ? work() : gate(work);
    },
  };
}
