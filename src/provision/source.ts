import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { rcompare, valid, prerelease, gt } from "semver";
import { Board, hashes } from "../providers/firmware";

export const defaultRepo =
  "https://github.com/dan-blue/gfu_xrp_robot_filesystem.git";
const run = promisify(execFile);
const options = {
  timeout: 90000,
  maxBuffer: 8 * 1024 * 1024,
  env: {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "https",
  },
};
export function remoteUrl(input: string) {
  const u = new URL(input.trim());
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname === "/"
  )
    throw Error("Enter an HTTPS Git URL without embedded credentials.");
  return u.toString().replace(/\/$/, "");
}
export type Revision = {
  name: string;
  ref: string;
  sha: string;
  version?: string;
};
export function refs(raw: string): Revision[] {
  const all = new Map(
    raw
      .trim()
      .split("\n")
      .map((line) => {
        const [sha, ref] = line.split("\t");
        return [ref, sha] as const;
      }),
  );
  const head = all.get("HEAD");
  if (!head || !/^[0-9a-f]{40,64}$/.test(head))
    throw Error("Repository has no default commit.");
  const branch = raw.match(/^ref: refs\/heads\/([^\t]+)\tHEAD/m)?.[1];
  const tags: Revision[] = [];
  for (const [ref, hash] of all) {
    if (!ref?.startsWith("refs/tags/") || ref.endsWith("^{}")) continue;
    const name = ref.slice(10);
    tags.push({
      name,
      ref,
      sha: all.get(ref + "^{}") ?? hash,
      version: valid(name) ?? undefined,
    });
  }
  tags.sort((a, b) =>
    a.version && b.version
      ? rcompare(a.version, b.version)
      : a.version
        ? -1
        : b.version
          ? 1
          : b.name.localeCompare(a.name, undefined, { numeric: true }),
  );
  return [{ name: branch || "HEAD", ref: "HEAD", sha: head }, ...tags];
}
export function latest(revisions: Revision[], previous?: Revision) {
  const release = revisions.find((r) => r.version && !prerelease(r.version));
  return {
    release,
    newer:
      !!release &&
      !!previous &&
      (previous.version
        ? gt(release.version!, previous.version)
        : release.sha !== previous.sha),
  };
}
export async function checkRemote(url: string) {
  return refs(
    (
      await run(
        "git",
        ["ls-remote", "--symref", remoteUrl(url), "HEAD", "refs/tags/*"],
        options,
      )
    ).stdout,
  );
}
export type Files = Map<string, Buffer>;
const max = 4 * 1024 * 1024;
function include(path: string) {
  if (
    path
      .split("/")
      .some(
        (part) =>
          !part ||
          part.startsWith(".") ||
          ["__pycache__", "node_modules", "venv"].includes(part),
      )
  )
    return false;
  if (/(^|\/)(credentials|client_secret[^/]*)\.json$/i.test(path)) return false;
  if (
    !/\.(py|mpy|json|txt|csv|bin|dat|html|css|js|png|jpg|bmp|wav|ini|cfg)$/i.test(
      path,
    ) ||
    /^(readme|license|changelog)\.txt$/i.test(path)
  )
    return false;
  if (/[\\:\x00-\x1f]/.test(path) || Buffer.byteLength(path) > 210)
    throw Error("Unsupported device path: " + path);
  return true;
}
function collect() {
  const files: Files = new Map();
  let size = 0;
  return {
    files,
    async add(path: string, length: number, read: () => Promise<Buffer>) {
      if (!include(path)) return;
      if ((size += length) > max || files.size >= 600)
        throw Error(
          "Choose a smaller robot filesystem (4 MiB or 600 files maximum).",
        );
      const data = await read();
      if (data.length !== length)
        throw Error("Source changed while reading " + path);
      files.set(path, data);
    },
  };
}
export async function folderFiles(dir: string) {
  const bundle = collect();
  async function visit(prefix: string) {
    for (const d of await readdir(join(dir, prefix), { withFileTypes: true })) {
      if (
        d.name.startsWith(".") ||
        ["__pycache__", "venv", "node_modules"].includes(d.name)
      )
        continue;
      const path = prefix + d.name,
        file = join(dir, path);
      if (d.isDirectory()) await visit(path + "/");
      else if (d.isFile() && include(path)) {
        await bundle.add(path, (await stat(file)).size, () => readFile(file));
      }
    }
  }
  await visit("");
  return bundle.files;
}
export async function remoteFiles(url: string, revision: Revision) {
  const cwd = await mkdtemp(join(tmpdir(), "xrp-robot-"));
  const git = (args: string[]) => run("git", args, { ...options, cwd });
  try {
    // Read Git blobs directly. No checkout, symlink traversal, hooks or build scripts.
    await git(["init", "--bare", "--quiet"]);
    await git([
      "fetch",
      "--quiet",
      "--depth=1",
      "--no-tags",
      remoteUrl(url),
      revision.ref,
    ]);
    if (
      (await git(["rev-parse", "FETCH_HEAD^{commit}"])).stdout.trim() !==
      revision.sha
    )
      throw Error("The selected revision changed. Check releases again.");
    const tree = (await git(["ls-tree", "-rlz", revision.sha])).stdout;
    const bundle = collect();
    for (const line of tree.split("\0")) {
      const m = line.match(
        /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t([\s\S]+)$/,
      );
      if (m)
        await bundle.add(
          m[3],
          Number(m[2]),
          async () =>
            (
              await run("git", ["cat-file", "blob", m[1]], {
                ...options,
                cwd,
                encoding: "buffer",
              })
            ).stdout,
        );
    }
    return bundle.files;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
export function digest(b: Buffer) {
  return createHash("sha256").update(b).digest("hex");
}
export function overlay(base: Files, custom: Files) {
  if (!custom.size) throw Error("No robot files found in this source.");
  const files: Files = new Map();
  for (const [name, b] of base)
    files.set(name === "main.py" ? name : "lib/" + name, b);
  files.set("lib/ble/isrunning", Buffer.from([0]));
  for (const [name, b] of custom) files.set(name, b);
  for (const name of files.keys()) {
    const parts = name.split("/");
    while (parts.length > 1) {
      parts.pop();
      if (files.has(parts.join("/")))
        throw Error("File conflicts with folder: " + name);
    }
  }
  const rank = (name: string) =>
    name === "boot.py" ? 2 : name === "main.py" ? 1 : 0;
  return new Map(
    [...files].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)),
  );
}
export async function images(resources: string) {
  const load = async (name: string, expected: string) => {
    const b = await readFile(join(resources, "firmware", name));
    if (digest(b) !== expected) throw Error("Invalid bundled image: " + name);
    return b;
  };
  const nuke = await load(
    "flash_nuke.uf2",
    "f3c3b6a62d2d7e944f336bc2ec73393f00adfbb56b6fa7440ba7ee3d5ad5b49d",
  );
  const firmware: Record<Board, Buffer> = {
    RP2040: await load("firmware2040.uf2", hashes.RP2040),
    RP2350: await load("firmware2350.uf2", hashes.RP2350),
  };
  return { nuke, firmware };
}
