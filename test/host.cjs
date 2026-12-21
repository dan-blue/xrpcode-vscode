const { runTests } = require("@vscode/test-electron");
runTests({
  vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH,
  extensionDevelopmentPath: process.env.XRP_EXTENSION_PATH || process.cwd(),
  extensionTestsPath: require.resolve("./integration.cjs"),
  launchArgs: [
    "--disable-extensions",
    "--disable-workspace-trust",
    "--disable-gpu",
    "--skip-welcome",
    "--skip-release-notes",
  ],
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
