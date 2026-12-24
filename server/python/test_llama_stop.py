"""The desktop app's model server: answers are read, and a wait can be ended. pytest -q test_llama_stop.py"""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from llama_http import LlamaServer


class Model(BaseHTTPRequestHandler):
    gone = None

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "slow" in body["messages"][0]["content"]:        # reads the prompt, sends nothing
            self.connection.settimeout(10)
            Model.gone = self.connection.recv(1) == b""
            return
        self.send_response(200)
        self.end_headers()
        for word in ("a", "b"):
            self.wfile.write(f"data: {json.dumps({'choices': [{'delta': {'content': word}}]})}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")

    def log_message(self, *_):
        pass


@pytest.fixture
def llm():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield LlamaServer(f"http://127.0.0.1:{server.server_port}")
    server.shutdown()


def test_answer(llm):
    chunks = llm.create_chat_completion([{"role": "user", "content": "x"}], stream=True)
    assert "".join(c["choices"][0]["delta"]["content"] for c in chunks) == "ab"


def test_a_wait_without_any_answer_can_be_ended(llm):
    t0 = time.perf_counter()

    def check():
        if time.perf_counter() - t0 > 1:
            raise RuntimeError("stopped")
    llm.check = check
    with pytest.raises(RuntimeError, match="stopped"):
        list(llm.create_chat_completion([{"role": "user", "content": "slow"}], stream=True))
    assert time.perf_counter() - t0 < 2.5
    time.sleep(0.3)
    assert Model.gone            # the server saw the connection close
