import { launcher, cleanup } from "../src/device/launcher";
import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Session, quote, pathOf } from "../src/device/session";
import { Bundled, verifyFirmware } from "../src/providers/firmware";

class Fake extends EventEmitter {
  label = "USB";
  sent: string[] = [];
  responses: string[] = [];
  close() {}
  async write(b: Buffer) {
    const s = b.toString();
    this.sent.push(s);
    if (s.endsWith("\x01"))
      this.emit("data", Buffer.from("raw REPL; CTRL-B to exit\r\n>"));
    if (s === "\x02")
      this.emit("data", Buffer.from("MicroPython banner\r\n>>> "));
    if (s === "\x04") {
      const data = this.responses.shift();
      if (data === "hang") return;
      this.emit("data", Buffer.from("O"));
      this.emit("data", Buffer.from("K" + (data ?? "\x04") + "\x04>"));
    }
  }
}
describe("MicroPython session", () => {
  it("queues commands and handles fragmented ACK plus coalesced responses", async () => {
    const port = new Fake(),
      s = new Session(port);
    port.responses = ["a\r\n\x04", "b\x04"];
    expect(await Promise.all([s.exec("a"), s.exec("b")])).toEqual(["a", "b"]);
    expect(port.sent).toEqual([
      "\r\x03\x03\x01",
      "a",
      "\x04",
      "\x02",
      "\r\x03\x03\x01",
      "b",
      "\x04",
      "\x02",
    ]);
  });
  it("survives device exceptions and streams the next program", async () => {
    const port = new Fake(),
      s = new Session(port);
    port.responses = ["\x04ValueError", "Hello!\r\n\x04"];
    await expect(s.exec("bad")).rejects.toThrow("ValueError");
    const received: Buffer[] = [];
    s.on("output", (b) => received.push(b));
    await s.exec("hello", true);
    expect(Buffer.concat(received).toString()).toBe("Hello!\r\n");
  });
  it("interrupts streams independently of queued operations", async () => {
    const port = new Fake(),
      s = new Session(port);
    port.responses = ["hang"];
    const running = s.exec("forever", true);
    await vi.waitFor(() => expect(port.sent).toContain("\x04"));
    port.emit("data", Buffer.from("OK"));
    await vi.waitFor(() => expect(s.running).toBe(true));
    await s.stop();
    expect(port.sent.at(-1)).toBe("\x03\x03");
    port.emit("data", Buffer.from("\x04\x04>"));
    await running;
  });
  it("fails pending work on unplug", async () => {
    const port = new Fake(),
      s = new Session(port);
    port.responses = ["hang"];
    const result = s.exec("x");
    await vi.waitFor(() => expect(port.sent).toContain("\x04"));
    port.emit("close");
    await expect(result).rejects.toThrow("Disconnected");
  });
  it("transfers binary files without raw control characters", async () => {
    const port = new Fake(),
      s = new Session(port);
    port.responses = ["000304ff\x04"];
    const data = await s.read("/a.mpy");
    expect([...data]).toEqual([0, 3, 4, 255]);
    await s.write("/a.mpy", data);
    expect(port.sent.join("")).toContain("unhexlify('000304ff')");
    expect(port.sent.join("")).toContain("os.rename");
  });
  it("guards paths and generates syntactically valid Python", () => {
    expect(() => pathOf("/../x")).toThrow();
    expect(quote('/say"hello')).toBe('"/say\\"hello"');
    execFileSync(
      "python3",
      ["-c", "import ast,sys;ast.parse(sys.stdin.read())"],
      { input: cleanup + launcher("/a.py") },
    );
  });
});
it("verifies both exact UF2 payloads and rejects mismatches", async () => {
  const source = new Bundled(async (path) => readFileSync("resources/" + path));
  for (const board of ["RP2040", "RP2350"] as const) {
    const [release] = await source.listReleases(board);
    const bytes = await source.download(release);
    verifyFirmware(release, "Board-ID: " + board, bytes);
    expect(() => verifyFirmware(release, "unknown", bytes)).toThrow();
    expect(() =>
      verifyFirmware(release, "Board-ID: " + board, bytes.slice(4)),
    ).toThrow();
  }
});
it("resolves all packaged driver sources and dependencies", () => {
  const json = (p: string) =>
    JSON.parse(readFileSync("resources/" + p, "utf8"));
  for (const d of json("drivers/drivers.json").drivers) {
    const m = json(d.url);
    for (const [, p] of [...m.urls, ...(m.deps ?? [])])
      expect(existsSync("resources/" + p), p).toBe(true);
  }
});
it("executes Run Once without a startup flag or startup file", () => {
  const code = launcher("/test.py", 'print("Hello from XRP")');
  expect(code).not.toContain("isrunning");
  expect(execFileSync("python3", ["-c", code]).toString().trim()).toBe(
    "Hello from XRP",
  );
});
it("times out a missing raw response", async () => {
  vi.useFakeTimers();
  try {
    const port = new Fake();
    port.responses = ["hang"];
    const result = expect(new Session(port).exec("x")).rejects.toThrow(
      "timed out",
    );
    await vi.advanceTimersByTimeAsync(13000);
    await result;
  } finally {
    vi.useRealTimers();
  }
});
it("shows an input prompt immediately and hides split raw REPL delimiters", async () => {
  const port = new Fake(),
    session = new Session(port);
  port.responses = ["hang"];
  let output = "";
  session.on("output", (b) => {
    output += b.toString();
  });
  const running = session.exec("input('Name: ')", true);
  await vi.waitFor(() => expect(port.sent).toContain("\x04"));
  port.emit("data", Buffer.from("OKName: "));
  await vi.waitFor(() => expect(session.running).toBe(true));
  const prompt = output;
  port.emit("data", Buffer.from("\x04"));
  port.emit("data", Buffer.from("\x04"));
  port.emit("data", Buffer.from(">"));
  await running;
  expect(prompt).toBe("Name: ");
  expect(output).toBe("Name: ");
});

