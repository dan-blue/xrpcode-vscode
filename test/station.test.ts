import { it, expect, vi } from "vitest";
import { batch, provision, Target } from "../src/provision/batch";
import { createStation } from "../src/provision/station";
import type { ExtensionContext } from "vscode";

const sim = vi.hoisted(() => ({
  serial: new Map<
    string,
    { label: string; serial: string; location: string; generation: string }
  >(),
  drives: new Map<
    string,
    {
      device: string;
      board: string;
      mount: string;
      location: string;
      generation: string;
    }
  >(),
  files: new Map<string, Map<string, Buffer>>(),
  flashes: new Map<string, string[]>(),
  current: 0,
  peak: 0,
}));
vi.mock("../src/device/transport", () => ({
  scan: async () =>
    [...sim.serial.values()].map((t) => ({
      path: t.label,
      serialNumber: t.serial,
      vendorId: "1b4f",
      productId: "0046",
    })),
  usb: async (_: unknown, label: string) => label,
}));
vi.mock("../src/device/bootloader", () => ({
  findBootDrives: async () => [...sim.drives.values()],
  mountDrive: async (d: { mount: string }) => d.mount,
  usbIdentity: async (_: string, label: string) => ({
    location: label,
    generation: sim.serial.get(label)?.generation,
  }),
}));
vi.mock("node:fs/promises", () => ({
  readFile: async (p: string) =>
    "Board-ID: " + sim.drives.get(p.split(/[\\/]/)[1])!.board,
  writeFile: async (p: string, b: Buffer) => {
    const id = p.split(/[\\/]/)[1],
      d = sim.drives.get(id)!;
    const sequence = sim.flashes.get(id) ?? [];
    sequence.push(b.toString());
    sim.flashes.set(id, sequence);
    if (b.toString() === "erase") {
      sim.current++;
      sim.peak = Math.max(sim.peak, sim.current);
      await new Promise((resolve) => setTimeout(resolve, 10));
      sim.current--;
      sim.drives.set(id, { ...d, generation: "3" });
    } else {
      sim.drives.delete(id);
      sim.serial.set(id, {
        label: id,
        serial: "serial-" + id,
        location: id,
        generation: "4",
      });
    }
  },
}));
vi.mock("../src/device/session", () => ({
  quote: JSON.stringify,
  Session: class {
    constructor(public id: string) {}
    async info() {
      return {
        id: this.id,
        machine:
          "SparkFun XRP with " + (Number(this.id) % 2 ? "RP2350" : "RP2040"),
        version: "1.25.0-preview.beta06",
      };
    }
    async bootloader() {
      sim.serial.delete(this.id);
      sim.drives.set(this.id, {
        device: "drive" + this.id,
        board: Number(this.id) % 2 ? "RP2350" : "RP2040",
        mount: "/" + this.id,
        location: this.id,
        generation: "2",
      });
    }
    async exec() {
      return "900000";
    }
    async write(path: string, b: Buffer) {
      sim.files.get(this.id)!.set(path, b);
    }
    async read(path: string) {
      return this.id === "5"
        ? Buffer.from("corrupt")
        : sim.files.get(this.id)!.get(path);
    }
    shutdown() {}
  },
}));
it("flashes ten mixed controllers concurrently without crossing drives, isolating a bad readback", async () => {
  const targets: Target[] = [];
  for (let n = 0; n < 10; n++) {
    const id = String(n),
      t = { label: id, serial: "serial-" + id, location: id, generation: "1" };
    sim.serial.set(id, t);
    sim.files.set(id, new Map());
    targets.push(t);
  }
  sim.drives.set("other", {
    device: "other",
    mount: "/other",
    location: "other",
    board: "RP2040",
    generation: "2",
  });
  const station = createStation(
    {} as ExtensionContext,
    {
      nuke: Buffer.from("erase"),
      firmware: { RP2040: Buffer.from("2040"), RP2350: Buffer.from("2350") },
    },
    () => false,
  );
  const result = await batch(
    targets,
    provision(
      "erase",
      station,
      new Map([["lib/test.py", Buffer.from("data")]]),
      () => false,
    ),
    vi.fn(),
  );
  expect(sim.peak).toBe(10);
  expect(result.filter(Boolean)).toHaveLength(9);
  expect(result[5]).toBe(false);
  expect(sim.flashes.has("other")).toBe(false);
  targets.forEach(({ label }, i) =>
    expect(sim.flashes.get(label)).toEqual(["erase", i % 2 ? "2350" : "2040"]),
  );
});

it("rejects a substituted boot drive before writing either image", async () => {
  const before = sim.flashes.size;
  sim.drives.set("changed", {
    device: "/dev/sdx1",
    mount: "/changed",
    location: "changed",
    generation: "7",
    board: "RP2040",
  });
  const station = createStation(
    {} as ExtensionContext,
    {
      nuke: Buffer.from("erase"),
      firmware: { RP2040: Buffer.from("2040"), RP2350: Buffer.from("2350") },
    },
    () => false,
  );
  await expect(
    station.reset(
      {
        label: "drive",
        drive: "/dev/sdx1",
        location: "changed",
        generation: "5",
      },
      "RP2040",
      undefined,
      vi.fn(),
    ),
  ).rejects.toThrow("changed");
  expect(sim.flashes.size).toBe(before);
});
