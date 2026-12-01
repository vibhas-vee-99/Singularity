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
            def search(algo, ef=64):
                return call(base, "/search?" + urlencode(dict(params, algo=algo, metric=metric, ef=ef)))["results"]
            assert search("kdtree") == search("bruteforce"), metric
            assert len(search("hnsw")) == 25
            bench = call(base, "/benchmark?" + urlencode(dict(params, metric=metric, ef=25)))
            exact_ids = [h["id"] for h in search("bruteforce")]
            approx_ids = [h["id"] for h in search("hnsw", 25)]
            assert [h["id"] for h in bench["runs"]["hnsw"]["matches"]] == approx_ids
            assert [h["id"] for h in bench["runs"]["bruteforce"]["matches"]] == exact_ids
            assert bench["runs"]["hnsw"]["recall"] == len(set(exact_ids) & set(approx_ids)) / 25
            assert bench["runs"]["kdtree"]["recall"] == 1
            assert all(bench[name+"Us"] >= 0 for name in bench["runs"])
        suite = call(base, "/benchmark/suite", {"queries": [vec, rows[2]["embedding"]], "k": 25, "ef": 8})
        assert suite["queries"] == 2 and suite["ef"] == 25
        for metric, results in suite["metrics"].items():
            recalls = []
            for probe in [vec, rows[2]["embedding"]]:
                args = dict(params, v=",".join(map(str, probe)), metric=metric, ef=25)
                recalls.append(call(base, "/benchmark?" + urlencode(args))["runs"]["hnsw"]["recall"])
            assert abs(results["hnsw"]["recall"] - sum(recalls)/2) < 1e-9
            assert results["kdtree"]["recall"] == 1
        rejected(base, "/benchmark/suite", {"queries": []})
        rejected(base, "/search?" + urlencode(dict(params, ef=0)))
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
            token = "/doc/import/" + "ab" * 16
            assert call(base, token + "/begin", {})["chunks"] == 0
            rejected(base, token + "/batch", {"texts": ["é" * 901]})
            rejected(base, token + "/batch", {"texts": ["text"] * 5})
            assert call(base, token + "/batch", {"texts": ["An observatory tracks rainfall."]})["chunks"] == 1
            assert call(base, "/doc/list") == []
            rejected(base, token + "/batch", {"offset": 0, "texts": ["duplicate"]})
            assert call(base, token + "/batch", {"offset": 1, "texts": ["Weather data."]})["chunks"] == 2
            finish = {"chunks": 2, "title": "Import test", "previewEmbedding": vec}
            rejected(base, token + "/finish", dict(finish, chunks=3))
            receipt = call(base, token + "/finish", finish)
            assert receipt == call(base, token + "/finish", finish)
            latest = call(base, "/doc/list?limit=1")[0]
            oldest = call(base, f"/doc/list?limit=1&before={latest['id']}")[0]
            assert [latest["title"], oldest["title"]] == ["Import test [2/2]", "Import test [1/2]"]
            for row in [latest, oldest]:
                call(base, f"/doc/delete/{row['id']}", method="DELETE")
            abandoned = "/doc/import/" + "cd" * 16
            call(base, abandoned + "/begin", {})
            call(base, abandoned + "/batch", {"texts": ["A partial import."]})
            call(base, abandoned, method="DELETE")
            rejected(base, abandoned + "/finish", dict(finish, chunks=1))
            assert call(base, "/doc/list") == []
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
            contexts = call(base, "/doc/search", {"question": "What does Juniper Station measure?"})["contexts"]
            assert contexts and all(s["previewId"] == document["previewId"] for s in contexts)
            assert all(s["documentTitle"] == "Observatory notes" and s["text"] for s in contexts)
            result = call(base, "/doc/ask", {"question": "What does Juniper Station measure?",
                                            "k": 16, "contextWindow": 2048})
            assert result["contextWindow"] == 2048
            assert result["promptTokens"] > 0 and result["answerTokens"] > 0
            assert result["contexts"] and result["answer"].strip()
            assert all(s["previewId"] == document["previewId"] for s in result["contexts"])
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
