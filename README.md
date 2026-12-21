# XRPCode for desktop VS Code

Develop Python programs for an XRP controller over USB or Bluetooth LE. The extension runs locally in trusted VS Code workspaces. Python is the supported programming language. No Blockly runtime is included.

## Build the extension from source

The repository includes the robot libraries and offline firmware images. Build the VSIX locally with Node.js 24 and npm. Run these commands in the repository root.

```sh
npm ci
npm run package
```

The package command type-checks and bundles the extension, then writes `xrpcode-0.1.3.vsix` in the project directory. Generated packages stay out of Git.

## Install and run

1. In VS Code 1.96 or later, open **Extensions → … → Install from VSIX** and choose `xrpcode-0.1.3.vsix`. Open a trusted project folder.
2. Install Microsoft Python and Pylance for editing. Run **XRP: Configure Python Completion** to add the bundled XRPLib signatures and common MicroPython definitions to your user Python analysis paths. Run it again after installing a new version. No desktop XRPLib install is required.
3. Open the XRP activity bar and choose **Connect**. Connecting interrupts the current program. The list refreshes while open. Select by port, USB ID or serial number. Built-in UARTs are hidden, but you can still enter a path manually. The RP2040 XRP Beta shares USB ID 2e8a:0005 with other Pico boards. Unplug and reconnect the robot to see which entry changes. The Robot view shows the device, voltage and versions. Refresh to read them again. By default the extension scans every three seconds, offers new matches, and reconnects one remembered USB robot automatically when its serial number matches. Multiple matches require selection. Disable `xrp.autoReconnect` to turn off background discovery. Disconnect pauses discovery until you connect manually or reload.
4. On a freshly flashed board, choose **Install XRPLib** in the Robot view and restart the board. Run **XRP: Open Example**, choose `dashboard.py`, and save the file locally. Open **XRP: Sensor Dashboard**, then use **XRP: Run Once** in the Python editor. Use **XRP: Stop** to interrupt it. Keep wheels clear of the bench when testing motor programs.

**Run Once** sends the saved source without replacing startup files. **Run** uploads the program and replaces `/main.py` with a launcher that starts it at power-up. A local `main.py` is uploaded as `/xrp_app.py`. **Set Startup Program** changes startup without running immediately. Back up custom startup files before replacing them.

Use **Deploy Project** to copy saved Python, MPY, JSON, text and CSV dependencies with their relative paths. It skips hidden folders, virtual environments, symlinks and node_modules. Review the displayed list. This command also copies a project's main.py if present. Use **Upload** for additional assets.

## Device tools

- Open files in **Robot Files** and save directly to the device. Right-click folders for file actions or add the root to Explorer. Use **Download** for local copies. Stop a running program before file operations.
- **Open REPL** uses the integrated terminal. Ctrl+C interrupts a program. **Soft Reset** can restart startup code. Microsoft Serial Monitor is optional. **Open Serial Monitor** releases the XRP connection first. Only one application can own a port at a time.
- **Compile** writes a sibling .mpy for a local .py file. Install a matching mpy-cross executable and set `xrp.compiler` to its path. Upload compiled modules and import them from a Python entry point.
- For Bluetooth, install Bleak with `python3 -m pip install bleak` in a dedicated environment. Set `xrp.python` to its interpreter path. On Windows use the environment's python.exe. Enable Bluetooth, grant OS permission and choose **Connect → Bluetooth LE**. The robot must be advertising through ble.blerepl. Stop over BLE uses the XRP reboot signal. Reconnect after the board resets.
- **Gamepad** requires BLE. Run gamepad_example.py, focus the panel and use a standard gamepad or WASD, IJKL and 1–0. The example prints values without driving motors. The panel sends neutral inputs on focus loss. A disconnected link cannot deliver them. Implement a command timeout in any robot driving program.
- **Sensor Dashboard** polls idle reflectance and range sensors on request. During execution print one sample per line, for example `print("XRP:Speed=12")`. It charts the latest 100 samples.
- **Install Driver** installs an offline peripheral package and its dependencies under /lib. **Update XRPLib** installs bundled XRPLib 2.1.3, BLE support, phew and examples. Restart afterward.

## Google Drive

Local and robot storage work offline. For Drive, enable the Google Drive API in a Google Cloud project and configure a desktop OAuth client and consent screen. Allow your test users or organization. Set `xrp.googleClientId` or enter it at sign-in. The command asks for the desktop client secret, opens the system browser and receives the callback on loopback. Client credentials and the refresh token are kept in VS Code SecretStorage. **Disconnect Google Drive** clears them locally. Revoke access separately in Google account settings.

Use **Connect Google Drive** to open the app's XRPCode folder or resume an existing sign-in. Access is limited to drive.file. If earlier XRPWeb files are invisible, download them through Drive and use **Import into Google Drive** to select local copies. Use **Download** to export. Drive supports direct editing, Run and backup folders. It does not continuously synchronize the local workspace. Avoid editing one file concurrently from multiple clients.

## Backup and recovery

**Backup Robot** copies files to a timestamped directory locally or under Drive/Backups. **Restore Robot** merges a selected directory into the robot, replacing matching files. Empty directories are omitted. Check for a successful completion message before relying on a backup. Interrupted transfers may leave partial copies or .tmp files.

When an XRP is already in BOOTSEL mode, look for **Bootloader Mode** in the Robot view and select **Install Firmware**. Linux can mount an unmounted RPI-RP2 or RP2350 USB drive with udisksctl when you choose Install. On macOS and Windows the drive must be mounted. If multiple drives are detected, choose the intended drive. Other Raspberry Pi boards share these IDs. Verify the physical board and drive before confirming. Discovery never flashes the board. Use Refresh if automatic discovery is disabled.

**Update Firmware** uses the offline XRP MicroPython 1.25.0-preview.beta06 images from the original checkout. Check the installed version before choosing an update. Back up first, then hold BOOTSEL while connecting USB and select the mounted drive containing INFO_UF2.TXT. The extension checks the board model and image SHA-256. Leave USB connected during flashing. If automatic verification is unavailable, reconnect and inspect the reported model and version. For recovery start the command disconnected, choose RP2040 or RP2350, and follow the same procedure. Reinstall XRPLib if required and restore your backup.

## Development

Use Node 24, npm and Python 3.10+. Run `npm ci`, `npm run build`, then F5 in VS Code. Run `npm test` and `npm run test:host`. Set VSCODE_EXECUTABLE_PATH to an existing desktop Code executable to avoid downloading a test build. The Linux test uses a virtual serial port. Run `npm run package` for a universal VSIX.

See `docs/development.md` for module registration, validation and remaining hardware checks. See `NOTICE.md` and `LICENSE` (GPLv3).
