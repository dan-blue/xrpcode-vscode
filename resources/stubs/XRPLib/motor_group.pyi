from machine import Pin, ADC, PWM, I2C, Timer
from .encoded_motor import EncodedMotor

class MotorGroup(EncodedMotor):

    def __init__(self, *motors: EncodedMotor):
        ...

    def add_motor(self, motor: EncodedMotor):
        ...

    def remove_motor(self, motor: EncodedMotor):
        ...

    def set_effort(self, effort: float):
        ...

    def get_position(self) -> float:
        ...

    def get_position_counts(self) -> int:
        ...

    def reset_encoder_position(self):
        ...

    def get_speed(self) -> float:
        ...

    def set_speed(self, target_speed_rpm: float=None):
        ...

    def set_speed_controller(self, new_controller):
        ...
