import * as v from "vscode";
import { randomBytes, createHash } from "node:crypto";
import { createServer } from "node:http";
import { posix } from "node:path";
import { XRPFeature } from "../core";
import {
  Entry,
  F,
  Files,
  StorageProvider,
  child,
  copyFile,
  exists,
} from "./storage";
import { pathOf } from "../device/session";
const api = "https://www.googleapis.com/drive/v3/files";
const folder = "application/vnd.google-apps.folder";
type FileInfo = { id: string; name: string; mimeType: string; size?: string };
const nonce = () => randomBytes(32).toString("base64url");
async function grant(fields: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams(fields),
  });
  if (!res.ok)
    throw Error(
      "Google authentication failed. Check desktop OAuth credentials and reconnect.",
    );
  return (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
}
async function authorize(client_id: string, client_secret: string) {
  const state = nonce(),
    verifier = nonce();
  const server = createServer();
  try {
    await new Promise<void>((ok, no) =>
      server.once("error", no).listen(0, "127.0.0.1", ok),
    );
    const addr = server.address();
    if (!addr || typeof addr === "string")
      throw Error("Cannot start Google callback");
    const redirect_uri = "http://127.0.0.1:" + addr.port;
    const params = new URLSearchParams({
      client_id,
      redirect_uri,
      state,
      scope: "https://www.googleapis.com/auth/drive.file",
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    const code = await new Promise<string>((ok, no) => {
      const timer = setTimeout(
        () => no(Error("Google sign-in expired")),
        180000,
      );
      server.on("close", () => clearTimeout(timer));
      server.on("request", (req, res) => {
        const q = new URL(req.url || "/", redirect_uri).searchParams;
        if (q.get("state") !== state) {
          res.writeHead(400).end();
          return;
        }
        res.end("Return to VS Code to finish signing in.");
        if (q.has("code")) ok(q.get("code")!);
        else no(Error("Sign-in cancelled"));
      });
      v.env
        .openExternal(
          v.Uri.parse(
            "https://accounts.google.com/o/oauth2/v2/auth?" + params,
            true,
          ),
        )
        .then((open) => {
          if (!open) no(Error("Cannot open browser"));
        }, no);
    });
    return grant({
      client_id,
      client_secret,
      code,
      redirect_uri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    });
  } finally {
    server.close();
  }
}
type Account = {
  client_id: string;
  client_secret: string;
  refresh_token: string;
};
export class Google implements StorageProvider {
  account?: Account;
  root = "";
  token = "";
  until = 0;
  async request(url: string, method = "GET", data?: Uint8Array | object) {
    if (!this.account) throw Error("Connect Google Drive first");
    if (Date.now() >= this.until) {
      const result = await grant({
        ...this.account,
        grant_type: "refresh_token",
      });
      this.token = result.access_token;
      this.until = Date.now() + (result.expires_in - 60) * 1000;
    }
    const binary = data instanceof Uint8Array;
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": binary
          ? "application/octet-stream"
          : "application/json",
      },
      body: binary ? Buffer.from(data) : JSON.stringify(data),
    });
    if (!res.ok)
      throw Error(
        "Drive " + res.status + " · " + (await res.text()).slice(0, 300),
      );
    return res;
  }
  async children(parent: string) {
    const result: FileInfo[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q: "'" + parent + "' in parents and trashed=false",
        fields: "nextPageToken,files(id,name,mimeType,size)",
        pageToken,
        pageSize: "1000",
      });
      const page = (await (await this.request(api + "?" + params)).json()) as {
        files: FileInfo[];
        nextPageToken?: string;
      };
      result.push(...page.files);
      pageToken = page.nextPageToken || "";
    } while (pageToken);
    return result;
  }
  async find(parent: string, name: string) {
    const matches = (await this.children(parent)).filter(
      (f) => f.name === name,
    );
    if (matches.length > 1) throw Error("Ambiguous Drive filename: " + name);
    return matches[0];
  }
  async create(parent: string, name: string, dir: boolean) {
    return (await (
      await this.request(api, "POST", {
        name,
        parents: [parent],
        mimeType: dir ? folder : "application/octet-stream",
      })
    ).json()) as FileInfo;
  }
  async init(account: Account) {
    this.account = account;
    this.until = 0;
    const file =
      (await this.find("root", "XRPCode")) ??
      (await this.create("root", "XRPCode", true));
    if (file.mimeType !== folder) throw Error("XRPCode must be a folder");
    this.root = file.id;
    return v.Uri.from({
      scheme: "xrpdrive",
      authority: createHash("sha256")
        .update(this.root)
        .digest("hex")
        .slice(0, 16),
      path: "/",
    });
  }
  async id(u: v.Uri) {
    if (
      !this.account ||
      u.authority !==
        createHash("sha256").update(this.root).digest("hex").slice(0, 16)
    )
      throw Error("Reconnect the original Drive account");
    let id = this.root;
    for (const name of pathOf(u.path).split("/").filter(Boolean)) {
      const file = await this.find(id, name);
      if (!file) throw v.FileSystemError.FileNotFound(u);
      id = file.id;
    }
    return id;
  }
  parent(u: v.Uri) {
    return this.id(v.Uri.joinPath(u, ".."));
  }
  async list(u: v.Uri): Promise<Entry[]> {
    return (await this.children(await this.id(u))).map((f) => [
      f.name,
      f.mimeType === folder ? F.Directory : F.File,
      Number(f.size || 0),
    ]);
  }
  async read(u: v.Uri) {
    return Buffer.from(
      await (
        await this.request(api + "/" + (await this.id(u)) + "?alt=media")
      ).arrayBuffer(),
    );
  }
  async mkdir(u: v.Uri) {
    await this.create(await this.parent(u), posix.basename(u.path), true);
  }
  async write(u: v.Uri, data: Uint8Array) {
    const parent = await this.parent(u),
      name = posix.basename(u.path);
    const file =
      (await this.find(parent, name)) ??
      (await this.create(parent, name, false));
    await this.request(
      "https://www.googleapis.com/upload/drive/v3/files/" +
        file.id +
        "?uploadType=media",
      "PATCH",
      data,
    );
  }
  async remove(u: v.Uri) {
    await this.request(api + "/" + (await this.id(u)), "PATCH", {
      trashed: true,
    });
  }
  async move(a: v.Uri, b: v.Uri) {
    const from = await this.parent(a),
      to = await this.parent(b);
    if (await this.find(to, posix.basename(b.path)))
      throw v.FileSystemError.FileExists(b);
    await this.request(
      api +
        "/" +
        (await this.id(a)) +
        (from === to ? "" : "?addParents=" + to + "&removeParents=" + from),
      "PATCH",
      { name: posix.basename(b.path) },
    );
  }
}
export const drive: XRPFeature = {
  id: "drive",
  activate(x) {
    const service = new Google(),
      files = new Files(service, () => x.events.fire());
    x.add(
      files.changes,
      v.workspace.registerFileSystemProvider("xrpdrive", files, {
        isCaseSensitive: true,
      }),
    );
    const key = "xrp.google.account";
    x.command("signIn", async () => {
      let account: Account;
      const stored = await x.c.secrets.get(key);
      if (stored) account = JSON.parse(stored);
      else {
        const client_id =
          v.workspace.getConfiguration("xrp").get<string>("googleClientId") ||
          (await v.window.showInputBox({
            prompt: "Google desktop OAuth client ID",
          }));
        if (!client_id) return;
        const client_secret = await v.window.showInputBox({
          prompt: "Desktop OAuth client secret",
          password: true,
        });
        if (!client_secret) return;
        const { refresh_token } = await authorize(client_id, client_secret);
        if (!refresh_token) throw Error("No Google refresh token");
        account = { client_id, client_secret, refresh_token };
      }
      x.drive = await service.init(account);
      await x.c.secrets.store(key, JSON.stringify(account));
      x.events.fire();
    });
    x.command("signOut", async () => {
      service.account = undefined;
      service.token = "";
      service.root = "";
      x.drive = undefined;
      await x.c.secrets.delete(key);
      x.events.fire();
    });
    x.command("importDrive", async () => {
      if (!x.drive) throw Error("Connect Google Drive first");
      const picks = await v.window.showOpenDialog({
        canSelectMany: true,
        openLabel: "Import downloaded XRPWeb or local files",
      });
      for (const file of picks || []) {
        const dest = child(x.drive, posix.basename(file.path));
        if (await exists(dest)) throw v.FileSystemError.FileExists(dest);
        await copyFile(file, dest);
      }
    });
  },
};
