from machine import Pin, ADC, PWM, I2C, Timer
class Rangefinder:
    _DEFAULT_RANGEFINDER_INSTANCE: int

    @classmethod
    def get_default_rangefinder(cls):
        ...

    def __init__(self, trigger_pin: int | str='RANGE_TRIGGER', echo_pin: int | str='RANGE_ECHO', timeout_us: int=500 * 2 * 30):
        ...

    def _send_pulse_and_wait(self):
        ...

    def distance(self) -> float:
        ...

    def _delay_us(self, delay: int):
        ...
