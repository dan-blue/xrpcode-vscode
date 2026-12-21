import { it, expect } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  folderFiles,
  remoteFiles,
  checkRemote,
  defaultRepo,
  overlay,
  refs,
  latest,
  images,
  remoteUrl,
} from "../src/provision/source";
const hash = (c: string) => c.repeat(40);
const main = "ref: refs/heads/main\tHEAD\n" + hash("a") + "\tHEAD\n";
it("handles a branch before the first release and peels annotated tags", () => {
  const [initial] = refs(main);
  expect(initial.name).toBe("main");
  expect(latest([initial]).release).toBeUndefined();
  const all = refs(
    main +
      ["b v1.9.0", "c v1.10.0", "d v1.10.0^{}", "e v2.0.0-alpha.1", "f class"]
        .map((line) => hash(line[0]) + "\trefs/tags/" + line.slice(2))
        .join("\n"),
  );
  const previous = all.find((r) => r.name === "v1.9.0");
  const result = latest(all, previous);
  expect(result.newer).toBe(true);
  expect(result.release).toMatchObject({ name: "v1.10.0", sha: hash("d") });
  expect(latest(all, result.release).newer).toBe(false);
  expect(latest(all, initial).newer).toBe(true);
  expect(() => remoteUrl("https://user:token@host/project.git")).toThrow();
  expect(() => remoteUrl("file:///tmp")).toThrow();
});
it("uses local files as overrides, skips secrets and erase images, and writes startup last", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xrp-test-"));
  try {
    for (const name of [
      "main.py",
      "boot.py",
      "credentials.json",
      ".env",
      "flash_nuke.uf2",
      "program.py",
    ])
      await writeFile(join(dir, name), "local");
    const source = await folderFiles(dir);
    expect([...source.keys()].sort()).toEqual([
      "boot.py",
      "main.py",
      "program.py",
    ]);
    const files = overlay(await folderFiles("resources/libraries"), source);
    expect([...files.keys()].slice(-2)).toEqual(["main.py", "boot.py"]);
    expect(files.get("main.py")?.toString()).toBe("local");
    expect(files.has("lib/XRPLib/board.py")).toBe(true);
    expect(files.get("lib/ble/isrunning")).toEqual(Buffer.from([0]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("verifies erase and firmware images before touching any devices", async () => {
  const bundle = await images("resources");
  expect(bundle.nuke.length % 512).toBe(0);
  expect(bundle.firmware.RP2040.equals(bundle.firmware.RP2350)).toBe(false);
});
it.runIf(process.env.XRP_GFU_LOCAL)(
  "compares live Git and local snapshots of GFU",
  async () => {
    const [revision] = await checkRemote(defaultRepo);
    const files = await remoteFiles(defaultRepo, revision);
    expect(files).toEqual(await folderFiles(process.env.XRP_GFU_LOCAL!));
    expect(files.has("lib/XRPLib/defaults.py")).toBe(true);
    expect(files.has("flash_nuke.uf2")).toBe(false);
  },
  90000,
);
