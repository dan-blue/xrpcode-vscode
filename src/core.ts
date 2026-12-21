import type { BootDrive } from "./device/bootloader";
import * as v from "vscode";
import { Session } from "./device/session";
import { Files, Robot, child, F } from "./providers/storage";
import { StringDecoder } from "node:string_decoder";
export interface XRPFeature {
  id: string;
  activate(ctx: XRPContext): void;
  dispose?(): void;
}
export const confirm = async (message: string) =>
  (await v.window.showWarningMessage(message, { modal: true }, "Continue")) ===
  "Continue";
export const fail = (error: unknown) =>
  void v.window.showErrorMessage(
    "XRP: " + (error instanceof Error ? error.message : String(error)),
  );
export class Item extends v.TreeItem {
  constructor(
    name: string,
    command?: string,
    icon?: string,
    readonly uri?: v.Uri,
    folder = false,
  ) {
    super(
      name,
      folder
        ? v.TreeItemCollapsibleState.Collapsed
        : v.TreeItemCollapsibleState.None,
    );
    if (command) this.command = { command: "xrp." + command, title: name };
    if (icon) this.iconPath = new v.ThemeIcon(icon);
    if (uri) {
      this.resourceUri = uri;
      this.contextValue =
        uri.path === "/" ? "root" : folder ? "folder" : "file";
      if (!folder)
        this.command = {
          command: "vscode.open",
          title: name,
          arguments: [uri],
        };
    }
  }
}
export class XRPContext {
  provisioning = false;
  connecting = false;
  activeCommands = 0;
  boots: BootDrive[] = [];
  session?: Session;
  info?: Awaited<ReturnType<Session["info"]>>;
  drive?: v.Uri;
  events = new v.EventEmitter<void>();
  output = new v.EventEmitter<string>();
  decoder = new StringDecoder();
  terminal?: v.Terminal;
  status = v.window.createStatusBarItem(v.StatusBarAlignment.Left, 50);
  robot = new Files(
    new Robot((u) => {
      const s = this.device;
      if (this.info?.id !== u.authority)
        throw Error("Connect the matching robot");
      if (s.running)
        throw Error("Stop the program before accessing robot files");
      return s;
    }),
    () => this.events.fire(),
  );
  constructor(readonly c: v.ExtensionContext) {
    this.add(
      this.events,
      this.output,
      this.status,
      this.robot.changes,
      v.workspace.registerFileSystemProvider("xrp", this.robot, {
        isCaseSensitive: true,
      }),
    );
  }
  add(...d: v.Disposable[]) {
    this.c.subscriptions.push(...d);
  }
  get device() {
    if (!this.session) throw Error("Connect an XRP first");
    return this.session;
  }
  get root() {
    if (!this.info) throw Error("Connect an XRP first");
    return v.Uri.from({ scheme: "xrp", authority: this.info.id, path: "/" });
  }
  resource(path: string) {
    return v.Uri.joinPath(this.c.extensionUri, "resources", path);
  }
  command(name: string, action: (...args: any[]) => unknown) {
    this.add(
      v.commands.registerCommand("xrp." + name, async (...args) => {
        try {
          if (this.provisioning)
            throw Error(
              "Provisioning in progress. See XRP Provisioning for details.",
            );
          this.activeCommands++;
          try {
            return await action(...args);
          } finally {
            this.activeCommands--;
          }
        } catch (e) {
          fail(e);
        }
      }),
    );
  }
  progress<T>(title: string, task: (token: v.CancellationToken) => Promise<T>) {
    return v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        title: "XRP · " + title,
        cancellable: true,
      },
      (_, token) => task(token),
    );
  }
  private ready?: Promise<void>;
  async open() {
    if (!this.terminal) {
      let started!: () => void;
      this.ready = new Promise((resolve) => {
        started = resolve;
      });
      this.terminal = v.window.createTerminal({
        name: "XRP REPL",
        pty: {
          onDidWrite: this.output.event,
          open: () => {
            this.output.fire("XRP MicroPython\r\n");
            started();
          },
          close: () => {
            this.terminal = undefined;
            started();
          },
          handleInput: (s: string) => this.session?.input(s).catch(fail),
        },
      });
      this.add(this.terminal);
    }
    const terminal = this.terminal;
    terminal.show(true);
    await this.ready;
    if (terminal !== this.terminal) throw Error("XRP terminal closed");
  }
}
export function views(x: XRPContext) {
  const item = (k: string, icon: string) =>
    new Item(
      x.c.extension.packageJSON.contributes.commands.find(
        (o: any) => o.command === "xrp." + k,
      ).title,
      k,
      icon,
    );
  const menus: Record<string, () => Item[]> = {
    robot: () =>
      x.info
        ? [
            new Item(
              "XRP-" + x.info.id.slice(-5) + " · " + x.device.link.label,
              undefined,
              "circuit-board",
            ),
            new Item(x.info.machine),
            new Item(
              "Battery · " +
                (x.info.battery ? x.info.battery.toFixed(2) + " V" : "unknown"),
            ),
            new Item(x.info.version),
            x.info.library === "not installed"
              ? new Item("Install XRPLib", "library", "cloud-download")
              : new Item("XRPLib " + x.info.library),
            item("disconnect", "debug-disconnect"),
          ]
        : [
            ...x.boots.flatMap((d) => [
              new Item(d.board + " · Bootloader Mode", undefined, "warning"),
              new Item(
                d.mount ?? d.device + " · Unmounted",
                undefined,
                "drive",
              ),
            ]),
            ...(x.boots.length
              ? [item("installFirmware", "cloud-download")]
              : []),
            item("connect", "plug"),
          ],
    files: () =>
      x.info
        ? [new Item("XRP", "", "root-folder", x.root, true)]
        : [item("connect", "plug")],
    drive: () =>
      x.drive
        ? [
            new Item("XRPCode", "", "cloud", x.drive, true),
            item("importDrive", "cloud-upload"),
            item("signOut", "sign-out"),
          ]
        : [item("signIn", "sign-in")],
    tools: () => [
      item("run", "play"),
      item("once", "debug-start"),
      item("stop", "debug-stop"),
      item("repl", "terminal"),
      item("deploy", "cloud-upload"),
      item("dashboard", "graph"),
      item("gamepad", "device-desktop"),
      item("examples", "book"),
      item("help", "question"),
    ],
    maintenance: () => [
      item("provision", "server-process"),
      item("bootloader", "debug-restart"),
      item("firmware", "chip"),
      item("library", "library"),
      item("drivers", "extensions"),
      item("backup", "archive"),
      item("restore", "history"),
      item("stubs", "symbol-method"),
    ],
  };
  for (const [key, menu] of Object.entries(menus)) {
    x.add(
      v.window.registerTreeDataProvider("xrp." + key, {
        onDidChangeTreeData: x.events.event,
        getTreeItem: (n: Item) => n,
        getChildren: async (n?: Item) => {
          if (!n?.uri) return menu();
          const u = n.uri;
          return (await v.workspace.fs.readDirectory(u))
            .sort(([a, t], [b, s]) => s - t || a.localeCompare(b))
            .map(
              ([name, type]) =>
                new Item(
                  name,
                  undefined,
                  type === F.Directory ? "folder" : "file",
                  child(u, name),
                  type === F.Directory,
                ),
            );
        },
      }),
    );
  }
  x.add(
    x.events.event(() => {
      x.status.text = x.info
        ? "$(plug) XRP-" +
          x.info.id.slice(-5) +
          " " +
          (x.info.battery ? x.info.battery.toFixed(1) + "V" : "")
        : x.boots.length
          ? "$(warning) XRP · BOOTSEL"
          : "$(plug) XRP";
      x.status.command = x.info
        ? "xrp.disconnect"
        : x.boots.length
          ? "xrp.installFirmware"
          : "xrp.connect";
      x.status.show();
    }),
  );
  for (const [cmd, icon] of [
    ["run", "play"],
    ["stop", "debug-stop"],
  ]) {
    const bar = v.window.createStatusBarItem(v.StatusBarAlignment.Left, 49);
    bar.command = "xrp." + cmd;
    bar.text = "$(" + icon + ")";
    bar.tooltip = "XRP " + cmd;
    bar.show();
    x.add(bar);
  }
  x.events.fire();
}
