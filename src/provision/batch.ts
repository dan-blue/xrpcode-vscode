import type { Board } from "../providers/firmware";
import type { Files } from "./source";
import { Session, quote } from "../device/session";

export type Mode = "erase" | "files" | "bootsel";
export interface Target {
  label: string;
  serial?: string;
  board?: Board;
  location?: string;
  generation?: string;
  drive?: string;
}
export type Report = (message: string) => void;
export type Job = (target: Target, report: Report) => Promise<void>;

// A failure on one USB port must not cancel another robot mid-flash.
export async function batch(
  targets: Target[],
  job: Job,
  log: (t: Target, s: string) => void,
) {
  if (!targets.length || targets.length > 10)
    throw Error("Select between one and ten robots.");
  const ids = new Set<string>();
  for (const t of targets) {
    for (const id of [t.serial, t.location, t.drive].filter(
      Boolean,
    ) as string[]) {
      if (ids.has(id)) throw Error("Duplicate device identity: " + id);
      ids.add(id);
    }
  }
  return Promise.all(
    targets.map(async (t) => {
      try {
        await job(t, (s) => log(t, s));
        log(t, "Complete");
        return true;
      } catch (e) {
        log(t, "Failed · " + (e instanceof Error ? e.message : String(e)));
        return false;
      }
    }),
  );
}

export function serialGate() {
  let tail = Promise.resolve();
  return async function exclusive<T>(work: () => Promise<T>) {
    const p = tail.then(work);
    tail = p.then(
      () => {},
      () => {},
    );
    return p;
  };
}

export function boardFor(machine: string): Board {
  const board = machine.match(/\bRP(2040|2350)\b/i)?.[0].toUpperCase();
  if (!/\bXRP\b/i.test(machine) || !board)
    throw Error("Expected XRP MicroPython, found " + machine);
  return board as Board;
}

export async function upload(
  s: Session,
  files: Files,
  report: Report,
  cancelled: () => boolean,
) {
  const folders = new Set<string>();
  const required = [...files.values()].reduce(
    (n, b) => n + Math.ceil(b.length / 4096) * 4096,
    0,
  );
  const free = Number(
    await s.exec("import os\n_v=os.statvfs('/')\nprint(_v[0]*_v[3])"),
  );
  if (!Number.isFinite(free) || free < required)
    throw Error("Not enough free space for the filesystem");
  let count = 0;
  for (const [name, bytes] of files) {
    if (cancelled())
      throw Error("Stopped before " + name + "; installation incomplete");
    const parts = name.split("/");
    parts.pop();
    let dir = "";
    for (const part of parts) {
      dir += "/" + part;
      if (folders.has(dir)) continue;
      const path = quote(dir);
      await s.exec(
        "import os\ntry:\n os.mkdir(" +
          path +
          ")\nexcept OSError:\n if not os.stat(" +
          path +
          ")[0]&16384: raise",
      );
      folders.add(dir);
    }
    report("Writing " + ++count + "/" + files.size + " · " + name);
    await s.write("/" + name, bytes);
    const data = await s.read("/" + name);
    if (!data.equals(bytes)) throw Error("Readback failed for " + name);
  }
}

export interface Station {
  open(t: Target): Promise<Session>;
  enter(t: Target, board: Board, session: Session): Promise<void>;
  reset(
    t: Target,
    board: Board,
    session: Session | undefined,
    report: Report,
  ): Promise<Session>;
}
export function provision(
  mode: Mode,
  station: Station,
  files: Files,
  cancelled: () => boolean,
): Job {
  return async (t, report) => {
    let session: Session | undefined;
    try {
      if (cancelled()) throw Error("Cancelled");
      let board = t.board,
        original: string | undefined;
      if (!t.drive) {
        report("Identifying controller");
        session = await station.open(t);
        const info = await session.info();
        board = boardFor(info.machine);
        original = info.id;
        if (mode === "bootsel") {
          report("Entering BOOTSEL");
          if (cancelled()) throw Error("Cancelled");
          await station.enter(t, board, session);
          return;
        }
      }
      if (!board) throw Error("Unknown board");
      if (mode === "erase") {
        if (cancelled()) throw Error("Cancelled");
        session = await station.reset(t, board, session, report);
        const info = await session.info();
        if (
          boardFor(info.machine) !== board ||
          (original && original !== info.id) ||
          !info.version.includes("1.25.0-preview.beta06")
        )
          throw Error("Controller or firmware verification failed");
      }
      if (!session) throw Error("Connect MicroPython over USB first");
      await upload(session, files, report, cancelled);
    } finally {
      session?.shutdown();
    }
  };
}
