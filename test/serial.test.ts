import { it, expect, vi } from "vitest";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { usb } from "../src/device/transport";
import { Session } from "../src/device/session";
import type { ExtensionContext } from "vscode";

vi.mock("vscode", () => ({ extensions: { getExtension: () => undefined } }));
vi.mock("@microsoft/vscode-serial-monitor-api", () => ({}));

// Use a real OS tty and the production native binding. The peer returns
// canned data only, never executing commands received through the tty.
it.runIf(process.platform === "linux")(
  "opens a Linux PTY, identifies a board and reads a binary file",
  async () => {
    const peer = spawn("python3", [
      "-u",
      "-c",
      String.raw`
import os, tty
master, slave = os.openpty()
tty.setraw(slave)
print(os.ttyname(slave))
code = bytearray()
while True:
    for b in os.read(master, 256):
        if b == 1:
            code.clear()
            os.write(master,b'raw REPL; CTRL-B to exit\r\n>')
        elif b == 2:
            os.write(master,b'MicroPython\r\n>>> ')
        elif b == 4:
            if b'unique_id' in code:
                out = b'["a42","XRP RP2040","1.25","2.1.3",6.1]'
            elif b'hexlify(_f' in code:
                out = b'00ff0304'
            else:
                out = b''
            os.write(master, b'OK'+out+b'\r\n\x04\x04>')
        else:
            code.append(b)
`,
    ]);
    let s: Session | undefined;
    try {
      const [path] = await once(
        createInterface({ input: peer.stdout }),
        "line",
      );
      s = new Session(await usb({} as ExtensionContext, path));
      expect(await s.info()).toMatchObject({ id: "a42", battery: 6.1 });
      expect([...(await s.read("/test.bin"))]).toEqual([0, 255, 3, 4]);
      await s.write("/test.bin", Buffer.from([0, 3, 4, 255]));
    } finally {
      s?.shutdown();
      peer.kill();
    }
  },
  15000,
);
