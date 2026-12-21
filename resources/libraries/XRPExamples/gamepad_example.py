"""Print gamepad axes over BLE without moving the robot."""
import time
from XRPLib.gamepad import Gamepad

pad = Gamepad.get_default_gamepad()
try:
    while True:
        print("XRP:Left=" + str(pad.get_value(pad.Y1)))
        print("XRP:Right=" + str(pad.get_value(pad.Y2)))
        time.sleep_ms(200)
finally:
    pad.stop()
