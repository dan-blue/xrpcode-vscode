import * as v from "vscode";
import { XRPContext, XRPFeature } from "../core";
import {
  defaultRepo,
  checkRemote,
  folderFiles,
  remoteFiles,
  remoteUrl,
  latest,
  overlay,
  images,
  Revision,
  Files,
} from "../provision/source";
import { Mode, batch, provision, Target } from "../provision/batch";
import {
  serialTargets,
  bootTargets,
  createStation,
} from "../provision/station";

async function chooseSource(x: XRPContext) {
  const choice = await v.window.showQuickPick(
    ["Git repository", "Local folder"],
    { title: "Provision · Robot filesystem source" },
  );
  if (choice === "Local folder") {
    const folder = (
      await v.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: "Use as robot root",
      })
    )?.[0];
    if (!folder) return;
    return { label: folder.fsPath, custom: await folderFiles(folder.fsPath) };
  }
  if (!choice) return;
  const input = await v.window.showInputBox({
    title: "Provision · HTTPS Git repository",
    value: x.c.globalState.get("provision.url", defaultRepo),
  });
  if (!input) return;
  const url = remoteUrl(input);
  const revisions = await v.window.withProgress(
    {
      location: v.ProgressLocation.Notification,
      title: "Checking Git releases",
    },
    () => checkRemote(url),
  );
  const key = "provision.last." + url;
  const previous = x.c.globalState.get<Revision>(key);
  const { release, newer } = latest(revisions, previous);
  const title = release
    ? (newer ? "New release available · " : "Latest stable tag · ") +
      release.name
    : revisions.length === 1
      ? "No tags · using default branch"
      : "No stable version tag · choose a revision";
  const pick = await v.window.showQuickPick(
    [...new Set([release, ...revisions])]
      .filter((r): r is Revision => !!r)
      .map((revision) => ({
        label: revision.name,
        description:
          (revision.ref === "HEAD"
            ? "Default branch"
            : revision === release
              ? "Latest stable tag"
              : "Tag") +
          " · " +
          revision.sha.slice(0, 10),
        detail: previous
          ? "Last successful install here: " +
            previous.name +
            " · " +
            previous.sha.slice(0, 10)
          : undefined,
        revision,
      })),
    { title, placeHolder: "Choose a pinned revision for the entire batch" },
  );
  if (!pick) return;
  const revision = pick.revision;
  const custom = await v.window.withProgress(
    {
      location: v.ProgressLocation.Notification,
      title: "Reading robot files from Git",
    },
    () => remoteFiles(url, revision),
  );
  await x.c.globalState.update("provision.url", url);
  return {
    label: url + " · " + revision.name + " @ " + revision.sha.slice(0, 10),
    custom,
    key,
    revision,
  };
}

function describe(t: Target) {
  return [t.label, t.board, t.serial, t.location && "USB " + t.location]
    .filter(Boolean)
    .join(" · ");
}
async function select(mode: Mode) {
  const targets = await serialTargets();
  if (mode === "erase") targets.push(...(await bootTargets()));
  if (!targets.length)
    throw Error("No eligible USB robots found. Connect an XRP and try again.");
  const choices = await v.window.showQuickPick(
    targets.map((t) => ({
      label: t.label,
      description: t.drive
        ? "BOOTSEL · " + t.board
        : "USB · " + (t.serial || "no serial"),
      detail: t.location ? "USB port " + t.location : undefined,
      t,
    })),
    {
      canPickMany: true,
      title: "Select up to 10 XRP controllers",
      placeHolder:
        "Check the physical boards. Other Pico devices share the same IDs.",
    },
  );
  if (!choices?.length) return;
  if (choices.length > 10) throw Error("Select at most ten robots");
  const selected = choices.map((c) => c.t);
  if (
    mode === "erase" &&
    process.platform === "linux" &&
    selected.some((t) => !t.location || !t.generation)
  )
    throw Error(
      "Cannot confirm the USB port on Linux. Check /sys permissions.",
    );
  if (
    mode === "erase" &&
    selected.some((t) => !t.location && !t.serial && !t.drive)
  )
    throw Error(
      "Missing USB serial number. Connect this board in BOOTSEL instead.",
    );
  return selected;
}

