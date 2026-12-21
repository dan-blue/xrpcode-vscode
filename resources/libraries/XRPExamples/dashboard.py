"""Open XRP: Sensor Dashboard and run this program."""
from XRPLib.reflectance import Reflectance
from time import sleep_ms

sensor = Reflectance.get_default_reflectance()
while True:
    print("XRP:Left=" + str(sensor.get_left()))
    print("XRP:Right=" + str(sensor.get_right()))
    sleep_ms(150)
