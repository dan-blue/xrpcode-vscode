import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, readdir, realpath } from "node:fs/promises";
import { join, basename } from "node:path";
import { Board, bootBoard } from "../providers/firmware";

export interface BootDrive {
  device: string;
  mount?: string;
  board: Board;
  location?: string;
  generation?: string;
}
interface Disk {
  name: string;
  label?: string;
  mountpoint?: string;
  tran?: string;
  children?: Disk[];
}
const run = promisify(execFile);
const volume = /^(RPI-RP2|RP2350)(?: \d+)?$/i;

export function linuxTargets(disks: Disk[]): BootDrive[] {
  return disks
    .filter((d) => d.tran === "usb")
    .flatMap((d) => [d, ...(d.children ?? [])])
    .filter((d) => d.label && volume.test(d.label))
    .map((d) => ({
      device: d.name,
      mount: d.mountpoint || undefined,
      board: d.label!.toUpperCase().startsWith("RP2350") ? "RP2350" : "RP2040",
    }));
}

async function targets(): Promise<BootDrive[]> {
  if (process.platform === "linux") {
    const { stdout } = await run(
      "lsblk",
      ["-Jpo", "NAME,LABEL,MOUNTPOINT,TRAN", "-e7"],
      { timeout: 3000 },
    );
    return linuxTargets(JSON.parse(stdout).blockdevices);
  }
  let roots: string[] = [];
  if (process.platform === "darwin") {
    roots = (await readdir("/Volumes"))
      .filter((name) => volume.test(name))
      .map((name) => join("/Volumes", name));
  } else if (process.platform === "win32") {
    const { stdout } = await run(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_LogicalDisk -Filter \"VolumeName='RPI-RP2' OR VolumeName='RP2350'\" | Select-Object -ExpandProperty DeviceID",
      ],
      { windowsHide: true, timeout: 5000 },
    );
    roots = stdout
      .trim()
      .split(/\s+/)
      .filter((name) => /^[a-z]:$/i.test(name))
      .map((name) => name + "/");
  }
  // Mounted candidates always get their identity from INFO_UF2.TXT.
  return roots.map((mount) => ({ device: mount, mount, board: "RP2040" }));
}

// Linux exposes the same physical USB path in tty and block mode.
export async function usbIdentity(kind: "tty" | "block", device: string) {
  if (process.platform !== "linux") return {};
  try {
    const path = await realpath("/sys/class/" + kind + "/" + basename(device));
    const location = path
      .split("/")
      .reverse()
      .find((part) => /^\d+-\d+(\.\d+)*$/.test(part));
    if (location) {
      const generation = (
        await readFile("/sys/bus/usb/devices/" + location + "/devnum", "utf8")
      ).trim();
      return { location, generation };
    }
  } catch {
    /* Detached during discovery. */
  }
  return {};
}
export async function findBootDrives(): Promise<BootDrive[]> {
  const drives: BootDrive[] = [];
  for (const d of await targets()) {
    Object.assign(d, await usbIdentity("block", d.device));
    if (!d.mount) {
      drives.push(d);
      continue;
    }
    try {
      const info = await readFile(join(d.mount, "INFO_UF2.TXT"), "utf8");
      const board = bootBoard(info);
      if (board) drives.push({ ...d, board });
    } catch {
      /* Drive may disappear or finish mounting during enumeration. */
    }
  }
  return drives;
}

export async function mountDrive(d: BootDrive) {
  if (d.mount) return d.mount;
  // Only called for a user-selected drive from the current scan.
  await run("udisksctl", ["mount", "--block-device", d.device], {
    timeout: 30000,
  });
  const found = (await findBootDrives()).find(
    (candidate) =>
      candidate.device === d.device &&
      candidate.board === d.board &&
      candidate.location === d.location &&
      candidate.generation === d.generation,
  );
  if (!found?.mount)
    throw Error("Mount the BOOTSEL drive in Files, then try again.");
  return found.mount;
}
