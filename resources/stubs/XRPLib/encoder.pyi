from machine import Pin, ADC, PWM, I2C, Timer
class Encoder:

    def __init__(self, index, encAPin: int | str, encBPin: int | str):
        ...

    def reset_encoder_position(self):
        ...

    def get_position_counts(self):
        ...

    def get_position(self):
        ...

    @rp2.asm_pio(in_shiftdir=rp2.PIO.SHIFT_LEFT, out_shiftdir=rp2.PIO.SHIFT_RIGHT)
    def _encoder():
        ...
