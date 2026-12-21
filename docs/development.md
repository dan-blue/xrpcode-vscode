# Developing XRPCode

## Add a feature

Create a module under src/features, import it in src/extension.ts and append it to the features array. A small example follows.

```ts
import * as v from "vscode"
import type { XRPFeature } from "../core"

export const identify: XRPFeature = {
  id: "identify",
  activate(x) {
    x.command("identify", async () => {
      if (x.device.running) throw Error("Stop the current program first")
      const info = await x.device.info()
      await v.window.showInformationMessage(info.machine)
    })
  }
}
```

Declare xrp.identify under contributes.commands in package.json. Use a %identify% title with entries in both package.nls files. Register subscriptions with x.add and refresh views through x.events.fire(). The registry is internal. It does not execute workspace plugins.

DeviceTransport handles the wire protocol. Session owns the serialized REPL. Use exec for commands and read/write for files. Stop bypasses the queue. Use workspace.fs and x.root for robot paths and x.drive for authenticated Drive paths. Implement StorageProvider to reuse Files. Select alternate firmware and driver providers in maintenance. Keep release verification independent of the download source. Run python3 test/stubs.py after updating the XRPLib sources.

## Migration checklist

| Source capability | Where to verify |
|---|---|
| USB, auto-connect, BLE, REPL and interrupt | Robot and terminal, including unplug and busy ports |
| File management, upload, download, reset | Explorer, Robot Files and Command Palette |
| Run, startup, repeated imports | Run the same entry twice with edits to a dependency, then power cycle |
| Drive and backup | Sign in, save, run, backup a binary file, restore and sign out |
| Libraries, drivers and UF2 | Maintenance, BOOTSEL recovery and post-update versions |
| Python language services and examples | Configure completion and open a Python example |
| Gamepad and dashboard | BLE controls, panel blur, disconnect, sensor sampling and live output |
| Documentation and language | Help commands, Spanish command names and native themes |
| Browser editor, server, Blockly and robot telemetry | Omitted |

Test the packaged VSIX with both controllers on Windows, Linux and macOS. Confirm an untrusted workspace disables the extension. Test interrupted writes on disposable files and restore from a verified backup. Check a denied Google consent, an expired token, a school account and a folder with multiple pages. Test missing Python and mpy-cross tooling, version compatibility, and offline use.

The first release uses bundled firmware and drivers. School release feeds, GitHub/GitLab classroom automation and instructor review modules are future work. Normal Git workflows remain available in VS Code. The extension does not monitor student editing or assess authorship.
