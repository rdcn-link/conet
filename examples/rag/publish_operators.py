#!/usr/bin/env python3
"""Submit the CoNet RAG operators through the XStream repository build and review API."""

import argparse
import hashlib
from http.cookiejar import CookieJar
import io
import json
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPCookieProcessor, Request, build_opener
import zipfile

import yaml

HERE = Path(__file__).resolve().parent
VIEWS = {
    "parse": ("bytes", "records", "UTF-8 JSONL corpus", "Extracted document text and source metadata"),
    "clean": ("records", "records", "Parsed documents", "Normalized, nonempty documents"),
    "chunk": ("records", "records", "Cleaned documents", "Overlapping passages with source offsets"),
    "index": ("records", "records", "Passages", "Passages with indexed lexical terms"),
    "retrieve": ("records", "records", "Indexed passages", "Reranked evidence and BM25 scores"),
    "context": ("records", "bytes", "Ranked evidence", "UTF-8 JSON containing the question and numbered passages"),
    "generate": ("bytes", "bytes", "Evidence context JSON", "Extractive answer with citation markers and context"),
    "cite": ("bytes", "bytes", "Answer and evidence JSON", "Final answer with validated citations and source texts"),
}
PARAMETERS = {
    "chunk_size": ({"type": "integer", "minimum": 64, "maximum": 800}, "Maximum characters in a passage."),
    "overlap": ({"type": "integer", "minimum": 0, "maximum": 400}, "Context characters shared between adjacent passages. Set below chunk_size."),
    "question": ({"type": "string", "minLength": 1, "maxLength": 500}, "Question used for retrieval and evidence assembly."),
    "top_k": ({"type": "integer", "minimum": 1, "maximum": 8}, "Maximum number of retrieved passages."),
}


