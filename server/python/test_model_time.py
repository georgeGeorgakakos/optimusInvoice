"""The model never holds an invoice for longer than allowed. pytest -q test_model_time.py"""
import threading
import time

import numpy as np
import pytest

import semantic_extractor as se


class SlowModel:
    """Like llama_cpp.Llama: 64 tokens take 0.1 s, one written token takes 0.1 s."""
    def __init__(self):
        self._input_ids, self.n_tokens, self.read = np.zeros(8192, dtype=np.intc), 0, 0

    def tokenize(self, text, add_bos=True, special=False):
        return list(text)[:8000]

    def eval(self, tokens):
        time.sleep(0.1)
        self._input_ids[self.n_tokens:self.n_tokens + len(tokens)] = tokens
        self.n_tokens += len(tokens)
        self.read += len(tokens)

    def create_chat_completion(self, **_):
        for _ in range(100):
            time.sleep(0.1)
            yield {"choices": [{"delta": {"content": "x"}}]}


@pytest.fixture
def ext(monkeypatch):
    e = se.SemanticExtractor.__new__(se.SemanticExtractor)
    e.__dict__.update(model_key="qwen2.5:3b", _last_stats={}, _llm=SlowModel(), _lock=threading.Lock(), _waiting=0,
                      _reading=False, _stop=threading.Event(), _server=None, _available=True, _load_attempts=0)
    monkeypatch.setattr(e, "warm_up_soon", lambda: None)
    return e


@pytest.mark.parametrize("prompt", ["short", "long " * 1500], ids=["while writing", "while reading"])
def test_a_question_ends_in_time(ext, prompt):
    t0 = time.perf_counter()
    with pytest.raises(se.Stopped):
        ext.ask("s", prompt, {}, seconds=1)
    assert time.perf_counter() - t0 < 1.6 and not ext._lock.locked()


def test_a_busy_model_does_not_hold_the_question(ext):
    with ext._lock, pytest.raises(se.Stopped, match="busy"):
        ext.ask("s", "p", {}, seconds=0.3)


def test_an_abandoned_reading_frees_the_model(ext):
    threading.Timer(0.5, ext.stop).start()
    t0 = time.perf_counter()
    ext.extract("ΤΙΜΟΛΟΓΙΟ 1")
    assert time.perf_counter() - t0 < 1.5 and not ext._lock.locked() and not ext._reading


def test_what_was_read_is_not_read_again(ext):
    m = [{"role": "user", "content": "a" * 600}]
    ext._read_ahead(m, None)
    n = ext._llm.read
    ext._read_ahead(m, None)
    assert ext._llm.read == n
