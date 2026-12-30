#!/usr/bin/env python3
"""Publish the sample corpus and install its App Builder definition."""

import argparse
import base64
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import yaml

HERE = Path(__file__).resolve().parent
DATASET_NAME = "rag-demo-v1"
DATASET_TITLE = "RAG 演示语料 v1"
FILENAME = "corpus.jsonl"


def request(base, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = Request(base + path, data, {"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=30) as response:
            return response.read()
    except HTTPError as error:
        raise RuntimeError(f"{path}: HTTP {error.code} {error.read(2048).decode()}") from None


def api(base, path, body=None):
    return json.loads(request(base, path, body))


def publish_corpus(base):
    corpus = (HERE / FILENAME).read_bytes()
    dataset_id = "uconet-" + DATASET_NAME
    existing = next((d for d in api(base, "/api/storage/datasets") if d["id"] == dataset_id), None)
    if existing and (existing["path"] != DATASET_NAME or existing["title"] != DATASET_TITLE):
        raise RuntimeError("The sample dataset ID is already in use.")
    if not existing or not existing.get("published"):
        api(base, "/api/storage/upload", {
            "path": DATASET_NAME + "/" + FILENAME,
            "content_base64": base64.b64encode(corpus).decode(),
        })
        api(base, "/api/storage/publish", {
            "name": DATASET_NAME, "title": DATASET_TITLE, "path": DATASET_NAME,
            "description": "用于 RAG 问答的合成文档，包含中文文本和 HTML。",
            "confirmed_public": True,
        })
    deadline = time.monotonic() + 75
    while True:
        datasets = api(base, "/api/catalog/refresh", {})["datasets"]
        matches = [d for d in datasets if d["node_id"] == "shared" and d["title"] == DATASET_TITLE]
        if len(matches) > 1:
            raise RuntimeError("More than one sample dataset has the same title.")
        if matches:
            identifier = matches[0]["id"]
            if not re.fullmatch(r"[A-Za-z0-9_-]+", identifier):
                raise RuntimeError("Unexpected public dataset ID.")
            items = api(base, "/api/catalog/items", {"dataset": identifier, "path": "/"})["items"]
            item = next((i for i in items if i["path"] == "/" + FILENAME), None)
            if item and "bytes" in item["views"] and item["bytes"] == len(corpus):
                return f"context:/{identifier}/{FILENAME}"
            raise RuntimeError("The published corpus Item does not match the sample.")
        if time.monotonic() >= deadline:
            raise TimeoutError("The sample corpus did not appear in the Union catalog.")
        time.sleep(2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8870")
    parser.add_argument("--repository", default="http://127.0.0.1:8820")
    parser.add_argument("--package", type=Path, help="Export the installed application as a .conetapp package")
    args = parser.parse_args()
    if args.package and args.package.suffix != ".conetapp":
        parser.error("--package must have the .conetapp extension")
    base = args.url.rstrip("/")
    job_yaml = (HERE / "job.yaml").read_text()
    job = yaml.safe_load(job_yaml)
    required = {s["operator"] for s in job["steps"]}
    operators = api(args.repository.rstrip("/"), "/v1/operators")
    missing = required - {f"{m['name']}@{m['version']}" for m in operators}
    if missing:
        raise RuntimeError("Unpublished operators: " + ", ".join(sorted(missing)))
    if not api(base, "/api/storage/summary").get("node_url"):
        raise RuntimeError("Start the CoNet shared hosting node first.")
    application = yaml.safe_load((HERE / "application.yaml").read_text())
    application["variables"]["CORPUS_URI"]["value"] = publish_corpus(base)
    body = {"application_yaml": yaml.safe_dump(application, sort_keys=False, allow_unicode=True),
            "job_yaml": job_yaml}
    api(base, "/api/appbuilder/validate", body)
    current = next((app for app in api(base, "/api/appbuilder/apps") if app["id"] == application["id"]), None)
    if current:
        doc = api(base, "/api/appbuilder/apps/" + application["id"])
        if yaml.safe_load(doc["application_yaml"]) != application or yaml.safe_load(doc["job_yaml"]) != job:
            raise RuntimeError("An edited application already uses this ID. Preserve or revise it in App Builder.")
        if current.get("status") == "offline":
            api(base, "/api/appbuilder/apps/" + application["id"] + "/status",
                {"status": "online", "revision": current["revision"]})
    else:
        api(base, "/api/appbuilder/apps", body)
    if args.package:
        args.package.parent.mkdir(parents=True, exist_ok=True)
        args.package.write_bytes(request(base, "/api/appbuilder/packages/" + application["id"]))
        print(args.package)
    print(base + "/apps/" + application["id"] + "/")


if __name__ == "__main__":
    main()
