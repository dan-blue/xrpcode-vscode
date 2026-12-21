from machine import Pin, ADC, PWM, I2C, Timer
class Board:
    _DEFAULT_BOARD_INSTANCE: int

    @classmethod
    def get_default_board(cls):
        ...

    def __init__(self, vin_pin='BOARD_VIN_MEASURE', button_pin='BOARD_USER_BUTTON', rgb_led_pin='BOARD_NEOPIXEL', led_pin='LED'):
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

    def led_blink(self, frequency: int=0):
        ...

    def set_rgb_led(self, r: int, g: int, b: int):
        ...
