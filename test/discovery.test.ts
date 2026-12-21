import { expect, it } from "vitest";
import { choices, candidates } from "../src/device/discovery";
const ports = [
  { path: "/dev/ttyS10" },
  { path: "/dev/ttyUSB0", vendorId: "0403", productId: "6001" },
  { path: "/dev/ttyACM0", vendorId: "2E8A", productId: "5" },
  { path: "COM7", vendorId: "0x1B4F", productId: "0046", serialNumber: "abc" },
];
it("filters onboard UARTs and ranks XRP before ambiguous Pico and USB adapters", () => {
  const list = choices(ports);
  expect(list.map((p) => p.label)).toEqual([
    "COM7",
    "/dev/ttyACM0",
    "/dev/ttyUSB0",
  ]);
  expect(list[0].detail).toContain("1b4f:0046");
  expect(list[1].description).toContain("Possible");
  expect(candidates(ports)).toEqual(ports.slice(2));
});
it("prefers a remembered serial even if the OS renamed the port", () => {
  const saved = { path: "/dev/cu.usbmodem8", serialNumber: "xyz" };
  expect(choices([...ports, saved], "xyz")[0].label).toBe(saved.path);
  expect(candidates([ports[0], ports[1]])).toEqual([]);
  expect(candidates([saved], "xyz")).toEqual([saved]);
});
