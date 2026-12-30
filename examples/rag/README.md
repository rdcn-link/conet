# RAG document question answering

[中文](README_zh.md)

This CoNet application demonstrates document retrieval and evidence tracing. It adapts the chapter's RAG workflow to XStream steps. [Source figure](https://datascale-ai.github.io/data_engineering_book/images/part7/Du-Chap21-Fig01-EN.svg)

```mermaid
flowchart LR
    A[DACP JSONL corpus] --> B[Parse and clean documents]
    B --> C[Chunk and index]
    C --> D[Retrieve and rerank]
    D --> E[Assemble context and extract an answer]
    E --> F[Return the answer and source passages]
    Q[User question] --> D
```

The shared node publishes a small synthetic corpus of Chinese text and HTML. Each run builds a lexical index, retrieves and reranks passages, then assembles an extractive answer from those passages. The application displays numbered citations with the source document and passage and lets users download the citations as JSON. The workflow uses BM25-style ranking and runs without a model API or a separate vector service.

## Install

From the CoNet project root, build and start CoNet and its shared node as described in the [deployment guide](../../docs/deployment.md). The operator repository used by the Union must publish `item_source@1.0`, `client_sink@1.0` and the eight `conet_rag_*@1.0` transforms. To add the transforms to a repository that already provides `python-arrow@2.0`, run:

```bash
python3 examples/rag/publish_operators.py --url http://127.0.0.1:8820 \
  --token-file /path/to/repository-upload-token
```

Approve the submissions in the repository. Then install the sample corpus and application:

```bash
python3 examples/rag/install.py --url http://127.0.0.1:8870 \
  --repository http://127.0.0.1:8820 --package output/rag.conetapp
```

Open `/apps/rag/`, submit the default question and inspect the answer and citation table. The installer looks up the corpus's Union dataset ID and binds it in `application.yaml`. Run the installer on each deployment to bind its local catalog identifier.
