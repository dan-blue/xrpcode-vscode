from machine import Pin, ADC, PWM, I2C, Timer
class Rangefinder:

    @classmethod
    def get_default_rangefinder(cls) -> 'Rangefinder':
        ...

    def __init__(self, trigger_pin: int | str=..., echo_pin: int | str=..., timeout_us: int=...):
        ...

    def _send_pulse_and_wait(self):
        ...

    def distance(self) -> float:
        ...

    def _delay_us(self, delay: int):
        ...
