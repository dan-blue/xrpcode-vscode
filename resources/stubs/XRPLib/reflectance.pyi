from machine import Pin, ADC, PWM, I2C, Timer
class Reflectance:
    _DEFAULT_REFLECTANCE_INSTANCE: int

    @classmethod
    def get_default_reflectance(cls):
        ...

    def __init__(self, leftPin: int | str='LINE_L', rightPin: int | str='LINE_R'):
        ...

    def _get_value(self, sensor: ADC) -> float:
        ...

    def get_left(self) -> float:
        ...

    def get_right(self) -> float:
        ...
