from machine import Pin, ADC, PWM, I2C, Timer
class Webserver:

    @classmethod
    def get_default_webserver(cls):
        ...

    def __init__(self):
        ...

    def start_network(self, ssid: str=None, robot_id: int=None, password: str=None):
        ...

    def connect_to_network(self, ssid: str=None, password: str=None, timeout=10):
        ...

    def start_server(self):
        ...

    def stop_server(self):
        ...

    def _index_page(self, request):
        ...

    def _hotspot(self, request):
        ...

    def _catch_all(self, request):
        ...

    def log_data(self, label: str, data):
        ...

    def add_button(self, button_name: str, function):
        ...

    def registerForwardButton(self, function):
        ...

    def registerBackwardButton(self, function):
        ...

    def registerLeftButton(self, function):
        ...

    def registerRightButton(self, function):
        ...

    def registerStopButton(self, function):
        ...

    def _handleUserFunctionRequest(self, text) -> bool:
        ...

    def _generateHTML(self):
        ...

@server.route('/', methods=['GET', 'POST'])
def index(request):
    ...

@server.route('/hotspot-detect.html', methods=['GET'])
def hotspot(request):
    ...

@server.catchall()
def catch_all(request):
    ...
_HTML1: int
_HTML_ARROWS: int
_HTML2: int
