import * as v from "vscode";
import { XRPContext, XRPFeature, confirm } from "../core";
import { fs, walk, copyFile, child, exists, F } from "../providers/storage";
import { Board, Bundled, verifyFirmware } from "../providers/firmware";
async function folder() {
  return (
    await v.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
    })
  )?.[0];
}
async function backup(x: XRPContext, restore = false) {
  const root = x.root;
  const kind = x.drive
    ? await v.window.showQuickPick(["Local folder", "Google Drive"])
    : "Local folder";
  if (!kind) return false;
  let dir =
    kind === "Local folder" ? await folder() : child(x.drive!, "Backups");
  if (!dir) return false;
  if (restore && kind === "Google Drive") {
    const name = await v.window.showQuickPick(
      (await fs.readDirectory(dir))
        .filter((e) => e[1] === F.Directory)
        .map((e) => e[0]),
    );
    if (!name) return false;
    dir = child(dir, name);
  }
  if (!restore) {
    dir = child(
      dir,
      "XRP-" +
        root.authority +
        "-" +
        new Date().toISOString().replaceAll(":", "-"),
    );
    await fs.createDirectory(dir);
  } else if (
    !(await confirm(
      "Restore " +
        dir.path +
        " to XRP " +
        root.authority +
        "? Matching files including startup code will be replaced.",
    ))
  )
    return false;
  const source = restore ? dir : root,
    dest = restore ? root : dir;
  return x.progress(restore ? "Restoring" : "Backing up", async (token) => {
    let count = 0;
    await walk(source, async (file, relative) => {
      if (token.isCancellationRequested)
        throw Error("Transfer cancelled. Some files may have been copied.");
      await copyFile(file, v.Uri.joinPath(dest, relative));
      count++;
    });
    void v.window.showInformationMessage(
      "Transferred " + count + " files to " + dest.path,
    );
    return count > 0;
  });
}
async function beforeUpdate(x: XRPContext) {
  const choice = await v.window.showWarningMessage(
    "Save a backup first? Updating can replace robot files.",
    { modal: true },
    "Back up",
    "Skip backup",
  );
  return choice === "Back up" ? backup(x) : choice === "Skip backup";
}
type Manifest = { urls: [string, string][]; deps?: [string, string][] };
export interface DriverProvider {
  files(path: string): Promise<Map<string, v.Uri>>;
}
class Catalog implements DriverProvider {
  constructor(private x: XRPContext) {}
  async files(path: string) {
    const files = new Map<string, v.Uri>(),
      seen = new Set<string>();
    const visit = async (p: string) => {
      if (seen.has(p)) return;
      seen.add(p);
      const manifest: Manifest = JSON.parse(
        Buffer.from(await fs.readFile(this.x.resource(p))).toString(),
      );
      for (const [, dep] of manifest.deps ?? []) await visit(dep);
      for (const [dest, src] of manifest.urls)
        if (/\.(py|bin)$/.test(src)) files.set(dest, this.x.resource(src));
    };
    await visit(path);
    return files;
  }
}
export const maintenance: XRPFeature = {
  id: "maintenance",
  activate(x) {
    const firmware = new Bundled(async (path) => fs.readFile(x.resource(path)));
    const drivers = new Catalog(x);
    x.command("backup", () => backup(x));
    x.command("restore", () => backup(x, true));
    x.command("firmware", async () => {
      if (x.session?.link.label.startsWith("BLE"))
        throw Error("Use USB for firmware updates");
      const machine = x.info?.machine.match(/RP(?:2040|2350)/)?.[0];
      const board = (machine ??
        (await v.window.showQuickPick(["RP2040", "RP2350"], {
          placeHolder: "Select the XRP controller for recovery",
        }))) as Board | undefined;
      if (!board || (x.info && !(await beforeUpdate(x)))) return;
      const [release] = await firmware.listReleases(board);
      const bytes = await firmware.download(release);
      if (
        !(await confirm(
          "Install XRP MicroPython " +
            release.version +
            " on " +
            board +
            "? Use the BOOTSEL button while connecting USB, then select the mounted boot drive.",
        ))
      )
        return;
      const dir = await folder();
      if (!dir) return;
      const info = await fs.readFile(child(dir, "INFO_UF2.TXT"));
      verifyFirmware(release, Buffer.from(info).toString(), bytes);
      if (!(await confirm("Flash " + board + " at " + dir.fsPath + "?")))
        return;
      x.session?.shutdown();
      await fs.writeFile(child(dir, "firmware.uf2"), bytes);
      const start = Date.now();
      await x.progress("Waiting for the XRP to reconnect", async (token) => {
        while (
          !x.info &&
          Date.now() - start < 25000 &&
          !token.isCancellationRequested
        )
          await new Promise((r) => setTimeout(r, 500));
        if (
          !x.info?.version.includes(release.version) ||
          !x.info.machine.includes(board)
        )
          void v.window.showWarningMessage(
            "Firmware copied. Reconnect over USB and verify the MicroPython version in Robot.",
          );
        else void v.window.showInformationMessage("Firmware version verified.");
      });
    });
    for (const key of ["library", "drivers"])
      x.command(key, async () => {
        const root = x.root,
          lib = child(root, "lib"),
          files = new Map<string, v.Uri>();
        if (key === "library") {
          if (!(await beforeUpdate(x))) return;
          await walk(x.resource("libraries"), async (u, p) => {
            if (p !== "main.py") files.set(p, u);
          });
        } else {
          const { drivers: catalog } = JSON.parse(
            Buffer.from(
              await fs.readFile(x.resource("drivers/drivers.json")),
            ).toString(),
          );
          const item = await v.window.showQuickPick<{
            label: string;
            url: string;
          }>(
            catalog.map((d: any) => ({
              label: d.friendlyName + " · " + d.version,
              url: d.url,
            })),
          );
          if (!item) return;
          for (const [name, u] of await drivers.files(item.url))
            files.set(name, u);
        }
        if (
          !files.size ||
          !(await confirm(
            "Install " +
              (key === "library"
                ? "XRPLib 2.1.3 and examples"
                : "driver and dependencies") +
              "? Replace " +
              files.size +
              " matching files under /lib.",
          ))
        )
          return;
        await x.progress("Installing files", async (token) => {
          for (const [name, u] of files) {
            if (token.isCancellationRequested)
              throw Error("Partial install. Run the installer again.");
            await copyFile(u, v.Uri.joinPath(lib, name));
          }
          if (key === "library" && !(await exists(child(root, "main.py"))))
            await copyFile(
              x.resource("libraries/main.py"),
              child(root, "main.py"),
            );
        });
        void v.window.showInformationMessage(
          "Installed. Restart the XRP to load the new library.",
        );
        await v.commands.executeCommand("xrp.refresh");
      });
  },
};
