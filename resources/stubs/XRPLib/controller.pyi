from machine import Pin, ADC, PWM, I2C, Timer
class Controller:

    def update(self, input) -> float:
        ...

    def is_done(self) -> bool:
        ...

    def clear_history(self):
        ...
