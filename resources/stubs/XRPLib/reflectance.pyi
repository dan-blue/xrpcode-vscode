from machine import Pin, ADC, PWM, I2C, Timer
class Reflectance:

    @classmethod
    def get_default_reflectance(cls) -> 'Reflectance':
        ...

    def __init__(self, leftPin: int | str=..., rightPin: int | str=...):
        ...

    def _get_value(self, sensor: ADC) -> float:
        ...

    def get_left(self) -> float:
        ...

    def get_right(self) -> float:
        ...
