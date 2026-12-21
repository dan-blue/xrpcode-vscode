import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { linuxTargets, findBootDrives } from "../src/device/bootloader";
import { bootBoard, verifyFirmware, Bundled } from "../src/providers/firmware";

const rp2 =
  "UF2 Bootloader v3.0\r\nModel: Raspberry Pi RP2\r\nBoard-ID: RPI-RP2\r\n";
it("recognizes the actual RP2 bootloader and verifies its UF2", async () => {
  const provider = new Bundled(async (path) =>
    readFileSync("resources/" + path),
  );
  const [release] = await provider.listReleases("RP2040");
  const bytes = await provider.download(release);
  verifyFirmware(release, rp2, bytes);
  expect(() => verifyFirmware(release, "Board-ID: RP2350", bytes)).toThrow(
    "Wrong",
  );
  expect(() => verifyFirmware(release, rp2, bytes.slice(1))).toThrow(
    "checksum",
  );
});
it("requires a recognized board ID, not a model substring", () => {
  expect(bootBoard("Model: RP2040\nBoard-ID: UNKNOWN")).toBeUndefined();
  expect(bootBoard("Board-ID: RP2350\n")).toBe("RP2350");
});
it("discovers mounted and unmounted USB boot drives without selecting internal or unrelated disks", () => {
  const disks = linuxTargets([
    {
      name: "/dev/sdb",
      tran: "usb",
      children: [{ name: "/dev/sdb1", label: "RPI-RP2" }],
    },
    {
      name: "/dev/sdc",
      tran: "usb",
      children: [
        { name: "/dev/sdc1", label: "RP2350", mountpoint: "/media/RP2350" },
      ],
    },
    { name: "/dev/sda", tran: "sata", label: "RPI-RP2" },
    { name: "/dev/sdd", tran: "usb", label: "DATA" },
  ]);
  expect(disks).toEqual([
    { device: "/dev/sdb1", board: "RP2040" },
    { device: "/dev/sdc1", mount: "/media/RP2350", board: "RP2350" },
  ]);
});
it.runIf(!!process.env.XRP_BOOT_PATH)(
  "checks a connected boot drive without writing",
  async () => {
    const drives = await findBootDrives();
    console.log("Detected boot drives", drives);
    const drive = drives.find((d) => d.mount === process.env.XRP_BOOT_PATH);
    expect(drive).toBeDefined();
    const provider = new Bundled(async (path) =>
      readFileSync("resources/" + path),
    );
    const [release] = await provider.listReleases(drive!.board);
    verifyFirmware(
      release,
      readFileSync(drive!.mount + "/INFO_UF2.TXT", "utf8"),
      await provider.download(release),
    );
  },
);
