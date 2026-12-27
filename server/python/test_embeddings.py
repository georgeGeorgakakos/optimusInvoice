"""
Vectors for the search by meaning. The real llama.cpp reads a very small random model with the
same architecture as bge-m3: this tests the way, not the quality of the answers.

    pytest server/python/test_embeddings.py
"""
import base64
import os
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import embeddings as em


def tiny(path, d=32):
    """A BERT with one layer, random weights and one token for each letter, like XLM-RoBERTa: CLS pooling."""
    gguf = pytest.importorskip("gguf")
    letters = "abcdefghijklmnopqrstuvwxyzαβγδεζηθικλμνξοπρστυφχψωάέήίόύώςΑ0123456789"
    tokens = ["<s>", "<pad>", "</s>", "<unk>", "▁"] + list(letters)
    g = np.random.default_rng(1)
    m = lambda *s: (g.standard_normal(s) * 0.5).astype(np.float32)      # noqa: E731
    w = gguf.GGUFWriter(str(path), "bert")
    w.add_block_count(1), w.add_context_length(512), w.add_embedding_length(d), w.add_feed_forward_length(64), w.add_head_count(4)
    w.add_layer_norm_eps(1e-5), w.add_causal_attention(False), w.add_pooling_type(gguf.PoolingType.CLS)
    w.add_tokenizer_model("t5"), w.add_tokenizer_pre("default"), w.add_token_list(tokens)
    w.add_token_scores([0.0] * 4 + [-1.0] * (len(tokens) - 4))
    w.add_token_types([3, 3, 3, 2] + [1] * (len(tokens) - 4))
    w.add_bos_token_id(0), w.add_eos_token_id(2), w.add_unk_token_id(3), w.add_pad_token_id(1), w.add_sep_token_id(2)
    w.add_add_bos_token(True), w.add_add_eos_token(True), w.add_token_type_count(1)
    w.add_tensor("token_embd.weight", m(len(tokens), d)), w.add_tensor("position_embd.weight", m(512, d)), w.add_tensor("token_types.weight", m(1, d))
    for n in ("token_embd_norm", "blk.0.attn_output_norm", "blk.0.layer_output_norm"):
        w.add_tensor(n + ".weight", np.ones(d, np.float32)), w.add_tensor(n + ".bias", np.zeros(d, np.float32))
    for n, a, b in (("attn_q", d, d), ("attn_k", d, d), ("attn_v", d, d), ("attn_output", d, d), ("ffn_up", 64, d), ("ffn_down", d, 64)):
        w.add_tensor(f"blk.0.{n}.weight", m(a, b)), w.add_tensor(f"blk.0.{n}.bias", np.zeros(a, np.float32))
    w.write_header_to_file(), w.write_kv_data_to_file(), w.write_tensors_to_file(), w.close()


def vec(s):
    return np.frombuffer(base64.b64decode(s), np.int8).astype(float)


def wait(e):
    for _ in range(200):
        if e.ready() or e._error:
            return
        time.sleep(0.05)


def test_the_way_from_a_text_to_a_vector(tmp_path, monkeypatch):
    pytest.importorskip("llama_cpp")
    tiny(tmp_path / em.FILE)
    monkeypatch.setattr(em, "FOLDER", tmp_path)
    e = em.Embedder()
    with pytest.raises(em.NotReady) as first:       # never waits for the model
        e.embed(["χαρτί"])
    assert first.value.state == "loading"
    wait(e)
    assert e.ready(), e._error
    a, b, again = (vec(v) for v in e.embed(["χαρτί α4", "μελάνι 12", "χαρτί α4"]))
    assert len(a) == 32 and (a == again).all() and not (a == b).all() and np.abs(a).max() == 127
    long = vec(e.embed(["χαρτί " * 900])[0])        # longer than the model can read: it is cut
    assert len(long) == 32


