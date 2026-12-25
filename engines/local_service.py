"""Personal account service. Bind only on the loopback interface."""
import socket
import sys

from werkzeug.serving import make_server


def serve(app):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if sys.platform == 'darwin':
            # macOS reserves explicit addresses on ports below 1024.
            # IP_BOUND_IF (Darwin netinet/in.h) limits the wildcard to lo0.
            bound_if = getattr(socket, 'IP_BOUND_IF', 25)
            loopback = socket.if_nametoindex('lo0')
            listener.setsockopt(socket.IPPROTO_IP, bound_if, loopback)
            if listener.getsockopt(socket.IPPROTO_IP, bound_if) != loopback:
                raise RuntimeError('lo0 binding unavailable')
            listener.bind(('0.0.0.0', 1001))
        else:
            listener.bind(('127.0.0.1', 1001))
        listener.listen(128)
        with make_server('127.0.0.1', 1001, app, threaded=True, fd=listener.fileno()) as http:
            print('http://127.0.0.1:1001', flush=True)
            http.serve_forever()