async function run(x: XRPContext, log: v.OutputChannel, bootOnly: boolean) {
  if (x.session?.running) throw Error("Stop the current program first");
  const modes = [
    {
      label: "Install robot files",
      description: "Keep firmware and unrelated files",
      mode: "files" as const,
    },
    {
      label: "Erase and provision",
      description: "BOOTSEL → erase all flash → MicroPython → robot files",
      mode: "erase" as const,
    },
  ];
  const mode = bootOnly
    ? "bootsel"
    : (await v.window.showQuickPick(modes, { title: "XRP · Provision Robots" }))
        ?.mode;
  if (!mode) return;
  const source = mode === "bootsel" ? undefined : await chooseSource(x);
  if (!source && mode !== "bootsel") return;
  const files: Files = source
    ? overlay(await folderFiles(x.resource("libraries").fsPath), source.custom)
    : new Map();
  const total = [...files.values()].reduce((n, b) => n + b.length, 0);
  const firmware =
    mode === "erase" ? await images(x.resource("").fsPath) : undefined;
  log.clear();
  log.appendLine(source?.label ?? "Enter BOOTSEL");
  if (source) {
    log.appendLine(
      "Bundled XRPLib with source overrides · " +
        files.size +
        " files · " +
        total +
        " bytes",
    );
    for (const name of files.keys())
      log.appendLine(
        (source.custom.has(name) ? "source   " : "bundled  ") + "/" + name,
      );
    log.show(true);
  }
  const selected = await select(mode);
  if (!selected) return;
  if (mode === "erase" && total > 1024 * 1024)
    throw Error(
      "Filesystem exceeds the 1 MiB pre-erase safety limit. Choose a smaller folder.",
    );
  const summary = selected.map(describe).join("\n");
  const action =
    mode === "erase"
      ? "Erase and provision"
      : mode === "files"
        ? "Install files"
        : "Enter BOOTSEL";
  const warning =
    mode === "erase"
      ? "ALL flash contents will be lost. Back up first. Verify each physical device is an XRP. Keep the hub and cables connected."
      : mode === "files"
        ? "Matching files including /main.py will be replaced. Back up first."
        : "Running programs will stop. Firmware and files will not be changed.";
  const detail = [
    warning,
    source?.label,
    source && files.size + " files · " + total + " bytes",
    firmware && "Universal flash erase + XRP MicroPython 1.25.0-preview.beta06",
    summary,
  ]
    .filter(Boolean)
    .join("\n\n");
  if (
    (await v.window.showWarningMessage(
      action + " on " + selected.length + " robot(s)?",
      { modal: true, detail },
      action,
    )) !== action
  )
    return;
  if (selected.some((t) => t.label === x.session?.link.label)) {
    x.session?.shutdown();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  log.appendLine(summary);
  log.show(true);
  const results = await x.progress(action, async (token) => {
    const cancelled = () => token.isCancellationRequested;
    const station = createStation(x.c, firmware, cancelled);
    const current = new Map<Target, string>();
    const ok = await batch(
      selected,
      provision(mode, station, files, cancelled),
      (t, message) => {
        current.set(t, message);
        log.appendLine("[" + t.label + "] " + message);
      },
    );
    log.appendLine("\nBatch results");
    for (const t of selected)
      log.appendLine(describe(t) + " · " + current.get(t));
    return ok;
  });
  const count = results.filter(Boolean).length;
  if (count === selected.length && source?.key)
    await x.c.globalState.update(source.key, source.revision);
  const message =
    count +
    " of " +
    selected.length +
    " robots completed. " +
    (count < selected.length
      ? "See XRP Provisioning for each error."
      : mode === "bootsel"
        ? "Ready for firmware installation."
        : "Verified files. Restart the robots when ready to run startup code.");
  if (count === selected.length) void v.window.showInformationMessage(message);
  else void v.window.showWarningMessage(message);
}
export const provisioning: XRPFeature = {
  id: "provisioning",
  activate(x) {
    const log = v.window.createOutputChannel("XRP Provisioning");
    x.add(log);
    for (const name of ["provision", "bootloader"])
      x.command(name, async () => {
        if (x.provisioning || x.connecting || x.activeCommands > 1)
          throw Error("Wait for the current XRP operation to finish.");
        x.provisioning = true;
        try {
          await run(x, log, name === "bootloader");
        } finally {
          x.provisioning = false;
          x.events.fire();
        }
      });
  },
};
