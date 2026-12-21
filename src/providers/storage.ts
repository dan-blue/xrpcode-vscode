import * as v from "vscode";
import { Session, quote, pathOf } from "../device/session";
import { posix } from "node:path";
export const F = v.FileType;
export type Entry = [string, v.FileType, number];
export interface StorageProvider {
  list(u: v.Uri): Promise<Entry[]>;
  read(u: v.Uri): Promise<Uint8Array>;
  write(u: v.Uri, data: Uint8Array): Promise<void>;
  remove(u: v.Uri, dir: boolean): Promise<void>;
  move(a: v.Uri, b: v.Uri): Promise<void>;
  mkdir(u: v.Uri): Promise<void>;
}
export class Robot implements StorageProvider {
  constructor(private current: (u: v.Uri) => Session) {}
  async list(u: v.Uri): Promise<Entry[]> {
    // VS Code probes the parent with stat before calling createDirectory.
    // On a fresh board even /lib can be missing. Only ENOENT is recoverable.
    const text = await this.current(u)
      .exec(
        "import os,json\nprint(json.dumps([[i[0],i[1],i[3] if len(i)>3 else 0] for i in os.ilistdir(" +
          quote(u.path) +
          ")]))",
      )
      .catch((error: unknown) => {
        if (
          error instanceof Error &&
          /OSError: \[Errno 2\] ENOENT\s*$/.test(error.message)
        ) {
          throw v.FileSystemError.FileNotFound(u);
        }
        throw error;
      });
    return JSON.parse(text).map(
      ([name, mode, size]: [string, number, number]) => [
        name,
        mode & 16384 ? F.Directory : F.File,
        size,
      ],
    );
  }
  read(u: v.Uri) {
    return this.current(u).read(u.path);
  }
  write(u: v.Uri, data: Uint8Array) {
    return this.current(u).write(u.path, data);
  }
  async mkdir(u: v.Uri) {
    await this.current(u).exec("import os\nos.mkdir(" + quote(u.path) + ")");
  }
  async move(a: v.Uri, b: v.Uri) {
    await this.current(a).exec(
      "import os\nos.rename(" + quote(a.path) + "," + quote(b.path) + ")",
    );
  }
  async remove(u: v.Uri, dir: boolean) {
    await this.current(u).exec(
      "import os\nos." + (dir ? "rmdir" : "remove") + "(" + quote(u.path) + ")",
    );
  }
}
export function child(u: v.Uri, name: string) {
  if (!name || /[\\/\x00-\x1f]/.test(name) || name === "." || name === "..")
    throw Error("Invalid filename");
  return v.Uri.joinPath(u, name);
}
export class Files implements v.FileSystemProvider {
  changes = new v.EventEmitter<v.FileChangeEvent[]>();
  onDidChangeFile = this.changes.event;
  times = new Map<string, number>();
  constructor(
    readonly storage: StorageProvider,
    private refresh: () => void,
  ) {}
  watch() {
    return new v.Disposable(() => {});
  }
  private changed(uri: v.Uri, type: v.FileChangeType) {
    this.times.set(uri.toString(), Date.now());
    this.changes.fire([{ uri, type }]);
    this.refresh();
  }
  async readDirectory(u: v.Uri): Promise<[string, v.FileType][]> {
    return (await this.storage.list(u)).map(([name, type]) => [name, type]);
  }
  async lookup(u: v.Uri): Promise<Entry | undefined> {
    const path = pathOf(u.path || "/");
    if (path === "/") return ["", F.Directory, 0];
    return (
      await this.storage.list(u.with({ path: posix.dirname(path) }))
    ).find((e) => e[0] === posix.basename(path));
  }
  async stat(u: v.Uri) {
    const entry = await this.lookup(u);
    if (!entry) throw v.FileSystemError.FileNotFound(u);
    return {
      type: entry[1],
      size: entry[2],
      ctime: 0,
      mtime: this.times.get(u.toString()) || 0,
    };
  }
  readFile(u: v.Uri) {
    return this.storage.read(u);
  }
  async writeFile(
    u: v.Uri,
    data: Uint8Array,
    opt: { create: boolean; overwrite: boolean },
  ) {
    const entry = await this.lookup(u);
    if (entry?.[1] === F.Directory) throw v.FileSystemError.FileIsADirectory(u);
    if (entry && !opt.overwrite) throw v.FileSystemError.FileExists(u);
    if (!entry && !opt.create) throw v.FileSystemError.FileNotFound(u);
    await this.storage.write(u, data);
    this.changed(
      u,
      entry ? v.FileChangeType.Changed : v.FileChangeType.Created,
    );
  }
  async createDirectory(u: v.Uri) {
    if (pathOf(u.path) === "/") return;
    const parent = v.Uri.joinPath(u, "..");
    if (parent.path !== "/") await this.createDirectory(parent);
    if ((await this.lookup(u))?.[1] === F.Directory) return;
    await this.storage.mkdir(u);
    this.changed(u, v.FileChangeType.Created);
  }
  async delete(u: v.Uri, opt: { recursive: boolean }) {
    if (pathOf(u.path) === "/") throw v.FileSystemError.NoPermissions();
    const dir = (await this.stat(u)).type === F.Directory;
    if (dir) {
      const entries = await this.readDirectory(u);
      if (!opt.recursive && entries.length) throw Error("Folder is not empty");
      for (const [name] of entries) await this.delete(child(u, name), opt);
    }
    await this.storage.remove(u, dir);
    this.changed(u, v.FileChangeType.Deleted);
  }
  async rename(a: v.Uri, b: v.Uri, opt: { overwrite: boolean }) {
    if (
      a.authority !== b.authority ||
      pathOf(a.path) === "/" ||
      pathOf(b.path) === "/"
    )
      throw v.FileSystemError.NoPermissions();
    const existing = await this.lookup(b);
    if (existing && (!opt.overwrite || existing[1] !== F.File))
      throw v.FileSystemError.FileExists(b);
    await this.storage.move(a, b);
    this.changed(a, v.FileChangeType.Deleted);
    this.changed(b, v.FileChangeType.Created);
  }
}
export const fs = v.workspace.fs;
export async function walk(
  u: v.Uri,
  visit: (uri: v.Uri, relative: string) => Promise<void>,
  prefix = "",
  project = false,
) {
  for (const [name, type] of await fs.readDirectory(u)) {
    if (
      type & F.SymbolicLink ||
      (project &&
        (name.startsWith(".") ||
          ["node_modules", "__pycache__", "venv"].includes(name)))
    )
      continue;
    const file = child(u, name);
    if (type === F.Directory)
      await walk(file, visit, prefix + name + "/", project);
    else if (type === F.File) await visit(file, prefix + name);
  }
}
export async function exists(u: v.Uri) {
  try {
    await fs.stat(u);
    return true;
  } catch (e) {
    if (e instanceof v.FileSystemError && e.code === "FileNotFound")
      return false;
    throw e;
  }
}
export async function copyFile(from: v.Uri, to: v.Uri) {
  await fs.createDirectory(v.Uri.joinPath(to, ".."));
  await fs.writeFile(to, await fs.readFile(from));
}
