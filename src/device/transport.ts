import type { Port } from "./discovery";
import * as v from "vscode";
import { SerialPort } from "serialport";
import { EventEmitter } from "node:events";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import {
  getSerialMonitorApi,
  Version,
  LineEnding,
  StopBits,
  Parity,
} from "@microsoft/vscode-serial-monitor-api";
import type { DeviceTransport } from "./session";
export const settings = () => v.workspace.getConfiguration("xrp");
async function monitor(c: v.ExtensionContext) {
  if (!v.extensions.getExtension("ms-vscode.vscode-serial-monitor")) return;
  return getSerialMonitorApi(Version.latest, c).catch(() => undefined);
}
export function scan(): Promise<Port[]> {
  return SerialPort.list();
}
export async function ports(c: v.ExtensionContext) {
  const api = await monitor(c);
  const list = await scan();
  for (const port of (await api?.listAvailablePorts().catch(() => [])) || []) {
    let match = list.find((p) => p.path === port.portName);
    if (!match) {
      match = { path: port.portName };
      list.push(match);
    }
    match.friendlyName ??= port.friendlyName;
    match.vendorId ??= port.vid;
    match.productId ??= port.pid;
  }
  return list;
}
export async function openMonitor(c: v.ExtensionContext, path: string) {
  const api = await monitor(c);
  if (!api)
    throw Error("Install Microsoft Serial Monitor to use this command.");
  await api.startMonitoringPort({
    port: path,
    baudRate: 115200,
    dataBits: 8,
    stopBits: StopBits.One,
    parity: Parity.None,
    lineEnding: LineEnding.None,
  });
}
export async function usb(
  c: v.ExtensionContext,
  path: string,
): Promise<DeviceTransport> {
  const api = await monitor(c);
  await api?.stopMonitoringPort(path);
  const port = new SerialPort({ path, baudRate: 115200, autoOpen: false });
  await new Promise<void>((ok, no) => port.open((e) => (e ? no(e) : ok())));
  const link = Object.assign(new EventEmitter(), {
    label: path,
    write: (b: Buffer) =>
      new Promise<void>((ok, no) => port.write(b, (e) => (e ? no(e) : ok()))),
    close: () => {
      if (port.isOpen) port.close();
    },
  });
  port
    .on("data", (d) => link.emit("data", d))
    .on("close", () => link.emit("close"))
    .on("error", (e) => link.emit("error", e));
  return link;
}
export async function bluetooth(
  c: v.ExtensionContext,
): Promise<DeviceTransport | undefined> {
  const python = settings().get<string>("python")!,
    script = c.asAbsolutePath("resources/ble.py");
  const { stdout } = await promisify(execFile)(python, [script], {
    timeout: 20000,
  });
  const selected = await v.window.showQuickPick(
    stdout.split(/\r?\n/).filter(Boolean),
    { placeHolder: "Select an advertising XRP" },
  );
  if (!selected) return;
  const child = spawn(python, [script, selected.split(" ")[0]]);
  const link = Object.assign(new EventEmitter(), {
    label: "BLE " + selected,
    close: () => {
      child.kill();
    },
    write: (b: Buffer, pad = false) =>
      new Promise<void>((ok, no) => {
        if (child.exitCode !== null) return no(Error("Bluetooth disconnected"));
        waiting.push({ ok, no });
        child.stdin.write((pad ? "p" : "r") + b.toString("base64") + "\n");
      }),
  });
  const waiting: { ok: () => void; no: (e: Error) => void }[] = [];
  let errors = "";
  child.stderr.on("data", (s) => (errors += s));
  return new Promise((ok, no) => {
    const timeout = setTimeout(() => child.kill(), 20000);
    function end() {
      clearTimeout(timeout);
      const e = Error(errors || "Bluetooth disconnected");
      no(e);
      for (const q of waiting.splice(0)) q.no(e);
      link.emit("close");
      child.kill();
    }
    child.once("exit", end);
    child.on("error", end);
    child.stdin.on("error", end);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (line === "ready") {
        clearTimeout(timeout);
        ok(link);
      } else if (line === "closed") end();
      else if (line === "ok") waiting.shift()?.ok();
      else link.emit("data", Buffer.from(line, "base64"));
    });
  });
}
