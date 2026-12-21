from machine import Pin, ADC, PWM, I2C, Timer
class Timeout:

    def __init__(self, timeout: float):
        ...

    def is_done(self):
        ...
