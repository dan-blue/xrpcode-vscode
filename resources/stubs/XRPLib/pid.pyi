from machine import Pin, ADC, PWM, I2C, Timer
from .controller import Controller

class PID(Controller):

    def __init__(self, kp=..., ki=..., kd=..., min_output=..., max_output=..., max_derivative=..., max_integral=..., tolerance=..., tolerance_count=...):
        ...

    def _handle_exit_condition(self, error: float):
        ...

    def update(self, error: float, debug: bool=...) -> float:
        ...

    def is_done(self) -> bool:
        ...

    def clear_history(self):
        ...
