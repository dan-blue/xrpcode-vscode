import { findBootDrives } from "../device/bootloader";
import { choices, candidates } from "../device/discovery";
type Selection = v.QuickPickItem & { serial?: string; boot?: boolean };
async function selectPort(
  c: v.ExtensionContext,
  bootChoice: () => Selection[],
  serial?: string,
) {
  const picker = v.window.createQuickPick<Selection>();
  picker.title = "XRP · USB discovery";
  picker.placeholder =
    "Plug in an XRP or choose a connection. Connecting interrupts running code.";
  picker.matchOnDetail = true;
  picker.matchOnDescription = true;
  const alternatives = [
    { label: "Bluetooth LE" },
    { label: "Enter port manually" },
  ];
  picker.items = alternatives;
  let loading = false,
    disposed = false,
    previous = "";
  async function refresh() {
    if (loading || disposed) return;
    loading = true;
    try {
      const found = [...choices(await ports(c), serial), ...bootChoice()];
      const signature = JSON.stringify(found);
      if (disposed || previous === signature) return;
      previous = signature;
      picker.title = found.length
        ? "XRP · Select a USB device"
        : "XRP · Looking for USB devices…";
      picker.items = [...found, ...alternatives];
    } catch {
      if (!disposed)
        picker.title = "USB discovery failed · enter a port manually";
    } finally {
      loading = false;
    }
  }
  const timer = setInterval(refresh, 1500);
  void refresh();
  try {
    return await new Promise<Selection | undefined>((resolve) => {
      picker.onDidAccept(() => resolve(picker.selectedItems[0]));
      picker.onDidHide(() => resolve(undefined));
      picker.show();
    });
  } finally {
    disposed = true;
    clearInterval(timer);
    picker.dispose();
  }
}
import * as v from "vscode";
import { XRPFeature, confirm } from "../core";
import { Session, DeviceTransport } from "../device/session";
import {
  scan,
  ports,
  usb,
  bluetooth,
  settings,
  openMonitor,
} from "../device/transport";
export const connection: XRPFeature = {
  id: "connection",
  activate(x) {
    let retry = true,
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
          lastSeen = "";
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
        retry = !link.label.startsWith("BLE");
        await x.c.globalState.update("usb", serial);
        x.events.fire();
        if (info.battery > 0 && info.battery < 0.45)
          void v.window.showInformationMessage(
            "XRP battery power appears off. USB still supports programming. Check the power switch before using motors.",
          );
        else if (info.battery && info.battery < 5)
          void v.window.showWarningMessage(
            "XRP battery low. Replace batteries.",
          );
      } catch (e) {
        s.shutdown();
        throw e;
      }
    }
    x.command("connect", async () => {
      if (x.connecting) return;
      x.connecting = true;
      try {
        await checkBoot();
        const choice = await selectPort(
          x.c,
          () =>
            x.boots.length
              ? [
                  {
                    label: "$(chip) Bootloader Mode · Install Firmware",
                    detail: x.boots
                      .map((d) => d.board + " · " + (d.mount ?? d.device))
                      .join(", "),
                    boot: true,
                  },
                ]
              : [],
          serial,
        );
        if (choice?.boot)
          return v.commands.executeCommand("xrp.installFirmware");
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
        x.connecting = false;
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
    x.command("repl", async () => {
      await x.open();
      return x.device.input("\r");
    });
    x.command("reset", () => x.device.reset());
    let scanningBoot = false;
    async function checkBoot() {
      if (scanningBoot) return;
      scanningBoot = true;
      try {
        const next = x.session ? [] : await findBootDrives();
        if (JSON.stringify(next) === JSON.stringify(x.boots)) return;
        x.boots = next;
        x.events.fire();
      } catch {
        // Keep normal serial discovery usable without OS volume utilities.
        if (x.boots.length) {
          x.boots = [];
          x.events.fire();
        }
      } finally {
        scanningBoot = false;
      }
    }
    x.command("refresh", async () => {
      await checkBoot();
      const s = x.session;
      if (s && !s.running) {
        const info = await s.info();
        if (x.session === s) x.info = info;
      }
      x.events.fire();
    });
    let lastSeen = "";
    async function discover() {
      if (
        !retry ||
        x.connecting ||
        x.session ||
        !settings().get("autoReconnect")
      )
        return;
      x.connecting = true;
      try {
        const found = candidates(await scan(), serial);
        if (!retry || x.session) return;
        const signature = JSON.stringify(
          found.map((p) => [p.path, p.serialNumber]).sort(),
        );
        if (!found.length) {
          lastSeen = "";
          return;
        }
        if (signature === lastSeen) return;
        lastSeen = signature;
        if (found.length === 1 && serial && found[0].serialNumber === serial) {
          try {
            await attach(await usb(x.c, found[0].path), serial);
          } catch {
            void v.window.showWarningMessage(
              "XRP reconnect failed. Use XRP: Connect to retry.",
            );
          }
          return;
        }
        const message =
          found.length > 1
            ? "Multiple possible XRP devices detected."
            : choices(found)[0].description +
              " detected on " +
              found[0].path +
              ".";
        void v.window
          .showInformationMessage(message, "Select USB device")
          .then((action) => {
            if (action && retry && !x.session)
              void v.commands.executeCommand("xrp.connect");
          });
      } catch {
        // A transient enumeration failure should not disable future scans.
      } finally {
        x.connecting = false;
      }
    }
    function poll() {
      if (x.provisioning) return;
      if (settings().get("autoReconnect")) void checkBoot();
      void discover();
    }
    const timer = setInterval(poll, 3000);
    poll();
    x.add(
      new v.Disposable(() => {
        clearInterval(timer);
        disconnect();
      }),
    );
  },
};
