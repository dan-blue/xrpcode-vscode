"""Line protocol for the extension. Requires bleak in the configured interpreter."""
import asyncio
import base64
import sys
from bleak import BleakClient, BleakScanner

RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
PAD = "92ae6088-f24d-4360-b1b1-a432a8ed36ff"


async def main():
    if len(sys.argv) == 1:
        for device in await BleakScanner.discover():
            if (device.name or "").startswith("XRP"):
                print(device.address, device.name)
        return
    async with BleakClient(sys.argv[1], disconnected_callback=lambda _: print("closed", flush=True)) as client:
        await client.start_notify(TX, lambda _, data: print(base64.b64encode(data).decode(), flush=True))
        print("ready", flush=True)
        while line := await asyncio.to_thread(sys.stdin.readline):
            data = base64.b64decode(line[1:])
            if line.startswith("p"):
                await client.write_gatt_char(PAD, data, response=True)
            else:
                for i in range(0, len(data), 20):
                    await client.write_gatt_char(RX, data[i:i+20], response=True)
                    await asyncio.sleep(.012)
            print("ok", flush=True)


asyncio.run(main())
