"""CoNet RAG stages using XStream streams and a per-run lexical index."""

from collections import Counter
from html.parser import HTMLParser
import json
import math
import re

import pyarrow as pa
from xstream_operator import descriptor, preview_process, result, run_operator


DOCUMENT = pa.schema([(key, pa.string()) for key in ("id", "source", "format", "text")])
CHUNK = pa.schema([
    ("id", pa.string()), ("source", pa.string()), ("chunk", pa.string()),
    ("start", pa.int64()), ("end", pa.int64()), ("text", pa.string()),
])
INDEXED = CHUNK.append(pa.field("terms", pa.list_(pa.string())))
HIT = CHUNK.append(pa.field("score", pa.float64()))
SCHEMAS = {
    "parse": DOCUMENT, "clean": DOCUMENT, "chunk": CHUNK, "index": INDEXED, "retrieve": HIT,
    "context": None, "generate": None, "cite": None,
}
BYTES_INPUTS = {"parse", "generate", "cite"}
MAX_INPUT_BYTES = 2 * 1024 * 1024
MAX_DOCUMENTS = 128
MAX_CHUNKS = 4096


class HTMLText(HTMLParser):
    """Extract visible text from the demo's HTML subset without fetching anything."""

    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = None

    def handle_starttag(self, tag, _attrs):
        if self.hidden is None:
            if tag in {"script", "style"}:
                self.hidden = tag
            elif tag in {"p", "br", "div", "li", "h1", "h2", "h3"}:
                self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag == self.hidden:
            self.hidden = None
        elif self.hidden is None and tag in {"p", "div", "li", "h1", "h2", "h3"}:
            self.parts.append(" ")

    def handle_data(self, data):
        if self.hidden is None:
            self.parts.append(data)


def read_bytes(source, limit=MAX_INPUT_BYTES):
    raw = bytearray()
    for block in source.bytes():
        if len(raw) + len(block) > limit:
            raise ValueError("RAG demo input exceeds its byte limit")
        raw.extend(block)
    return raw


def jsonl_lines(source):
    pending = bytearray()
    total = 0
    for block in source.bytes():
        total += len(block)
        if total > MAX_INPUT_BYTES:
            raise ValueError("RAG demo input exceeds its byte limit")
        lines = block.split(b"\n")
        pending.extend(lines[0])
        if len(lines) > 1:
            yield bytes(pending)
            yield from lines[1:-1]
            pending = bytearray(lines[-1])
    if pending:
        yield bytes(pending)


def parse_documents(source):
    seen = set()
    for number, line in enumerate(jsonl_lines(source), 1):
        if not line.strip():
            continue
        row = json.loads(line.decode("utf-8"))
        if (not isinstance(row, dict) or set(row) != {"id", "source", "format", "text"}
                or not all(isinstance(value, str) for value in row.values())
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", row["id"])
                or not row["source"].strip() or len(row["source"]) > 512
                or row["format"] not in {"text", "html"}):
            raise ValueError(f"Invalid corpus record at line {number}")
        if row["id"] in seen or len(seen) >= MAX_DOCUMENTS:
            raise ValueError(f"Duplicate document ID or too many documents at line {number}")
        seen.add(row["id"])
        if row["format"] == "html":
            parser = HTMLText()
            parser.feed(row["text"])
            parser.close()
            row["text"] = "".join(parser.parts)
        yield row


def rows(source):
    for batch in source.records():
        yield from batch.to_pylist()


def clean_documents(documents):
    for row in documents:
        text = " ".join(row["text"].split())
        if text:
            yield {**row, "text": text}


