from machine import Pin, ADC, PWM, I2C, Timer
class Board:

    @classmethod
    def get_default_board(cls) -> 'Board':
        ...

    def __init__(self, vin_pin=..., button_pin=..., rgb_led_pin=..., led_pin=...):
        ...

    def are_motors_powered(self) -> bool:
        ...

    def is_button_pressed(self) -> bool:
        ...

    def wait_for_button(self):
        ...

    def led_on(self):
        ...

    def led_off(self):
        ...

    def led_blink(self, frequency: int=...):
        ...

    def set_rgb_led(self, r: int, g: int, b: int):
        ...
