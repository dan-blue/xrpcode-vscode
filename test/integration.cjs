const v = require("vscode"),
  assert = require("node:assert/strict");
exports.run = async () => {
  const ext = v.extensions.getExtension("xrpcode-local.xrpcode");
  assert(ext);
  await ext.activate();
  const commands = await v.commands.getCommands();
  for (const entry of ext.packageJSON.contributes.commands)
    assert(commands.includes(entry.command), entry.command);
  assert.equal(v.workspace.fs.isWritableFileSystem("xrp"), true);
  assert.equal(v.workspace.fs.isWritableFileSystem("xrpdrive"), true);
  await v.commands.executeCommand("xrp.refresh");
  await v.commands.executeCommand("xrp.disconnect");
  console.log("XRP host activation and command checks passed");
};
