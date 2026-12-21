from machine import Pin, ADC, PWM, I2C, Timer
from .motor import SinglePWMMotor, DualPWMMotor
from .encoder import Encoder
from .controller import Controller
from .pid import PID

class EncodedMotor:
    ZERO_EFFORT_BREAK: int
    ZERO_EFFORT_COAST: int
    _DEFAULT_LEFT_MOTOR_INSTANCE: int
    _DEFAULT_RIGHT_MOTOR_INSTANCE: int
    _DEFAULT_MOTOR_THREE_INSTANCE: int
    _DEFAULT_MOTOR_FOUR_INSTANCE: int

    @classmethod
    def get_default_encoded_motor(cls, index: int=1):
        ...

    def __init__(self, motor, encoder: Encoder):
        ...

    def set_effort(self, effort: float):
        ...

    def set_zero_effort_behavior(self, brake_at_zero_effort):
        ...

    def brake(self):
        ...

    def coast(self):
        ...

    def get_position(self) -> float:
        ...

    def get_position_counts(self) -> int:
        ...

    def reset_encoder_position(self):
        ...

    def get_speed(self) -> float:
        ...

    def set_speed(self, speed_rpm: float=None):
        ...

    def set_speed_controller(self, new_controller: Controller):
        ...

    def _update(self):
        ...
