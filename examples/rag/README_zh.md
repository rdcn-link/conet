# RAG 文档问答

[English](README.md)

这个 CoNet 应用演示文档检索与证据溯源，将书中 RAG 流程改写为 XStream 步骤。[原图](https://datascale-ai.github.io/data_engineering_book/images/part7/Du-Chap21-Fig01-EN.svg)

```mermaid
flowchart LR
    A[DACP JSONL 语料] --> B[解析和清洗文档]
    B --> C[分块和建立索引]
    C --> D[检索和重排]
    D --> E[组装上下文并摘录答案]
    E --> F[返回答案和来源片段]
    Q[用户问题] --> D
```

共享节点发布一小份合成语料，包含中文文本和 HTML。每次运行会建立关键词索引，检索并重排片段，从中摘录答案。应用显示带编号的引用、来源文档和引用片段，并支持下载引用 JSON。流程使用 BM25 类评分，无需模型 API 或独立向量服务。

## 安装

在 CoNet 项目根目录，按[部署指南](../../docs/deployment_zh.md)构建和启动 CoNet 及共享节点。Union 使用的算子仓库需要发布 `item_source@1.0`、`client_sink@1.0` 及 8 个 `conet_rag_*@1.0` Transform。向已提供 `python-arrow@2.0` 的仓库提交这批 Transform，运行以下命令。

```bash
python3 examples/rag/publish_operators.py --url http://127.0.0.1:8820 \
  --token-file /path/to/repository-upload-token
```

在仓库中审批提交的算子，再安装演示语料和应用。

```bash
python3 examples/rag/install.py --url http://127.0.0.1:8870 \
  --repository http://127.0.0.1:8820 --package output/rag.conetapp
```

打开 `/apps/rag/`，提交默认问题，查看答案与引用表。安装程序查询语料在 Union 中的数据集 ID，并将其绑定到 `application.yaml`。每套部署分别运行安装命令，即可绑定该部署的目录标识。
