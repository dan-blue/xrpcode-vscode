from machine import Pin, ADC, PWM, I2C, Timer
class SinglePWMMotor:

    def __init__(self, in1_direction_pin: int | str, in2_speed_pin: int | str, flip_dir: bool=False):
        ...

    def set_effort(self, effort: float):
        ...

    def _set_direction(self, direction: int):
        ...

    def brake(self):
        ...

    def coast(self):
        ...

class DualPWMMotor:

    def __init__(self, in1_pwm_forward: int | str, in2_pwm_backward: int | str, flip_dir: bool=False):
        ...

    def set_effort(self, effort: float):
        ...

    def brake(self):
        ...

    def coast(self):
        ...