def test_no_model(monkeypatch, tmp_path):
    monkeypatch.setattr(em, "FOLDER", tmp_path)
    monkeypatch.setattr(em.Embedder, "_file", lambda self: (_ for _ in ()).throw(OSError("no internet")))
    monkeypatch.setitem(__import__("sys").modules, "llama_cpp", type("x", (), {}))
    e = em.Embedder()
    e.prepare()
    wait(e)
    with pytest.raises(em.NotReady) as again:
        e.embed(["x"])
    assert again.value.state == "failed" and "no internet" in str(again.value)
    monkeypatch.setattr(em, "ENABLED", False)
    with pytest.raises(em.NotReady) as off:
        e.embed(["x"])
    assert off.value.state == "off"


def test_a_wrong_file_is_never_used(monkeypatch, tmp_path):
    def download(repo_id, filename, revision, local_dir):
        p = tmp_path / "download" / filename
        p.parent.mkdir(exist_ok=True)
        p.write_bytes(b"something else")
        return str(p)
    monkeypatch.setattr(em, "FOLDER", tmp_path)
    monkeypatch.setitem(__import__("sys").modules, "huggingface_hub", type("x", (), {"hf_hub_download": staticmethod(download)}))
    with pytest.raises(RuntimeError, match="not the expected file"):
        em.Embedder()._file()
    assert not (tmp_path / em.FILE).exists() and not (tmp_path / "download" / em.FILE).exists()


def test_the_service_says_what_it_is_doing(monkeypatch):
    import layout_routes
    app = FastAPI()
    app.include_router(layout_routes.router)
    c = TestClient(app)
    monkeypatch.setattr(em, "ENABLED", False)
    assert c.post("/layout/embed", json={"texts": []}).json()["state"] == "off"
    assert c.post("/layout/embed", json={"texts": ["x"] * 33}).status_code == 422


# ── The desktop app: llama-server behind its model gateway ────────────────────

def test_the_desktop_way(tmp_path, monkeypatch):
    """With the llama-server of the package: LLAMA_SERVER=dist/desktop/linux/llama/llama-server"""
    exe = os.getenv("LLAMA_SERVER")
    if not exe:
        pytest.skip("LLAMA_SERVER is not set")
    tiny(tmp_path / "m.gguf")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    run = subprocess.Popen([exe, "-m", str(tmp_path / "m.gguf"), "--host", "127.0.0.1", "--port", str(port), "--parallel", "1", "--no-ui", "--offline", "--embedding", "--pooling", "cls",
                            "--ctx-size", "512", "--batch-size", "512", "--ubatch-size", "512"], cwd=os.path.dirname(exe), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        monkeypatch.setattr(em, "SERVICE", f"http://127.0.0.1:{port}")
        e = em.Embedder()
        for _ in range(100):
            try:
                assert e.embed([]) == []
                break
            except em.NotReady:
                time.sleep(0.1)
        a, b, c = (vec(v) for v in e.embed(["χαρτί α4", "χαρτί α4", "toner"]))
        assert (a == b).all() and not (a == c).all() and abs(a).max() == 127 and len(a) == 32
        assert len(vec(e.embed(["χαρτί " * 300])[0])) == 32       # longer than the model reads at once
        if pytest.importorskip("llama_cpp"):                       # the same numbers as in Docker
            llm = __import__("llama_cpp").Llama(model_path=str(tmp_path / "m.gguf"), embedding=True, n_ctx=512, n_batch=512, n_ubatch=512, verbose=False)
            d = np.asarray(llm.embed("χαρτί α4", normalize=True))
            assert float(d @ a) / (np.linalg.norm(d) * np.linalg.norm(a)) > 0.999
    finally:
        run.kill()


def test_the_model_is_not_installed(monkeypatch):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(503), self.end_headers()

        def log_message(self, *_):
            pass
    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(em, "SERVICE", f"http://127.0.0.1:{server.server_port}")
    with pytest.raises(em.NotReady) as why:
        em.Embedder().embed([])
    assert why.value.state == "failed" and "Add-ons" in str(why.value)
    server.shutdown()
