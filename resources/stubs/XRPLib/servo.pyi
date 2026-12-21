from machine import Pin, ADC, PWM, I2C, Timer
class Servo:
    _DEFAULT_SERVO_ONE_INSTANCE: int
    _DEFAULT_SERVO_TWO_INSTANCE: int
    _DEFAULT_SERVO_THREE_INSTANCE: int
    _DEFAULT_SERVO_FOUR_INSTANCE: int

    @classmethod
    def get_default_servo(cls, index: int):
        ...

    def __init__(self, signal_pin: int | str):
        ...

    def set_angle(self, degrees: float):
        ...

    def free(self):
        ...
