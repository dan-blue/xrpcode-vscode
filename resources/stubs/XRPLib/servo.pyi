from machine import Pin, ADC, PWM, I2C, Timer
class Servo:

    @classmethod
    def get_default_servo(cls, index: int) -> 'Servo':
        ...

    def __init__(self, signal_pin: int | str):
        ...

    def set_angle(self, degrees: float):
        ...

    def free(self):
        ...
