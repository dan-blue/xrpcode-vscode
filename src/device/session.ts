import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
export interface DeviceTransport extends EventEmitter {
  label: string;
  write(bytes: Buffer, gamepad?: boolean): Promise<void>;
  close(): void;
}
export function pathOf(path: string) {
  if (
    !path.startsWith("/") ||
    path.includes("\\") ||
    /[\x00-\x1f]/.test(path) ||
    path.split("/").some((p) => p === ".." || p === ".")
  )
    throw Error("Invalid robot path");
  return path.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
}
export const quote = (s: string) => JSON.stringify(pathOf(s));
export class Session extends EventEmitter {
  private queue = Promise.resolve();
  private pending?: {
    end: string;
    resolve: (s: string) => void;
    reject: (e: Error) => void;
    stream: boolean;
  };
  private buf = "";
  private collecting = false;
  private busy = false;
  running = false;
  closed = false;
  constructor(readonly link: DeviceTransport) {
    super();
    link.on("data", (data: Buffer) => this.receive(data));
    link.on("close", () => this.shutdown());
    link.on("error", (e) => this.shutdown(e));
  }
  shutdown(e = Error("Disconnected")) {
    if (this.closed) return;
    this.closed = true;
    this.pending?.reject(e);
    this.link.close();
    this.emit("end", e);
  }
  private receive(data: Buffer) {
    const p = this.pending;
    if (!p) {
      if (this.collecting) this.buf += data.toString("latin1");
      else if (!this.busy) this.emit("output", data);
      return;
    }
    this.buf += data.toString("latin1");
    const i = this.buf.indexOf(p.end);
    if (i >= 0) {
      const part = this.buf.slice(0, i);
      if (p.stream)
        this.emit("output", Buffer.from(part.replace("\x04", ""), "latin1"));
      p.resolve(Buffer.from(part, "latin1").toString());
    } else if (p.stream) {
      // Only a trailing EOT can start the raw REPL terminator.
      // Holding normal bytes here truncates prompts until the next packet.
      const n = this.buf.endsWith("\x04")
        ? this.buf.length - 1
        : this.buf.length;
      this.emit(
        "output",
        Buffer.from(this.buf.slice(0, n).replace("\x04", ""), "latin1"),
      );
      this.buf = this.buf.slice(n);
    }
  }
  private wait(end: string, stream = false): Promise<string> {
    return new Promise((resolve, reject) => {
      const timeout = stream
        ? undefined
        : setTimeout(
            () => fail(Error("XRP timed out. Stop the program or reconnect.")),
            12000,
          );
      const clear = () => {
        clearTimeout(timeout);
        this.pending = undefined;
      };
      const fail = (e: Error) => {
        clear();
        reject(e);
      };
      this.pending = {
        end,
        stream,
        reject: fail,
        resolve: (s) => {
          this.buf = this.buf.slice(this.buf.indexOf(end) + end.length);
          clear();
          resolve(s);
        },
      };
      if (this.buf) this.receive(Buffer.alloc(0));
    });
  }
  private send(s: string) {
    return this.link.write(Buffer.from(s));
  }
  async input(s: string) {
    if (s === "\x03") return this.stop();
    if (!this.busy || this.running) await this.send(s);
  }
  async stop() {
    if (this.running && this.link.label.startsWith("BLE"))
      return this.send("##XRPSTOP##");
    await this.send("\x03\x03");
  }
  exclusive<T>(action: () => Promise<T>) {
    const task = this.queue.then(async () => {
      if (this.closed) throw Error("Disconnected");
      this.busy = true;
      try {
        return await action();
      } finally {
        this.busy = false;
      }
    });
    this.queue = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  async reset() {
    await this.exclusive(() => this.send("\r\x03\x03\x02\x04"));
  }
  // Raw REPL commands are sent only while the caller holds the session.
  private async exchange(s: string, end: string) {
    const ready = this.wait(end);
    // Handle rejection immediately even while a BLE write is being acknowledged.
    void ready.catch(() => {});
    try {
      await this.send(s);
    } catch (e) {
      this.pending?.reject(e as Error);
    }
    return ready;
  }
  async raw(code: string, stream = false) {
    this.buf = "";
    try {
      await this.exchange("\r\x03\x03\x01", "raw REPL; CTRL-B to exit\r\n>");
      const buf = Buffer.from(code);
      for (let i = 0; i < buf.length; i += 128) {
        await this.link.write(buf.subarray(i, i + 128));
        if (i + 128 < buf.length) await delay(8);
      }
      this.collecting = true;
      await this.exchange("\x04", "OK");
      this.running = stream;
      const result = await this.wait("\x04>", stream);
      if (!stream) {
        const [out, error] = result.split("\x04");
        if (error) throw Error(error.trim());
        return out.trim();
      }
      return "";
    } finally {
      this.collecting = false;
      this.running = false;
      if (!this.closed) {
        // Drain the friendly REPL banner here so background file reads
        // cannot print it in the terminal or race the next command.
        this.buf = "";
        await this.exchange("\x02", ">>> ");
      }
    }
  }
  exec(code: string, stream = false) {
    return this.exclusive(() => this.raw(code, stream));
  }
  // The board disappears immediately after machine.bootloader(). Do not
  // wait for the normal raw-REPL trailer or send Ctrl+B to a closed port.
  async bootloader() {
    if (this.running) throw Error("Stop the robot before entering BOOTSEL");
    if (
      (await this.exec(
        "import machine\nprint(hasattr(machine,'bootloader'))",
      )) !== "True"
    )
      throw Error("Hold BOOTSEL while reconnecting this controller");
    await this.exclusive(async () => {
      this.buf = "";
      await this.exchange("\r\x03\x03\x01", "raw REPL; CTRL-B to exit\r\n>");
      await this.send("import machine\nmachine.bootloader()\x04");
      for (let i = 0; i < 50 && !this.closed; i++) await delay(100);
      if (!this.closed)
        throw Error(
          "No disconnect after requesting BOOTSEL. Hold BOOTSEL while reconnecting.",
        );
    });
  }
  async info() {
    const response = await this.exec(
      "import machine,sys,os,json,binascii\ntry:\n with open('/lib/XRPLib/version.py') as _ver:\n  v=_ver.read().split('=')[-1].strip().strip(chr(34)).strip(chr(39))\nexcept Exception:\n v='unknown' if 'XRPLib' in (os.listdir('/lib') if 'lib' in os.listdir('/') else []) else 'not installed'\ntry:\n b=machine.ADC(machine.Pin('BOARD_VIN_MEASURE')).read_u16()*14/65536\nexcept Exception:\n b=0\nprint(json.dumps([binascii.hexlify(machine.unique_id()).decode(),os.uname().machine,sys.version,v,b]))",
    );
    const [id, machine, version, library, battery] = JSON.parse(response) as [
      string,
      string,
      string,
      string,
      number,
    ];
    if (!/^[a-f0-9]+$/i.test(id)) throw Error("Invalid robot ID");
    return { id, machine, version, library, battery };
  }
  async read(path: string) {
    return this.exclusive(async () => {
      const parts: Buffer[] = [];
      for (let i = 0; ; i += 512) {
        const hex = await this.raw(
          "import binascii\nwith open(" +
            quote(path) +
            ",'rb') as _f:\n _f.seek(" +
            i +
            ")\n print(binascii.hexlify(_f.read(512)).decode())",
        );
        if (!/^([0-9a-f]{2})*$/i.test(hex)) throw Error("Invalid file data");
        parts.push(Buffer.from(hex, "hex"));
        if (hex.length < 1024) return Buffer.concat(parts);
      }
    });
  }
  async write(path: string, data: Uint8Array) {
    const dest = quote(path),
      tmp = quote(path + ".xrp-" + Date.now() + ".tmp");
    return this.exclusive(async () => {
      for (let i = 0; i < data.length || i === 0; i += 512) {
        const hex = Buffer.from(data.subarray(i, i + 512)).toString("hex");
        await this.raw(
          "import binascii\nwith open(" +
            tmp +
            ",'" +
            (i ? "a" : "w") +
            "b') as _f:\n assert _f.write(binascii.unhexlify('" +
            hex +
            "'))==" +
            hex.length / 2,
        );
      }
      await this.raw(
        "import os\nassert os.stat(" +
          tmp +
          ")[6]==" +
          data.length +
          "\nos.rename(" +
          tmp +
          "," +
          dest +
          ")",
      );
    });
  }
}
