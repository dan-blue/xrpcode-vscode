from machine import Pin, ADC, PWM, I2C, Timer
class Gamepad:
    _DEFAULT_GAMEPAD_INSTANCE: int
    X1: int
    Y1: int
    X2: int
    Y2: int
    BUTTON_A: int
    BUTTON_B: int
    BUTTON_X: int
    BUTTON_Y: int
    BUMPER_L: int
    BUMPER_R: int
    TRIGGER_L: int
    TRIGGER_R: int
    BACK: int
    START: int
    DPAD_UP: int
    DPAD_DN: int
    DPAD_L: int
    DPAD_R: int

    @classmethod
    def get_default_gamepad(cls):
        ...

    def __init__(self):
        ...

    def start(self):
        ...

    def stop(self):
        ...

    def get_value(self, index: int) -> float:
        ...

    def is_button_pressed(self, index: int) -> bool:
        ...

    def _data_callback(self, data):
        ...
