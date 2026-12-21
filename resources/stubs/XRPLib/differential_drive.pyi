from machine import Pin, ADC, PWM, I2C, Timer
from .encoded_motor import EncodedMotor
from .imu import IMU
from .controller import Controller
from .pid import PID
from .timeout import Timeout

class DifferentialDrive:
    _DEFAULT_DIFFERENTIAL_DRIVE_INSTANCE: int

    @classmethod
    def get_default_differential_drive(cls):
        ...

    def __init__(self, left_motor: EncodedMotor, right_motor: EncodedMotor, imu: IMU=None, wheel_diam: float=6.0, wheel_track: float=15.5):
        ...

    def set_effort(self, left_effort: float, right_effort: float) -> None:
        ...

    def set_speed(self, left_speed: float, right_speed: float) -> None:
        ...

    def set_zero_effort_behavior(self, brake_at_zero_effort):
        ...

    def stop(self) -> None:
        ...

    def arcade(self, straight: float, turn: float):
        ...

    def reset_encoder_position(self) -> None:
        ...

    def get_left_encoder_position(self) -> float:
        ...

    def get_right_encoder_position(self) -> float:
        ...

    def straight(self, distance: float, max_effort: float=0.5, timeout: float=None, main_controller: Controller=None, secondary_controller: Controller=None) -> bool:
        ...

    def turn(self, turn_degrees: float, max_effort: float=0.5, timeout: float=None, main_controller: Controller=None, secondary_controller: Controller=None, use_imu: bool=True) -> bool:
        ...