def chunks(documents, size, overlap):
    if not 0 <= overlap < size:
        raise ValueError("overlap must be smaller than chunk_size")
    count = 0
    for row in documents:
        text = row["text"]
        start = 0
        part = 1
        while start < len(text):
            end = min(start + size, len(text))
            if end < len(text):
                boundary = text.rfind(" ", start + size // 2, end)
                if boundary > start + overlap:
                    end = boundary
            count += 1
            if count > MAX_CHUNKS:
                raise ValueError(f"RAG demo supports at most {MAX_CHUNKS} chunks")
            yield {
                "id": row["id"], "source": row["source"], "chunk": f"{row['id']}:{part}",
                "start": start, "end": end, "text": text[start:end],
            }
            if end == len(text):
                break
            start = end - overlap
            part += 1


def terms(text):
    for token in re.findall(r"[\u3400-\u9fff]+|[^\W\d_]+|\d+", text.casefold()):
        if re.fullmatch(r"[\u3400-\u9fff]+", token):
            yield from token
            yield from (token[i:i + 2] for i in range(len(token) - 1))
        elif token not in {"a", "an", "and", "are", "is", "of", "the", "to", "what", "why", "can"}:
            yield token


def retrieve(indexed_chunks, question, top_k):
    query = set(terms(question))
    corpus = []
    document_frequency = Counter()
    total_length = 0
    for row in indexed_chunks:
        length = len(row["terms"])
        counts = Counter(term for term in row.pop("terms") if term in query)
        document_frequency.update(counts.keys())
        total_length += length
        corpus.append((row, counts, length))
    if not corpus or not query:
        return []
    average = max(1, total_length / len(corpus))
    candidates = []
    for row, counts, length in corpus:
        if not counts:
            continue
        length_weight = 1.2 * (0.25 + 0.75 * length / average)
        bm25 = sum(
            math.log1p((len(corpus) - document_frequency[t] + 0.5) / (document_frequency[t] + 0.5))
            * (2.2 * counts[t]) / (counts[t] + length_weight)
            for t in sorted(counts)
        )
        candidates.append((bm25, len(counts), row))
    candidates.sort(key=lambda value: (-value[0], value[2]["chunk"]))
    # Rerank the BM25 shortlist by query coverage, then retain its score order.
    shortlist = candidates[: max(top_k * 4, 12)]
    shortlist.sort(key=lambda value: (-value[1], -value[0], value[2]["chunk"]))
    return [{**row, "score": round(score, 6)} for score, _, row in shortlist[:top_k]]


def make_context(hits, question):
    return {
        "question": question,
        "evidence": [{"citation": number, **row} for number, row in enumerate(hits, 1)],
    }


def generate(context):
    query = set(terms(context["question"]))
    excerpts, citations = [], []
    for row in context["evidence"]:
        sentences = re.split(r"(?<=[.!?]) +|(?<=[。！？])", row["text"])
        quote = max((s for s in sentences if s.strip()), key=lambda s: len(set(terms(s)) & query))
        if set(terms(quote)) & query:
            # Brackets already present in the source are not answer citations.
            excerpt = re.sub(r"\[(\d+)\]", r"［\1］", quote.strip())
            excerpts.append(f"{excerpt} [{row['citation']}]")
            citations.append(row["citation"])
    generated = {
        "answer": "\n".join(excerpts) or "未检索到与问题匹配的证据。",
        "citations": citations,
    }
    return {**context, "mode": "extractive", "generated": generated}


def cite(envelope):
    generated = envelope["generated"]
    if (not isinstance(generated, dict) or set(generated) != {"answer", "citations"}
            or not isinstance(generated["answer"], str) or not generated["answer"].strip()
            or not isinstance(generated["citations"], list)):
        raise ValueError("Generator must return a nonempty answer and a citations list")
    by_id = {row["citation"]: row for row in envelope["evidence"]}
    ids = generated["citations"]
    if any(type(number) is not int or number not in by_id for number in ids):
        raise ValueError("Generator cited evidence outside the retrieved context")
    markers = {int(number) for number in re.findall(r"\[(\d+)\]", generated["answer"])}
    if markers != set(ids):
        raise ValueError("Inline citation markers must match the citations list")
    return {
        "question": envelope["question"], "mode": envelope["mode"],
        "answer": generated["answer"],
        "citations": [by_id[number] for number in dict.fromkeys(ids)],
    }


def process(ctx):
    stage = ctx.params["stage"]
    source = ctx.input("source")
    schema = SCHEMAS[stage]
    if schema is None:
        output = ctx.bytes_output("result", "json")
        if stage == "context":
            value = make_context(rows(source), ctx.params["question"])
        elif stage == "generate":
            value = generate(json.loads(read_bytes(source, 256 * 1024)))
        else:
            value = cite(json.loads(read_bytes(source, 256 * 1024)))
        output.write((json.dumps(value, ensure_ascii=False) + "\n").encode("utf-8"))
        return

    output = ctx.records_output("result", schema)
    if stage == "parse":
        records = parse_documents(source)
    elif stage == "clean":
        records = clean_documents(rows(source))
    elif stage == "chunk":
        records = chunks(rows(source), ctx.params["chunk_size"], ctx.params["overlap"])
    elif stage == "index":
        records = ({**row, "terms": list(terms(row["text"]))} for row in rows(source))
    else:
        records = retrieve(rows(source), ctx.params["question"], ctx.params["top_k"])
    for row in records:
        output.write(pa.RecordBatch.from_pylist([row], schema=schema))


def infer_outputs(inputs, params):
    stage = params["stage"]
    if set(inputs) != {"source"}:
        raise ValueError("Expected a single source input")
    expected = "bytes" if stage in BYTES_INPUTS else "records"
    views = inputs["source"].get("representations", [])
    if views and views != [expected]:
        raise ValueError(f"{stage} expects a {expected} input")
    schema = SCHEMAS[stage]
    view, fmt = ("bytes", "json") if schema is None else ("records", "arrow")
    return result({"result": descriptor([view], [fmt], schema, certainty="known")})


def preview_outputs(inputs, params, limits):
    return preview_process(process, inputs, params, limits)


if __name__ == "__main__":
    run_operator(process, infer_outputs, preview_outputs=preview_outputs)
