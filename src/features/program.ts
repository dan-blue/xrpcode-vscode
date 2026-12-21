import * as v from "vscode";
import { posix, dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { XRPFeature, Item, confirm } from "../core";
import { child, exists, fs, copyFile, walk, F } from "../providers/storage";
import { settings } from "../device/transport";
import { launcher, cleanup } from "../device/launcher";
export function selected(arg?: Item | v.Uri) {
  const u =
    arg instanceof Item
      ? arg.uri
      : (arg ?? v.window.activeTextEditor?.document.uri);
  if (!u || u.scheme === "untitled") throw Error("Select a saved file");
  return u;
}
async function saved(u: v.Uri) {
  const doc = v.workspace.textDocuments.find(
    (d) => d.uri.toString() === u.toString(),
  );
  if (doc?.isDirty && !(await doc.save())) throw Error("Save cancelled");
}
export const program: XRPFeature = {
  id: "program",
  activate(x) {
    async function run(mode: string, arg?: v.Uri) {
      const s = x.device,
        u = selected(arg);
      if (!u.path.endsWith(".py")) throw Error("Choose a Python file");
      if (s.running) throw Error("Stop the current program first");
      await saved(u);
      if (u.scheme === "xrp" && u.authority !== x.root.authority)
        throw Error("Connect the original robot first");
      const main = child(x.root, "main.py");
      const target =
        u.scheme === "xrp"
          ? u
          : child(
              x.root,
              posix.basename(u.path) === "main.py"
                ? "xrp_app.py"
                : posix.basename(u.path),
            );
      if (mode !== "once") {
        if (target.path === "/main.py")
          throw Error(
            "Select an application file other than the startup launcher main.py.",
          );
        if (!x.c.globalState.get("startupWarning")) {
          if (
            !(await confirm(
              "Run replaces /main.py and sets this program to start on power-up. Use Run Once for temporary execution.",
            ))
          )
            return;
          await x.c.globalState.update("startupWarning", true);
        }
        if (
          u.scheme !== "xrp" &&
          (await exists(target)) &&
          !(await confirm("Replace " + target.path + " on the robot?"))
        )
          return;
        if (
          (await exists(main)) &&
          !Buffer.from(await fs.readFile(main))
            .toString()
            .startsWith("# XRPCode launcher") &&
          !(await confirm(
            "Replace the existing /main.py? Back up custom startup code first.",
          ))
        )
          return;
      }
      if (u.scheme !== "xrp" && mode !== "once") await copyFile(u, target);
      const code = "# XRPCode launcher\n" + launcher(target.path);
      if (mode !== "once") await fs.writeFile(main, Buffer.from(code));
      if (mode === "startup") return;
      await x.open();
      x.output.fire("\r\nRunning " + posix.basename(u.path) + "\r\n");
      const source =
        mode === "once"
          ? launcher(u.path, Buffer.from(await fs.readFile(u)).toString())
          : code;
      try {
        await s.exec(cleanup + source, true);
        x.output.fire("\r\n>>> ");
      } finally {
        x.events.fire();
      }
    }
    for (const mode of ["run", "once", "startup"])
      x.command(mode, (arg?: v.Uri) => run(mode, arg));
    x.command("stop", () => x.device.stop());
    x.command("deploy", async () => {
      const root = x.root;
      const folder = await v.window.showWorkspaceFolderPick();
      if (!folder || folder.uri.scheme === "xrp") return;
      const files: [v.Uri, v.Uri][] = [];
      await walk(
        folder.uri,
        async (u, path) => {
          if (/\.(py|mpy|json|txt|csv)$/.test(path))
            files.push([u, v.Uri.joinPath(root, path)]);
        },
        "",
        true,
      );
      if (
        !files.length ||
        !(await confirm(
          "Deploy " +
            files.length +
            " files, replacing matching paths including any main.py?\n" +
            files.map((f) => f[1].path).join("\n"),
        ))
      )
        return;
      await x.progress("Deploying", async (token) => {
        for (const [a, b] of files) {
          if (token.isCancellationRequested) return;
          await saved(a);
          await copyFile(a, b);
        }
      });
    });
    x.command("upload", async (arg?: Item | v.Uri) => {
      const u = selected(arg);
      await saved(u);
      const path = await v.window.showInputBox({
        prompt: "Robot path",
        value: "/" + posix.basename(u.path),
      });
      if (!path) return;
      if (!path.startsWith("/"))
        throw Error("Enter an absolute robot path beginning with /");
      const dest = x.root.with({ path });
      if (!(await exists(dest)) || (await confirm("Overwrite " + path + "?")))
        await copyFile(u, dest);
    });
    x.command("download", async (arg?: Item) => {
      const u = selected(arg),
        to = await v.window.showSaveDialog({
          defaultUri: v.Uri.file(posix.basename(u.path)),
        });
      if (to) await copyFile(u, to);
    });
    for (const k of ["newFile", "mkdir", "rename", "delete", "mount"])
      x.command(k, async (arg?: Item) => {
        const u = selected(arg);
        if (k === "mount")
          return v.workspace.updateWorkspaceFolders(
            v.workspace.workspaceFolders?.length || 0,
            0,
            { uri: u, name: u.scheme === "xrp" ? "XRP" : "XRP Drive" },
          );
        if (k === "delete") {
          if (
            await confirm("Permanently delete " + u.path + " and its contents?")
          )
            await fs.delete(u, { recursive: true });
          return;
        }
        const name = await v.window.showInputBox({
          prompt: "Name",
          value: k === "rename" ? posix.basename(u.path) : "",
        });
        if (!name) return;
        const to = child(k === "rename" ? v.Uri.joinPath(u, "..") : u, name);
        if (await exists(to)) throw Error("Name already exists");
        if (k === "rename") await fs.rename(u, to);
        else if (k === "mkdir") await fs.createDirectory(to);
        else {
          await fs.writeFile(to, new Uint8Array());
          await v.window.showTextDocument(to);
        }
      });
    x.command("compile", async () => {
      const u = selected();
      if (u.scheme !== "file" || !u.path.endsWith(".py"))
        throw Error("Choose a local .py file");
      await saved(u);
      const dest = u.fsPath.slice(0, -3) + ".mpy";
      if (
        (await exists(v.Uri.file(dest))) &&
        !(await confirm("Overwrite " + dest + "?"))
      )
        return;
      await promisify(execFile)(
        settings().get<string>("compiler")!,
        ["-o", dest, u.fsPath],
        { cwd: dirname(u.fsPath) },
      );
      void v.window.showInformationMessage("Compiled " + dest);
    });
    x.command("stubs", async () => {
      const config = v.workspace.getConfiguration("python.analysis");
      const paths = config.get<string[]>("extraPaths", []);
      await config.update(
        "extraPaths",
        [...new Set([...paths, x.resource("stubs").fsPath])],
        v.ConfigurationTarget.Global,
      );
    });
    x.command("examples", async () => {
      const root = x.resource("libraries/XRPExamples");
      const name = await v.window.showQuickPick(
        (await fs.readDirectory(root))
          .filter(
            ([n, t]) => t === F.File && n.endsWith(".py") && !n.startsWith("_"),
          )
          .map(([n]) => n),
      );
      if (name) {
        const doc = await v.workspace.openTextDocument({
          language: "python",
          content: Buffer.from(await fs.readFile(child(root, name))).toString(),
        });
        await v.window.showTextDocument(doc);
      }
    });
    for (const [name, url] of Object.entries({
      help: "https://xrpusersguide.readthedocs.io/",
      api: "https://open-stem.github.io/XRP_MicroPython/",
      course: "https://introtoroboticsv2.readthedocs.io/",
      forum: "https://xrp.discourse.group/",
    }))
      x.command(name, () => v.env.openExternal(v.Uri.parse(url)));
  },
};
