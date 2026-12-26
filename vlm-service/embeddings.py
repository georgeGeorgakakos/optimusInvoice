#!/usr/bin/env python3
"""
embeddings.py — turns short texts into vectors, for search by meaning
=====================================================================

"χαρτί Α4" and "copy paper A4" get vectors that point in almost the same direction. The app
stores them in OptimusDB and lets OptimusDB compare them (server/searchIndex.ts).

Model: bge-m3 (BAAI, MIT licence), for more than 100 languages, Greek included. It runs with
the llama.cpp that is already here. The file (438 MB) is downloaded once, in the background.
Until then, embed() raises NotReady and the search works with words only.

The TinyLlama inside OptimusDB is not used for this: it is an English chat model and was not
trained to place texts with the same meaning side by side.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import os
import threading
import time
from pathlib import Path
from typing import Any, List, Optional

log = logging.getLogger("embeddings")

ENABLED = os.getenv("EMBED_ENABLED", "1") == "1"
REPO = os.getenv("EMBED_REPO", "gpustack/bge-m3-GGUF")
FILE = os.getenv("EMBED_FILE", "bge-m3-Q4_K_M.gguf")
REVISION = os.getenv("EMBED_REVISION", "2d48f1737679ad900d5c26c5aad5410e9c70fdca" if REPO == "gpustack/bge-m3-GGUF" else "main")
SHA256 = os.getenv("EMBED_SHA256", "6d39681b26c61279ac1f82db35a04a05009e94c415b51c858ff571489a82fc06" if FILE == "bge-m3-Q4_K_M.gguf" else "")
FOLDER = Path(os.getenv("LLAMA_CACHE_DIR", "/root/.cache/llama"))
THREADS = int(os.getenv("EMBED_THREADS", "4"))
MAX_TOKENS = 512            # a line of an invoice has 5 to 40
MAX_TEXTS = 32
AGAIN = 600                 # seconds until a failed download is tried again


class NotReady(RuntimeError):
    """`state`: loading (ask again), failed (see the message) or off."""

    def __init__(self, state: str, message: str):
        super().__init__(message)
        self.state = state


class Embedder:
    def __init__(self) -> None:
        self._llm: Any = None
        self._lock = threading.Lock()           # llama.cpp reads one text at a time
        self._start = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._error: Optional[str] = None
        self._failed_at = 0.0

    @property
    def name(self) -> str:
        """Vectors of different models can't be compared, so each one is stored with this name."""
        return FILE.rsplit(".", 1)[0]

    def ready(self) -> bool:
        return self._llm is not None

    def prepare(self) -> None:
        """Downloads and loads the model in the background. Returns at once."""
        with self._start:
            if not ENABLED or self._llm is not None or (self._thread and self._thread.is_alive()):
                return
            if self._error and time.monotonic() - self._failed_at < AGAIN:
                return
            self._error = None
            self._thread = threading.Thread(target=self._load, name="embeddings", daemon=True)
            self._thread.start()

    def _file(self) -> Path:
        path = FOLDER / FILE
        if path.exists():
            return path
        from huggingface_hub import hf_hub_download
        FOLDER.mkdir(parents=True, exist_ok=True)
        log.info("[Embeddings] Downloading %s from %s. This happens once.", FILE, REPO)
        # In its own folder until it is checked: a half or a wrong file must never be used.
        new = Path(hf_hub_download(repo_id=REPO, filename=FILE, revision=REVISION, local_dir=str(FOLDER / "download")))
        if SHA256:
            digest = hashlib.sha256()
            with open(new, "rb") as f:
                for part in iter(lambda: f.read(1 << 20), b""):
                    digest.update(part)
            if digest.hexdigest() != SHA256:
                new.unlink()
                raise RuntimeError(f"{FILE} is not the expected file")
        os.replace(new, path)
        return path

    def _load(self) -> None:
        try:
            try:
                import llama_cpp
            except ImportError:             # the desktop app. Nothing is downloaded then
                raise RuntimeError("Search by meaning needs the Docker version.") from None
            path, t0 = self._file(), time.perf_counter()
            llm = llama_cpp.Llama(model_path=str(path), embedding=True, n_ctx=MAX_TOKENS, n_batch=MAX_TOKENS, n_ubatch=MAX_TOKENS,
                                  n_threads=THREADS, n_threads_batch=THREADS, n_gpu_layers=0, verbose=False)
            llm.embed("test")               # fails here, and not at the first search
            self._llm = llm
            log.info("[Embeddings] %s ready in %.1fs, %d numbers per text", self.name, time.perf_counter() - t0, llm.n_embd())
        except Exception as exc:            # no internet, no memory, an old llama.cpp
            self._error, self._failed_at = str(exc)[:300] or type(exc).__name__, time.monotonic()
            log.error("[Embeddings] Not available, the search uses words only: %s", self._error)

    def embed(self, texts: List[str]) -> List[str]:
        """One vector for each text: 8-bit whole numbers, base64. Only its direction counts, so it is made as large as fits."""
        if not ENABLED:
            raise NotReady("off", "Search by meaning is off (EMBED_ENABLED=0).")
        if self._llm is None:
            self.prepare()
            if self._error:
                raise NotReady("failed", self._error)
            raise NotReady("loading", "The model for the search by meaning is being prepared.")
        import numpy as np
        out = []
        for text in texts:
            with self._lock:                # between two texts a search gets its turn
                v = np.asarray(self._llm.embed(text, normalize=True, truncate=True), dtype=np.float32)
            if v.ndim != 1 or not np.isfinite(v).all() or not v.any():
                raise RuntimeError("The model did not return one vector per text.")
            out.append(base64.b64encode(np.rint(v / np.abs(v).max() * 127).astype(np.int8).tobytes()).decode())
        return out


embedder = Embedder()
