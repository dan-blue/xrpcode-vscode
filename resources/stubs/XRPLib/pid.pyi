from machine import Pin, ADC, PWM, I2C, Timer
from .controller import Controller

class PID(Controller):

    def __init__(self, kp=1.0, ki=0.0, kd=0.0, min_output=0.0, max_output=1.0, max_derivative=None, max_integral=None, tolerance=0.1, tolerance_count=1):
        ...

    def _handle_exit_condition(self, error: float):
        ...

    def update(self, error: float, debug: bool=False) -> float:
        ...

    def is_done(self) -> bool:
        ...

    def clear_history(self):
        ...
