import { it, expect, vi, afterEach } from "vitest";
import type { Uri } from "vscode";
import { posix } from "node:path";
import { Google } from "../src/providers/google";
import type { Session } from "../src/device/session";
import { Files, child, Robot } from "../src/providers/storage";
vi.mock("vscode", () => ({
  FileType: { Directory: 2, File: 1 },
  FileChangeType: { Created: 1, Changed: 2, Deleted: 3 },
  EventEmitter: class {
    fire() {}
  },
  workspace: { fs: {} },
  Uri: {
    from: (u: object) => ({
      ...u,
      with(p: object) {
        return { ...this, ...p };
      },
    }),
    joinPath: (u: Uri, ...p: string[]) => ({
      ...u,
      path: posix.join(u.path, ...p),
    }),
  },
  FileSystemError: {
    FileExists: () => Error("exists"),
    FileNotFound: () =>
      Object.assign(Error("missing"), { code: "FileNotFound" }),
  },
}));
afterEach(() => vi.unstubAllGlobals());
it("refreshes OAuth credentials, pages Drive and reads binary data", async () => {
  const calls: string[] = [];
  const replies: any[] = [
    { access_token: "test", expires_in: 3600 },
    { files: [], nextPageToken: "cursor" },
    {
      files: [
        {
          id: "folder",
          mimeType: "application/vnd.google-apps.folder",
          name: "XRPCode",
        },
      ],
    },
    { files: [{ id: "thing", name: "file.mpy", size: "2" }] },
    [0, 255],
  ];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    calls.push(url);
    if (calls.length > 1)
      expect(options.headers).toMatchObject({ Authorization: "Bearer test" });
    return new Response(
      replies.length === 1
        ? Uint8Array.from(replies.shift())
        : JSON.stringify(replies.shift()),
    );
  });
  const g = new Google();
  const root = await g.init({
    client_id: "id",
    client_secret: "secret",
    refresh_token: "refresh",
  });
  expect(calls[2]).toContain("pageToken=cursor");
  const file = child(root, "file.mpy");
  expect([...(await g.read(file))]).toEqual([0, 255]);
  expect(calls.at(-1)).toMatch(/thing\?alt=media$/);
  await expect(g.read({ ...file, authority: "wrong" } as Uri)).rejects.toThrow(
    "original",
  );
});
it("rejects expired credentials without attempting file requests", async () => {
  const fn = vi.fn(async () => new Response("", { status: 401 }));
  vi.stubGlobal("fetch", fn);
  await expect(
    new Google().init({
      client_id: "",
      client_secret: "",
      refresh_token: "invalid",
    }),
  ).rejects.toThrow("authentication");
  expect(fn).toHaveBeenCalledOnce();
});
it("creates parent folders in order and respects overwrite flags", async () => {
  const made: string[] = [];
  const store = {
    list: async () => [["existing", 1, 1] as [string, number, number]],
    mkdir: async (u: Uri) => {
      made.push(u.path);
    },
    move: vi.fn(),
    write: vi.fn(),
    remove: vi.fn(),
    read: vi.fn(),
  };
  const fs = new Files(store, () => {});
  const uri = { path: "/a/b", with: (p: object) => p } as Uri;
  await fs.createDirectory(uri);
  expect(made).toEqual(["/a", "/a/b"]);
  await expect(
    fs.writeFile(child(uri, "existing"), new Uint8Array(), {
      overwrite: false,
      create: true,
    }),
  ).rejects.toThrow("exists");
  expect(store.write).not.toHaveBeenCalled();
  expect(() => child(uri, "../escape")).toThrow();
});

it("reports missing /lib as FileNotFound so VS Code can create /lib/XRPLib", async () => {
  const commands: string[] = [];
  const exec = vi.fn(async (code: string) => {
    commands.push(code);
    if (commands.length === 1)
      throw Error(
        'Traceback (most recent call last):\r\n  File "<stdin>", line 2, in <module>\r\nOSError: [Errno 2] ENOENT',
      );
    return "[]";
  });
  const files = new Files(
    new Robot(() => ({ exec }) as unknown as Session),
    () => {},
  );
  const target = { path: "/lib/XRPLib", with: (p: object) => p } as Uri;
  await expect(files.stat(target)).rejects.toMatchObject({
    code: "FileNotFound",
  });
  await files.createDirectory(target);
  expect(commands.filter((c) => c.includes("os.mkdir"))).toEqual([
    'import os\nos.mkdir("/lib")',
    'import os\nos.mkdir("/lib/XRPLib")',
  ]);
});
it("preserves other filesystem failures when probing the library folder", async () => {
  const failure = Error("OSError: [Errno 5] EIO");
  const robot = new Robot(
    () =>
      ({
        exec: async () => {
          throw failure;
        },
      }) as unknown as Session,
  );
  await expect(robot.list({ path: "/lib" } as Uri)).rejects.toBe(failure);
});
