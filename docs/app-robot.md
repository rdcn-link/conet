# Application development robot

[中文](app-robot_zh.md) · [App Builder](appbuilder.md)

Open **Application services → Application development robot** (`/app-robot/`). The robot attempts to develop one application every three hours. It uses public Item metadata from the current Union catalog and the versioned operators configured for it. The model generates the App Builder form, variable bindings, result views and XStream Job as one draft.

The server checks the inputs and stream connections, executes the Job with the default form values through the configured Union and checks that the result matches its views. Failed and skipped rounds remain in the development history. Drafts that pass the test appear under **Pending review**. An administrator can inspect the design rationale, test record and both YAML files, then approve and publish or return the draft with a review note. Approval adds the app to the public gallery and creates its `/apps/<id>/` URL. In App Builder, copy a reviewed app to edit it as a separate application.

```mermaid
flowchart LR
    A[Public Item metadata and approved operators] --> B[Generate application and Job]
    B --> C[Test the default inputs]
    C --> D[Administrator review]
    D -->|Approve| E[Public application]
    D -->|Return| F[Review history]
```

## Configuration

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

Set `app_robot.codex_config` to a server-side Responses API configuration file, or use the existing `appbuilder.page_generation.codex_config`. The first scheduled round is due one interval after initialization or resuming the schedule. **Develop now** starts a manual round. The scheduled time stays the same. There is at most one active development round, and ten pending reviews pause scheduling. The schedule, review notes, definitions and trial runs live under `.state/app-robot/`.

Eligible Items are explicitly public, offer a `bytes` or `records` view and have a known size of at most 16 MiB. The model receives metadata. The server checks source availability and publication policy again before approval and before each execution. Drafts can combine configured public Transform versions and choose JSON or CSV result decoding. Select operator versions that support the intended data and can safely run with user-supplied parameters.

## Administrator access

Sign in with the shared CoNet administrator session to review drafts or manage the schedule. [Administrator login and Token configuration](admin.md)
