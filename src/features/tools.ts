import * as v from "vscode";
import { randomBytes } from "node:crypto";
import { XRPFeature, fail } from "../core";
export const tools: XRPFeature = {
  id: "tools",
  activate(x) {
    for (const kind of ["gamepad", "dashboard"])
      x.command(kind, () => {
        const s = x.device;
        const pad = kind === "gamepad";
        if (pad && !s.link.label.startsWith("BLE"))
          throw Error(
            "Connect over Bluetooth and run a program using XRPLib.gamepad.",
          );
        const p = v.window.createWebviewPanel(
          "xrp." + kind,
          pad ? "XRP Gamepad" : "XRP Sensors",
          v.ViewColumn.Beside,
          {
            enableScripts: true,
            localResourceRoots: [v.Uri.joinPath(x.c.extensionUri, "dist")],
          },
        );
        x.add(p);
        const nonce = randomBytes(16).toString("hex");
        const script = p.webview.asWebviewUri(
          v.Uri.joinPath(x.c.extensionUri, "dist", "panel.js"),
        );
        p.webview.html =
          "<!DOCTYPE html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'nonce-" +
          nonce +
          "'; style-src 'unsafe-inline'\"></head><body data-mode=\"" +
          kind +
          '"><div id="root"></div><script nonce="' +
          nonce +
          '" src="' +
          script +
          '"></script></body></html>';
        let enabled = false,
          busy = false,
          partial = "";
        const output = x.output.event((text) => {
          partial = (partial + text).slice(-8192);
          const lines = partial.split(/\r?\n/);
          partial = lines.pop() || "";
          for (const line of lines) {
            const m = line.match(/^XRP:([\w .-]{1,40})=(-?\d+(?:\.\d+)?)$/);
            if (m && !pad) void p.webview.postMessage({ [m[1]]: Number(m[2]) });
          }
        });
        const timer = setInterval(async () => {
          if (pad || busy || s.running || !enabled || !p.visible) return;
          busy = true;
          try {
            const result = await s.exec(
              "from XRPLib.reflectance import Reflectance\nfrom XRPLib.rangefinder import Rangefinder\n_r=Reflectance.get_default_reflectance()\nprint(_r.get_left(),_r.get_right(),Rangefinder.get_default_rangefinder().distance())",
            );
            const [Left, Right, Distance] = result.split(/\s+/).map(Number);
            await p.webview.postMessage({ Left, Right, Distance });
          } catch (e) {
            enabled = false;
            fail(e);
          } finally {
            busy = false;
          }
        }, 650);
        let queue = Promise.resolve();
        function send(values: number[]) {
          if (!pad || s.closed) return;
          queue = queue
            .then(async () => {
              for (let i = 0; i < 18; i += 9) {
                const packet = [85, 18];
                for (let j = i; j < i + 9; j++)
                  packet.push(j, Math.round((values[j] + 1) * 127.5));
                await s.link.write(Buffer.from(packet), true);
              }
            })
            .catch(fail);
        }
        const release = () => send(Array(18).fill(0));
        const handler = p.webview.onDidReceiveMessage((m) => {
          if (!pad) {
            enabled = m === true;
            return;
          }
          if (
            p.active &&
            Array.isArray(m) &&
            m.length === 18 &&
            m.every((n) => Number.isFinite(n) && Math.abs(n) <= 1)
          )
            send(m);
        });
        p.onDidChangeViewState(() => {
          if (!p.active) release();
        });
        const close = () => p.dispose();
        s.once("end", close);
        p.onDidDispose(() => {
          s.off("end", close);
          release();
          handler.dispose();
          clearInterval(timer);
          output.dispose();
        });
      });
  },
};
