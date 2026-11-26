"""Run against an isolated engine and temporary SQLite file.

python tests/engine_smoke.py build/singularity-v2.exe [--ollama]
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def call(base, path, body=None, method=None):
    request = Request(base + path, method=method,
                      data=None if body is None else json.dumps(body).encode(),
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=260) as result:
        return json.load(result)


@contextmanager
def engine(binary, database):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    process = subprocess.Popen([binary, str(port), "127.0.0.1", database],
                               stdout=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError("Engine exited during startup")
            try:
                call(base, "/stats")
                break
            except URLError:
                time.sleep(.1)
        else:
            raise RuntimeError("Engine did not start")
        yield base
    finally:
        process.terminate()
        process.wait(timeout=8)


def rejected(base, path, body=None):
    try:
        call(base, path, body)
    except HTTPError as error:
        assert error.code == 400, error.code
        assert json.load(error)["error"]
    else:
        raise AssertionError("Expected validation failure")


def exercise(binary, database, use_model):
    vec = [.1, .2, .3, .4] * 4
    rows = [{"metadata": f"bulk record {i}", "category": "math",
             "embedding": [v + (i % 79) / 80 for v in vec]} for i in range(1024)]
    with engine(binary, database) as base:
        assert call(base, "/stats")["count"] == 64
        rejected(base, "/insert/batch", {"items": [rows[0], {"embedding": [1]}]})
        assert call(base, "/stats")["count"] == 64
        added = call(base, "/insert/batch", {"items": rows})["ids"]
        assert len(set(added)) == 1024
        params = {"v": ",".join(map(str, vec)), "k": 25}
        for metric in ("cosine", "manhattan", "euclidean"):
            def search(algo):
                return call(base, "/search?" + urlencode(dict(params, algo=algo, metric=metric)))["results"]
            assert search("kdtree") == search("bruteforce"), metric
            assert len(search("hnsw")) == 25
        rejected(base, "/search?" + urlencode(dict(params, k=-1)))
        assert len(call(base, "/hnsw-info")["nodes"]) == 1088
        with ThreadPoolExecutor(max_workers=4) as pool:
            ids = list(pool.map(lambda i: call(base, "/insert", rows[i])["id"], range(12)))
        assert len(set(ids)) == 12
        with engine(binary, database) as peer:
            assert len(call(peer, "/items")) == 1100
            assert call(base, f"/delete/{ids[-1]}", method="DELETE")["ok"]
            assert len(call(peer, "/items")) == 1099

        if use_model:
            note = "Juniper Station measures cloud cover. "
            document = call(base, "/doc/insert", {
                "title": "Observatory notes", "text": note * 65, "previewEmbedding": vec,
            })
            assert document["chunks"] > 1 and document["dims"] > 0

    with engine(binary, database) as base:
        items = call(base, "/items")
        assert len(items) == 1099 + int(use_model)
        assert ids[-1] not in {r["id"] for r in items}
        assert call(base, "/insert", rows[0])["id"] > ids[-1]
        rejected(base, "/doc/ask", {"question": "x" * 20000, "contextWindow": 2048})
        if use_model:
            stored = call(base, "/doc/list")
            assert set(document["ids"]) == {r["id"] for r in stored}
            result = call(base, "/doc/ask", {"question": "What does Juniper Station measure?",
                                            "k": 16, "contextWindow": 2048})
            assert result["contextWindow"] == 2048
            assert result["promptTokens"] > 0 and result["answerTokens"] > 0
            assert result["contexts"] and result["answer"].strip()
            assert any(s["truncated"] for s in result["contexts"])
            for chunk_id in document["ids"]:
                assert call(base, f"/doc/delete/{chunk_id}", method="DELETE")["ok"]
            assert call(base, "/doc/list") == []
            assert document["previewId"] not in {r["id"] for r in call(base, "/items")}
            print("Verified multi-chunk storage, restart, budgeted excerpts, live generation and cleanup.")
    print("Verified batch rollback, 1,024-vector ingestion, exact search, HNSW, concurrent writes and restart.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("binary", type=Path)
    parser.add_argument("--ollama", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        exercise(args.binary.resolve(), Path(directory) / "test.sqlite3", args.ollama)
