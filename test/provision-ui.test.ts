import { expect, it, vi } from "vitest";
import { provisioning } from "../src/features/provision";
import type { XRPContext } from "../src/core";

const ui = vi.hoisted(() => ({
  confirm: vi.fn(),
  start: vi.fn(),
  append: vi.fn(),
  pick: vi.fn(),
}));
vi.mock("vscode", () => ({
  window: {
    createOutputChannel: () => ({
      clear: vi.fn(),
      appendLine: ui.append,
      show: vi.fn(),
    }),
    showQuickPick: ui.pick,
    showOpenDialog: async () => [{ fsPath: "resources/libraries/XRPExamples" }],
    showWarningMessage: ui.confirm,
  },
}));
vi.mock("../src/provision/station", () => ({
  serialTargets: async () => [
    { label: "Test port", serial: "ABC", location: "3-2", generation: "10" },
  ],
  bootTargets: async () => [],
  createStation: ui.start,
}));
it("previews the files and target, then cancels without opening any port", async () => {
  const commands = new Map<string, () => Promise<void>>();
  const ctx = {
    add: vi.fn(),
    resource: (p: string) => ({ fsPath: "resources/" + p }),
    command: (name: string, callback: () => Promise<void>) =>
      commands.set(name, callback),
    events: { fire: vi.fn() },
    provisioning: false,
  };
  provisioning.activate(ctx as unknown as XRPContext);
  ui.pick
    .mockResolvedValueOnce({ mode: "erase" })
    .mockResolvedValueOnce("Local folder")
    .mockImplementationOnce(async (targets: unknown[]) => targets);
  ui.confirm.mockResolvedValueOnce(undefined);
  await commands.get("provision")!();
  expect(ui.append).toHaveBeenCalledWith("source   /dashboard.py");
  expect(ui.confirm).toHaveBeenCalledWith(
    "Erase and provision on 1 robot(s)?",
    expect.objectContaining({
      modal: true,
      detail: expect.stringContaining("Test port · ABC"),
    }),
    "Erase and provision",
  );
  expect(ui.start).not.toHaveBeenCalled();
  expect(ctx.provisioning).toBe(false);
});
