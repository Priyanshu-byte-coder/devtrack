import base64
import json
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def read(stream):
    line = stream.readline()
    kind, value = line[:1], line[1:-2]
    if kind == b'-': raise ValueError(value.decode())
    if kind == b':': return int(value)
    if kind in (b'$', b'*') and value == b'-1': return None
    if kind == b'*': return [read(stream) for _ in range(int(value))]
    if kind == b'$':
        data = stream.read(int(value))
        stream.read(2)
        return data
    if kind == b'+': return value
    raise ValueError('Invalid RESP reply')

def encode(value, binary):
    if isinstance(value,list): return [encode(item,binary) for item in value]
    if isinstance(value,bytes): return base64.b64encode(value).decode() if binary else value.decode()
    return value

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.headers.get('Authorization') != 'Bearer fixture-token':
            self.send_error(403)
            return
        def execute(command):
            try:
                args = [str(x).encode() for x in command]
                with socket.create_connection(('127.0.0.1', int(sys.argv[1])),timeout=3) as sock:
                    sock.sendall(f'*{len(args)}\r\n'.encode()+b''.join(f'${len(a)}\r\n'.encode()+a+b'\r\n' for a in args))
                    result = read(sock.makefile('rb'))
                return {'result': encode(result,self.headers.get('Upstash-Encoding') == 'base64')}
            except ValueError as err:
                return {'error': str(err)}
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        body = [execute(cmd) for cmd in request] if self.path == '/pipeline' else execute(request)
        data = json.dumps(body).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(data)

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    print(server.server_port,flush=True)
    server.serve_forever()