def source_archive():
    output = io.BytesIO()
    entry = zipfile.ZipInfo("src/rag.py")
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(entry, (HERE / "rag.py").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()


def manifests(runtime, source):
    job = yaml.safe_load((HERE / "job.yaml").read_text())
    app = yaml.safe_load((HERE / "application.yaml").read_text())
    values = {k: v["value"] for k, v in app["variables"].items() if "value" in v}
    values["QUESTION"] = app["inputs"][0]["default"]
    values["CORPUS_URI"] = "context:/rag-demo/corpus.jsonl"
    for step in job["steps"]:
        step["params"] = {
            k: values[v[1:]] if isinstance(v, str) and v.startswith("$") else v
            for k, v in step["params"].items()
        }
    example = yaml.safe_dump(job, sort_keys=False, allow_unicode=True)
    for step in job["steps"][1:-1]:
        stage = step["id"]
        name, version = step["operator"].split("@")
        input_view, output_view, input_help, output_help = VIEWS[stage]
        properties = {}
        docs = {}
        for key, value in step["params"].items():
            if key == "stage":
                schema = {"type": "string", "enum": [stage]}
                help_text = "Selects the implementation of this operator."
            else:
                schema, help_text = PARAMETERS[key]
            properties[key] = {**schema, "description": help_text}
            docs[key] = {"description": help_text, "help": help_text, "example": value}
        yield {
            "api_version": 2, "name": name, "version": version,
            "role": "transform", "type": "sdk", "description": output_help + ".",
            "icon": {"path": "M6 3h9l3 3v15H6zM9 10h6m-6 4h6m-6 4h4"},
            "inputs": {"source": {"representations": [input_view], "formats": []}},
            "outputs": {"result": {"view": output_view}},
            "parameters": {"type": "object", "properties": properties, "required": list(properties),
                           "additionalProperties": False},
            "execution": {"executor": "python", "entrypoint": "rag", "config": {}},
            "runtime": {key: runtime[key] for key in ("image", "archive")},
            "build": {"language": "python"}, "source_public": True,
            "provenance": {"source_archive": source, "license": "Apache-2.0"},
            "documentation": {"inputs": {"source": input_help}, "outputs": {"result": output_help},
                              "parameters": docs, "example_job": example},
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8820")
    parser.add_argument("--token-file", type=Path, required=True)
    parser.add_argument("--approve-password-file", type=Path, help="Approve built operators using local admin access")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    uri = urlsplit(base)
    if uri.scheme != "https" and not (uri.scheme == "http" and uri.hostname in {"127.0.0.1", "localhost"}):
        parser.error("Use HTTPS outside localhost")
    token = args.token_file.read_text().strip()
    opener = build_opener(HTTPCookieProcessor(CookieJar()))
    csrf = None

    def api(path, method="GET", body=None, *, auth=False, admin=False):
        raw = isinstance(body, bytes)
        headers = {"Content-Type": "application/octet-stream" if raw else "application/json"}
        if auth:
            headers["Authorization"] = "Bearer " + token
        if admin and csrf:
            headers["X-CSRF-Token"] = csrf
        content = body if raw else json.dumps(body).encode() if body is not None else None
        try:
            with opener.open(Request(base + path, content, headers, method=method), timeout=60) as response:
                return json.load(response)
        except HTTPError as error:
            raise RuntimeError(f"{method} {path}: HTTP {error.code} {error.read(2048).decode()}") from None

    runtime = next(
        (r for r in api("/v1/runtimes") if r["name"] == "python-arrow" and r["version"] == "2.0"),
        None,
    )
    if not runtime:
        raise RuntimeError("Register python-arrow@2.0 with the XStream Python SDK first.")
    archive = source_archive()
    digest = hashlib.sha256(archive).hexdigest()
    descriptor = {"sha256": digest, "size": len(archive), "filename": "conet-rag-sources.zip"}
    if args.approve_password_file:
        csrf = api("/api/admin/login", "POST", {"password": args.approve_password_file.read_text().strip()})["csrf"]
    try:
        published = {(m["name"], m["version"]): m for m in api("/v1/operators")}
        pending = {
            (s["manifest"]["name"], s["manifest"]["version"]): s
            for s in api("/v1/submissions", auth=True) if s["status"] == "pending"
        }
        api("/v1/blobs/sha256/" + digest, "PUT", archive, auth=True)
        submissions = []
        for manifest in manifests(runtime, descriptor):
            key = (manifest["name"], manifest["version"])
            name = "@".join(key)
            if key in published:
                details = api("/v1/operators/" + "/".join(key))
                source = details.get("provenance", {}).get("source_archive", {})
                if source.get("sha256") != digest:
                    raise RuntimeError(f"{name} is already published with different source. Use a new version.")
                print(name, "already published", flush=True)
                continue
            if key in pending:
                previous = pending[key]
                if previous["manifest"]["provenance"]["source_archive"]["sha256"] != digest:
                    raise RuntimeError(f"{name} has a pending submission with different source.")
                sid = previous["id"]
            else:
                sid = api("/v1/submissions", "POST", manifest, auth=True)["submission_id"]
                print(name, "submitted", flush=True)
            submissions.append((name, sid))
        if not csrf:
            print("Approve the built submissions in the repository before installing the app.")
            return
        for name, sid in submissions:
            deadline = time.monotonic() + 240
            while True:
                build = api("/api/admin/submissions/" + sid, admin=True)["build_result"]
                if build["status"] == "succeeded":
                    break
                if build["status"] == "failed":
                    raise RuntimeError(f"{name}: {build}")
                if time.monotonic() >= deadline:
                    raise TimeoutError(name)
                time.sleep(1)
            api("/api/admin/submissions/" + sid + "/review", "POST", {
                "decision": "approved", "categories": ["RAG"], "trust_score": 3,
                "note": "Reviewed bounded RAG processing of offline corpus streams.",
            }, admin=True)
            print(name, "published", flush=True)
    finally:
        if csrf:
            api("/api/admin/logout", "POST", {}, admin=True)


if __name__ == "__main__":
    main()
