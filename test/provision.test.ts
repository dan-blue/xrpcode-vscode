import { it, expect, vi } from "vitest";
import {
  batch,
  provision,
  boardFor,
  serialGate,
  upload,
} from "../src/provision/batch";
import type { Session } from "../src/device/session";
it("refuses generic Pico firmware before requesting BOOTSEL", () => {
  expect(() => boardFor("Raspberry Pi Pico with RP2040")).toThrow();
});
it("limits batches to ten distinct targets", async () => {
  const job = vi.fn();
  const targets = Array.from({ length: 11 }, (_, i) => ({
    label: String(i),
    serial: String(i),
  }));
  await expect(batch(targets, job, vi.fn())).rejects.toThrow();
  await expect(batch([targets[1], targets[1]], job, vi.fn())).rejects.toThrow();
  expect(job).not.toHaveBeenCalled();
});
it("serializes fallback boot transitions and recovers after a failure", async () => {
  const gate = serialGate(),
    events: number[] = [];
  await Promise.allSettled([
    gate(async () => {
      events.push(1);
      await Promise.resolve();
      events.push(2);
      throw Error("fail");
    }),
    gate(async () => {
      events.push(3);
    }),
  ]);
  expect(events).toEqual([1, 2, 3]);
});
it("stops on verification errors and never starts erasing cancelled jobs", async () => {
  const s = {
    exec: async () => "999999",
    write: vi.fn(),
    read: async () => Buffer.from("wrong"),
  } as unknown as Session;
  await expect(
    upload(s, new Map([["a.py", Buffer.from("ok")]]), vi.fn(), () => false),
  ).rejects.toThrow("Readback");
  const station = { open: vi.fn(), enter: vi.fn(), reset: vi.fn() };
  await expect(
    provision("erase", station, new Map(), () => true)({ label: "A" }, vi.fn()),
  ).rejects.toThrow("Cancelled");
  expect(station.open).not.toHaveBeenCalled();
  expect(station.reset).not.toHaveBeenCalled();
});
