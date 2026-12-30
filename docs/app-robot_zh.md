# 应用开发机器人

[English](app-robot.md) · [App Builder](appbuilder_zh.md)

从 **应用服务 → 应用开发机器人**（`/app-robot/`）进入管理页面。机器人每隔 3 小时尝试开发一个应用，使用当前 Union 目录中的公开 Item 元数据和为它配置的具体版本算子。模型会一次生成 App Builder 表单、变量绑定、结果视图及 XStream Job，组成一份草稿。

服务端校验输入和流连接，通过已配置的 Union 按表单默认值执行 Job，并检查结果能否用于所配置的视图。开发失败或跳过都会记录。通过试跑的草稿进入**待审批**列表。管理员可以检查设计说明、试跑记录和两份 YAML，再填写意见批准上线或退回。通过审批的应用出现在公开列表，获得 `/apps/<id>/` 地址。在 App Builder 中可将已审批应用复制为独立应用后编辑。

```mermaid
flowchart LR
    A[公开 Item 元数据和已批准算子] --> B[生成应用和 Job]
    B --> C[按默认输入试跑]
    C --> D[管理员审批]
    D -->|批准| E[公开应用]
    D -->|退回| F[审批记录]
```

## 配置

```yaml
appbuilder:
  app_robot:
    enabled: true
    interval_seconds: 10800
    smoke_timeout_seconds: 180
    repositories: [http://127.0.0.1:8820]
    operators:
      - piflow_csv_parser@2.0
      - piflow_csv_save@2.0
      - galaxy_head@1.0
```

通过 `app_robot.codex_config` 指定服务端 Responses API 配置文件，也可复用 `appbuilder.page_generation.codex_config`。首次启动或恢复定时开发后，等一个周期才执行下一轮。**立即开发**可手动启动一轮，定时计划照常。每次只运行一轮开发，待审批草稿达到 10 个时暂停定时开发。调度、审批意见、应用定义和试跑结果保存在 `.state/app-robot/`。

机器人可选用明确公开、提供 `bytes` 或 `records` 视图且已知大小不超过 16 MiB 的 Item。模型接收元数据。服务端在批准前、每次执行前都会重新检查数据源可用性和发布策略。草稿可组合已配置的公开 Transform 版本，结果支持 JSON 或 CSV 解码。配置算子时，请选用支持目标数据、能够安全处理用户输入参数的版本。

## 管理员访问

使用统一的 CoNet 管理员会话登录，即可审批草稿及管理定时开发。[管理员登录与 Token 配置](admin_zh.md)
