"""
llama_http.py — uses a llama.cpp server as if it were a llama_cpp.Llama object

The desktop app has no llama-cpp-python (there is no ready-made package for
Windows). It runs llama.cpp's own server instead, behind the app's model gateway:

  TEXT_SERVICE_URL   for example http://127.0.0.1:5123/text

Only the calls that semantic_extractor.py makes are here.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from typing import Any, Callable, Dict, Iterator, List, Optional

import httpx

log = logging.getLogger("semantic_extractor")
MARK = "\u27e6END\u27e7"


class LlamaServer:
    def __init__(self, url: str):
        self.url = url.rstrip("/")
        self._http = httpx.Client(timeout=httpx.Timeout(3600, connect=10), trust_env=False)
        self.saved = False          # the instructions are on disk
        self.check: Callable[[], None] = lambda: None      # raises when the answer is no longer wanted
        self.cached = 0             # tokens that the last answer did not have to read again

    def info(self) -> Optional[Dict[str, Any]]:
        """{"model", "running"}, or None when no model is installed."""
        try:
            r = self._http.get(f"{self.url}/health", timeout=5)
            return r.json() if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            return None

    def _post(self, path: str, body: Dict[str, Any]) -> Dict[str, Any]:
        r = self._http.post(f"{self.url}{path}", json=body)
        if r.status_code != 200:
            raise RuntimeError(f"The model answered {r.status_code}: {r.text[:300]}")
        return r.json()

    def tokenize(self, text: bytes, add_bos: bool = True, special: bool = False) -> List[int]:
        return self._post("/tokenize", {"content": text.decode("utf-8"), "add_special": add_bos, "parse_special": special})["tokens"]

    def create_chat_completion(self, messages, max_tokens=512, temperature=0.0, stop=None, stream=False, response_format=None,
                               timeout: Optional[float] = None):
        body: Dict[str, Any] = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature,
                                "cache_prompt": True, "stream": stream}
        if stop:
            body["stop"] = stop
        if response_format:
            body["response_format"] = response_format
        return self._stream(body, timeout) if stream else self._post("/v1/chat/completions", body)

    def _stream(self, body: Dict[str, Any], timeout: Optional[float] = None) -> Iterator[Dict[str, Any]]:
        # Closing the connection also stops the server.
        # While the model reads the prompt nothing arrives, for minutes on a CPU, so
        # the wait is cut into short steps that can end it.
        async def lines():
            limit = httpx.Timeout(timeout or 3600, connect=10)
            async with httpx.AsyncClient(timeout=limit, trust_env=False) as http, \
                    http.stream("POST", f"{self.url}/v1/chat/completions", json=body) as r:
                if r.status_code != 200:
                    raise RuntimeError(f"The model answered {r.status_code}: {(await r.aread())[:300]!r}")
                async for line in r.aiter_lines():
                    yield line

        loop, source = asyncio.new_event_loop(), lines()

        async def following():
            step = asyncio.ensure_future(source.__anext__())
            try:
                while not (await asyncio.wait({step}, timeout=0.5))[0]:
                    self.check()
                return step.result()
            except StopAsyncIteration:
                return None
            finally:
                if not step.done():
                    step.cancel()
                    await asyncio.wait({step})

        try:
            while (line := loop.run_until_complete(following())) is not None:
                if not line.startswith("data: ") or line == "data: [DONE]":
                    continue
                chunk = json.loads(line[6:])
                if "error" in chunk:
                    raise RuntimeError(f"The model stopped: {chunk['error']}")
                self.cached = (chunk.get("timings") or {}).get("cache_n", self.cached)
                if chunk.get("choices"):
                    yield chunk
        finally:
            loop.run_until_complete(source.aclose())
            loop.close()

    # ── The fixed instructions, read once and kept on disk ────────────────────

    def prepare(self, system: str, fixed: str, paused: Callable[[], bool], read: bool) -> bool:
        """
        Load the saved instructions, or with `read` read them now and save them.
        Reading happens in steps, so an invoice does not wait for all of it.
        """
        template = self._post("/apply-template", {"messages": [
            {"role": "system", "content": system}, {"role": "user", "content": fixed + MARK}]})["prompt"]
        tokens = self.tokenize(template.split(MARK)[0].encode("utf-8"), add_bos=False, special=True)[:-4]
        # Loaded again for every invoice: some models cannot go back to an earlier point by themselves.
        name = hashlib.sha256(json.dumps([(self.info() or {}).get("model"), tokens]).encode()).hexdigest()[:24] + ".bin"
        r = self._http.post(f"{self.url}/slots/0?action=restore", json={"filename": name})
        if r.status_code == 200 and r.json().get("n_restored", 0) >= len(tokens):
            log.info("[Semantic] Saved instructions loaded: %d tokens", len(tokens))
            self.saved = True
            return True
        if not read:
            return False
        for end in list(range(256, len(tokens), 256)) + [len(tokens)]:
            if paused():
                log.info("[Semantic] Pre-reading paused at %d of %d tokens: an invoice is waiting", end, len(tokens))
                return False
            self._post("/completion", {"prompt": tokens[:end], "n_predict": 0, "cache_prompt": True})
        r = self._http.post(f"{self.url}/slots/0?action=save", json={"filename": name})
        log.info("[Semantic] Instructions pre-read: %d tokens%s", len(tokens), "" if r.status_code == 200 else f" (not saved: {r.text[:200]})")
        self.saved = r.status_code == 200
        return True
