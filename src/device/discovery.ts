export interface Port {
  path: string;
  vendorId?: string;
  productId?: string;
  serialNumber?: string;
  manufacturer?: string;
  friendlyName?: string;
  pnpId?: string;
}
function hex(value?: string) {
  return value?.trim().toLowerCase().replace(/^0x/, "").padStart(4, "0");
}
export function identify(p: Port) {
  const vid = hex(p.vendorId),
    pid = hex(p.productId);
  const id = vid && pid ? vid + ":" + pid : "";
  // Device descriptors from our two UF2 images. Pico MicroPython shares
  // the RP2040 ID, so discovery must never probe it without selection.
  const name = [p.friendlyName, p.manufacturer, p.pnpId]
    .filter(Boolean)
    .join(" ");
  const xrp = id === "1b4f:0046" || /\bXRP\b/i.test(name.replaceAll("_", " "));
  const pico = id === "2e8a:0005";
  const usb = !!(
    vid ||
    pico ||
    xrp ||
    /tty(ACM|USB)|usb(modem|serial)/i.test(p.path)
  );
  return { id, xrp, pico, usb };
}
export function candidates(ports: Port[], serial?: string) {
  return ports.filter((p) => {
    const d = identify(p);
    return d.xrp || d.pico || (!!serial && p.serialNumber === serial);
  });
}
export function choices(ports: Port[], serial?: string) {
  return ports
    .flatMap((p) => {
      const d = identify(p),
        saved = !!serial && p.serialNumber === serial;
      if (!d.usb && !saved) return [];
      const type = saved
        ? "Previously connected XRP"
        : d.xrp
          ? "XRP controller"
          : d.pico
            ? "Possible XRP Beta / Pico"
            : "USB serial";
      return [
        {
          label: p.path,
          description: type,
          detail: [
            p.friendlyName || p.manufacturer,
            d.id,
            p.serialNumber && "S/N " + p.serialNumber,
          ]
            .filter(Boolean)
            .join(" · "),
          serial: p.serialNumber,
          rank: saved ? 0 : d.xrp ? 1 : d.pico ? 2 : 3,
        },
      ];
    })
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
}
