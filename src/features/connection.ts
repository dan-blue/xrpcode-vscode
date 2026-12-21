import * as v from "vscode";
import { XRPFeature, confirm } from "../core";
import { Session, DeviceTransport } from "../device/session";
import {
  ports,
  usb,
  bluetooth,
  settings,
  openMonitor,
} from "../device/transport";
export const connection: XRPFeature = {
  id: "connection",
  activate(x) {
    let busy = false,
      retry = true,
      serial: string | undefined = x.c.globalState.get("usb");
    function disconnect() {
      retry = false;
      x.session?.shutdown();
    }
    async function attach(link: DeviceTransport, number?: string) {
      const s = (x.session = new Session(link));
      s.on("output", (data) => x.output.fire(x.decoder.write(data)));
      s.once("end", () => {
        if (x.session === s) {
          x.session = undefined;
          x.info = undefined;
          x.events.fire();
          x.output.fire("\r\nDisconnected\r\n");
        }
      });
      try {
        const info = await s.info();
        if (x.session !== s) return;
        x.info = info;
        serial = number;
        retry = true;
        await x.c.globalState.update("usb", serial);
        x.events.fire();
        if (info.battery && info.battery < 5)
          void v.window.showWarningMessage(
            "XRP battery low. Replace batteries.",
          );
      } catch (e) {
        s.shutdown();
        throw e;
      }
    }
    x.command("connect", async () => {
      if (busy) return;
      busy = true;
      try {
        const choice = await v.window.showQuickPick(
          [
            ...(await ports(x.c)),
            { label: "Bluetooth LE" },
            { label: "Enter port manually" },
          ],
          {
            placeHolder:
              "Select XRP · connecting interrupts the current program",
          },
        );
        if (!choice) return;
        let path = choice.label;
        if (path === "Enter port manually") {
          const input = await v.window.showInputBox({ prompt: "Serial port" });
          if (!input) return;
          path = input;
        }
        disconnect();
        await x.progress("Connecting", async (token) => {
          const link =
            path === "Bluetooth LE"
              ? await bluetooth(x.c)
              : await usb(x.c, path);
          if (!link) return;
          if (token.isCancellationRequested) return link.close();
          const sub = token.onCancellationRequested(() => link.close());
          try {
            await attach(
              link,
              "serial" in choice ? (choice.serial as string) : undefined,
            );
          } finally {
            sub.dispose();
          }
        });
      } finally {
        busy = false;
      }
    });
    x.command("disconnect", async () => {
      disconnect();
      serial = undefined;
      await x.c.globalState.update("usb", undefined);
    });
    x.command("monitor", async () => {
      const port = x.device.link.label;
      if (port.startsWith("BLE")) throw Error("Serial Monitor requires USB");
      if (
        await confirm("Disconnect the XRP session and open Serial Monitor?")
      ) {
        disconnect();
        await openMonitor(x.c, port);
      }
    });
    x.command("repl", () => {
      x.open();
      return x.device.input("\r");
    });
    x.command("reset", () => x.device.reset());
    x.command("refresh", async () => {
      const s = x.session;
      if (s && !s.running) {
        const info = await s.info();
        if (x.session === s) x.info = info;
      }
      x.events.fire();
    });
    const timer = setInterval(async () => {
      if (
        !retry ||
        busy ||
        x.session ||
        !serial ||
        !settings().get("autoReconnect")
      )
        return;
      busy = true;
      try {
        const { SerialPort } = await import("serialport");
        const matches = (await SerialPort.list()).filter(
          (p) => p.serialNumber === serial,
        );
        if (matches.length === 1 && retry)
          await attach(await usb(x.c, matches[0].path), serial);
      } catch {
        retry = false;
        void v.window.showWarningMessage(
          "XRP reconnect failed. Use XRP: Connect to retry.",
        );
      } finally {
        busy = false;
      }
    }, 4000);
    x.add(
      new v.Disposable(() => {
        clearInterval(timer);
        disconnect();
      }),
    );
  },
};