it("keeps the run preamble compatible with XRP MicroPython string prefixes", () => {
  // Reproduce the board's str.startswith restriction in an isolated interpreter.
  const fixture = `
import sys
class Prefix(str):
 def startswith(self, prefix):
  if not isinstance(prefix,str): raise TypeError("expected a string")
  return super().startswith(prefix)
sys.modules[Prefix("XRPLib_fixture")]=None
`;
  const preamble = cleanup.split("for _key in")[0];
  expect(
    execFileSync("python3", ["-c", fixture + preamble + "print('ready')"])
      .toString()
      .trim(),
  ).toBe("ready");
});
it("reports Stop without suppressing program failures", () => {
  const stopped = launcher("/blink.py", "raise KeyboardInterrupt");
  expect(execFileSync("python3", ["-c", stopped]).toString().trim()).toBe(
    "Program stopped.",
  );
  const failed = launcher("/blink.py", "raise ValueError('test error')");
  expect(() =>
    execFileSync("python3", ["-c", failed], { stdio: "pipe" }),
  ).toThrow("test error");
});

it("enters BOOTSEL without waiting for a friendly REPL after USB disconnects", async () => {
  const link = new Fake();
  const session = new Session(link);
  link.responses = ["True\x04"];
  const original = link.write.bind(link);
  link.write = async (b) => {
    await original(b);
    if (b.toString().includes("machine.bootloader()")) link.emit("close");
  };
  await session.bootloader();
  expect(session.closed).toBe(true);
  expect(link.sent.at(-1)).toBe("import machine\nmachine.bootloader()\x04");
});
it("does not send the reboot command if firmware lacks machine.bootloader", async () => {
  const link = new Fake();
  link.responses = ["False\x04"];
  await expect(new Session(link).bootloader()).rejects.toThrow("Hold BOOTSEL");
  expect(link.sent.join("")).not.toContain("machine.bootloader()");
});
