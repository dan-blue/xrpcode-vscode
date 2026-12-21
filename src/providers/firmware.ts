import { createHash } from "node:crypto";
export const hashes = {
  RP2040: "78069020bd26082fe0ea7ad67b2e039df9cfecb49e6b99c659581e0df4ba92d3",
  RP2350: "e863b1e5510a4018d75f6ce4fa0daeed4e79d2ec0f2741d10ebee94d19849b7d",
};
export type Board = keyof typeof hashes;
export interface FirmwareRelease {
  board: Board;
  version: string;
  sha256: string;
  path: string;
}
export interface FirmwareProvider {
  listReleases(board: Board): Promise<FirmwareRelease[]>;
  download(release: FirmwareRelease): Promise<Uint8Array>;
}
export class Bundled implements FirmwareProvider {
  constructor(private load: (path: string) => Promise<Uint8Array>) {}
  async listReleases(board: Board) {
    return [
      {
        board,
        version: "1.25.0-preview.beta06",
        sha256: hashes[board],
        path: "firmware/firmware" + board.slice(2) + ".uf2",
      },
    ];
  }
  download(release: FirmwareRelease) {
    return this.load(release.path);
  }
}
export function bootBoard(info: string): Board | undefined {
  const id = info
    .match(/^Board-ID:[ \t]*([^\r\n]+)/im)?.[1]
    .trim()
    .toUpperCase();
  if (id === "RPI-RP2") return "RP2040";
  if (id === "RP2350" || id === "RP2040") return id;
  return undefined;
}
export function verifyFirmware(
  release: FirmwareRelease,
  info: string,
  bytes: Uint8Array,
) {
  const board = bootBoard(info);
  if (board !== release.board)
    throw Error("Wrong or unidentified BOOTSEL drive");
  if (createHash("sha256").update(bytes).digest("hex") !== release.sha256)
    throw Error("Firmware checksum mismatch");
}
