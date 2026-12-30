# Configuration-driven applications

Table previews display at most 10 data rows. The caption reports the total row count and preview size. Full result downloads retain all rows.

Published applications are listed on the **Application services** page (`/services/`), accessible from the primary navigation. The homepage focuses on the collaboration network and data centers.

[中文](appbuilder_zh.md) · [Home](../README.md)

CoNet App Builder publishes analysis applications from an application definition and a fixed XStream Job. Published forms can be viewed anonymously; authoring and execution require no login. Union credentials and network endpoints are supplied by the CoNet deployment; they are never entered in the browser.

## Publish an application

1. Open `/appbuilder/` from the portal's **应用工作台** navigation entry.
2. Load one of the three published applications as a template.
3. Click **新建应用** for a new draft, or select an application and click **编辑**. **复制应用** creates an independent draft without changing the original. Use the **应用信息**, **输入表单**, **变量绑定**, **结果与下载** and **运行设置** tabs for application configuration; **流程设计** opens XStream Job Designer; **YAML 源码** provides synchronized source editing.
4. Use **校验配置** to check both definitions. Click **查看预览** to open the last generated page; without a generated page, automatic-generation settings open first. The preview window provides automatic and intelligent regeneration without submitting a Job.
5. Adjust the preview through conversation if needed, then click **保存并发布**. The returned link `/apps/<id>/` is immediately usable without restarting the server. Share this URL with visitors who need to run the analysis.

Published pages are independent visitor interfaces: they display the application identity, input form, analysis progress, result views, downloads and collapsed history. They contain no workbench links, YAML editors or developer dashboards. The layout adapts to desktop and mobile screens. The share button provides the current application URL.

The portal homepage reads the same published-application registry. Each application card uses its configured title, description, cover and tags and links directly to `/apps/<id>/`. Publishing and updating applications updates this catalog without editing homepage HTML.

Published definitions survive restarts. To update an application, load its current definition before publishing; a revision check prevents overwriting another editor's changes. An application with queued or running jobs cannot be replaced. Application IDs determine stable URLs; changing the ID creates a separate application.

```mermaid
flowchart LR
  C[Application YAML] --> V[Validate and publish]
  J[Fixed Job YAML] --> V
  V --> P[Independent application URL]
  P --> F[Generated input form]
  F --> B[Typed variable bindings]
  B --> U[Union submission]
  U --> S[Status and cancellation]
  U --> R[Decode results]
  R --> D[Configured views and downloads]
```

## Visual editing

Application information, input forms, variable bindings, results/downloads and run settings appear alongside workflow design in one tab row. Component types use selectable icon cards with visual examples. The recommended order is: design the Job → configure inputs → bind variables → configure results. Icon lists select fields and result components for editing in a single detail surface, with visual style examples. Numbers and booleans use typed controls without per-value type selectors. Groups use breadcrumb navigation within the same surface. Results have separate display-component, download-file and summary tabs. Options and metrics use compact rows; columns accept comma- or newline-separated names. Advanced settings contain metadata sources and projections; other source properties are preserved.

The variable list is extracted automatically from complete scalar Job references such as `$MIN_SNR`, excluding comments and ordinary prose. Variable names are read-only. Choose a form field, fixed value, dataset Item, contextual metadata or selection bounding box as the source; form fields and configured datasets use dropdowns. Unbound variables are marked, and Job changes refresh the list. Old bindings no longer used by the Job are listed separately for explicit cleanup. Editing order is flexible; publishing checks missing bindings and missing input fields.

**流程设计** opens the existing XStream Job Designer in a separate window and imports the current Job. Click **应用此 Job 并返回** to return the edited Job to the draft. Application forms, variable bindings and result views are preserved. A return from an old window cannot overwrite a different application. Allow browser popups, or download the Job YAML and import it manually.

Administrators configure `conet.yaml`:

```yaml
appbuilder:
  designer_url: http://10.0.82.103:8840/
  page_generation:
    codex_config: /home/cnic/.codex/config.toml
```

Window messaging validates the origin, window and random channel. Designer's restriction against iframe embedding remains enabled.

Switching to **YAML 源码** serializes the current visual model. Switching back parses the source and rebuilds the visual model. Extra configuration fields are preserved. Visual editing does not submit a Job; preview, validation and publication use the current model.

### Application covers

Basic information includes an image URL or a PNG/JPEG upload (maximum 2 MiB and 16 million pixels). Uploaded images are stored under `.state/appbuilder/media/` and use content-addressed URLs. `presentation.cover` accepts a local resource or HTTPS image URL; omitting it selects the shared default image. The bundled examples each supply their own illustration. `presentation.tags` accepts at most eight labels of at most 32 characters.

```yaml
presentation:
  cover: /assets/observatory-cover.svg
  tags: [Multi-band catalogs, Color analysis]
  notice: Synthetic data demonstration.
```

## Definition files

Each bundled case has `application.yaml` and `job.yaml`. The Scala `conet-appbuilder` submodule handles validation, variable binding, Union execution, queueing, history, cancellation, results and usage tracking. The three existing case pages retain their domain maps and sky plots and use the same shared browser runtime and backend as generated applications.

The complete examples are:

- [Check dams](../cases/check-dams/application.yaml): polygon and confidence inputs; SVG metadata decoding; map, table and downloads.
- [Observatory](../cases/observatory/application.yaml): cone, matching radius and signal-to-noise inputs; JSON decoding; sky and color scatter plots and CSV.
- [Emergency](../cases/emergency/application.yaml): polygon, nested event fields and availability selection; source status, spatial results and affected-assets table.

For a working template, copy the observatory definition, change `id` and `title`, and retain `data.scope: observatory`. `data.scope` selects an administrator-configured dataset context and its manifest; currently the available contexts are `check-dams`, `observatory` and `emergency`. Adding another data context requires configuring its data and manifest in CoNet. Publishing a new analysis against an existing context requires no server-code change.

### Inputs

`inputs` is an ordered list. Each entry has `name`, `label`, `widget` and optional `required` (default `true`). Unknown input fields are rejected.

| Widget | Value | Options |
|---|---|---|
| `number` | Finite JSON number | `min`, `max`, `default` |
| `select` | String | `options: [{value: value, label: Label}]` |
| `text` | String | `max_length` (default 4096) |
| `datetime` | ISO 8601 string with timezone | Browser form uses UTC |
| `polygon` | WGS84 GeoJSON Polygon geometry | `coverage_manifest`, `initial_manifest` |
| `cone` | `[ra, dec, radius]` in degrees | `min_radius`, `max_radius` |
| `object` | Nested input object | `fields`; optional `point_fields`, `coverage_manifest` |

`default` supplies a literal server-side default. `default_manifest` supplies a default using a JSON Pointer into the data manifest. `initial_manifest` initializes the browser form; it does not make a required input optional. Polygon input supports a Tianditu map, vertex selection, and GeoJSON editing; map loading failure leaves coordinate editing available. Polygons must be closed, valid, nonempty and within the configured coverage, with at most 256 vertices and 16 rings. Cone coordinates and numeric ranges are checked on the server.

### Variable bindings

Each variable has exactly one source. Names follow the Job variable syntax `[A-Za-z_][A-Za-z0-9_]*`:

```yaml
variables:
  CONE: {input: cone}
  EVENT: {input: event}
  EVENT_TIME: {input: event.time}
  REGION_BBOX: {bbox: region}
  OBSERVATION_TIME: {manifest: /event_time}
  CATALOG_URI: {dataset: g-band, item: catalog.bundle}
  MODE: {value: analysis}
```

Use only the bindings needed by the Job. Input objects and arrays preserve their JSON types. `dataset` looks up a dataset by the context metadata in the Union catalog and appends a validated relative Item path. The client cannot choose credentials, filesystem output paths, or a submission endpoint. Jobs use named repository operators such as `item_source@1.0` and expose one output stream.

### Results

`result.decoder` selects `json` or `svg-metadata`. The latter reads one SVG `<metadata>` JSON object with external entities disabled. `result.views` supports `metrics`, `table`, `scatter` and `geojson`. View `path` and metric paths use JSON Pointer. Tables optionally `project` a nested object, `exclude` matching rows, and specify `columns`; previews show at most 200 rows. Scatter plots configure `x`, `y` and optional `reverse_x`. GeoJSON maps support points, lines, polygons and their multi-geometries.

`result.artifacts` declares downloads using `id`, `label`, `file`, and `format` (`raw`, `json`, `csv`). JSON artifacts select a `path`; CSV artifacts select a row array, columns and optional projection/filter. Every successful run also produces `analysis.json` and `variables.yaml`. Downloads are restricted to declared results of successful jobs and sent as attachments. `result.summary` maps summary names to `{path: /field}` or `{path: /rows, operation: count}`.

`limits.max_queued` limits accepted queued/running jobs per application (default 4, maximum 100). `limits.max_result_bytes` caps the output stream (default 8 MiB, maximum 64 MiB). Each application processes one analysis at a time. Failure and cancellation remove partial results. Restarted unfinished runs are marked interrupted; check the Union dashboard before resubmission.

## Intelligent page generation connection

Configure `appbuilder.page_generation.codex_config` with a server-readable Codex TOML file. Generation and preview conversations use its selected `model`, `model_provider`, provider `base_url` and `wire_api: responses`. Credentials come from `experimental_bearer_token` or the server environment variable named by `env_key`. Browsers receive availability only, never credentials. Never commit credential files. The model receives the application definition, complete Job, variable usage locations and conversation. It does not receive execution data, Tokens or CA files. Requests time out after 120 seconds, with at most two concurrent requests and 12 conversation turns. Errors preserve the last generated draft and published application.

## Usage statistics

The workbench shows persisted counters, also available at `GET /api/appbuilder/statistics`:

| Counter | Counting rule |
|---|---|
| Application submissions | One for each accepted submission, including runs that later fail or are cancelled; rejected validation/queue-full requests are excluded. |
| Dataset uses | Once per dataset URI per application job when a corresponding `item_source` step is observed running or terminal. |
| Operator calls | Once per observed step and execution attempt; two steps using the same operator count twice. |
| Node task receipts | Once per node identity and confirmed execution ID in Union execution records; placement alone is not counted. |

Counters cover jobs submitted through CoNet applications, not every job submitted directly to the Union. Events are deduplicated and persisted in job records, so polling and server restart do not increase counts. Older records without observation data contribute only to application submissions. Node observations use the configured Union dashboard; unavailable observations are not estimated as receipts. Job records must be retained to retain statistics.

## Storage and API

- `.state/appbuilder/definitions/<id>/`: published application and immutable Job definition files.
- `.state/appbuilder/runs/<id>/`: histories and results for newly published applications.
- `.state/cases/<id>/`: histories, data and results for bundled applications.

| Method and route | Purpose |
|---|---|
| `GET /api/appbuilder/settings` | Designer URL and assistant availability; no credentials |
| `GET /api/appbuilder/apps` | Published applications and URLs |
| `GET /api/appbuilder/apps/<id>` | Definition, Job, revision and URL |
| `POST /api/appbuilder/validate` | Validate `{application_yaml, job_yaml}`; optional `inputs` |
| `POST /api/appbuilder/apps` | Publish the previewed payload; include current `revision` when updating |
| `POST /api/appbuilder/pages/generate` | Generate or revise presentation from `application_yaml`, `job_yaml` and `messages`; does not publish |
| `GET /api/appbuilder/statistics` | Usage counters |
| `POST /api/appbuilder/convert` | Convert `{application, job}` objects or YAML strings into typed JSON and YAML without publishing |
| `POST /api/appbuilder/media` | Upload `{content_base64}` PNG/JPEG cover image |
| `GET /apps/<id>/api/config` | Form definition, Job and public data manifest |
| `POST /apps/<id>/api/preview` | Validate inputs and inspect input variable values without submission |
| `POST /apps/<id>/api/jobs` | Submit an analysis input object |
| `GET /apps/<id>/api/jobs[/<run-id>]` | History or run status/results |
| `POST /apps/<id>/api/jobs/<run-id>/cancel` | Cancel a queued/running analysis |

Authoring requests are capped at 256 KiB; the image upload endpoint accepts up to 3,000,000 request bytes for a 2 MiB image; analysis inputs at 16 KiB. Cross-origin mutations are rejected. This phase has no authentication, so everyone who can access the workbench can publish applications and submit/cancel analyses. Limit network exposure according to deployment needs.

## Extend result decoding

Implement `conet.appbuilder.ResultDecoder` in a separate Scala/JVM plugin with a unique `id` and `decode(bytes): JsonNode`. Register its fully qualified class in `META-INF/services/conet.appbuilder.ResultDecoder`, place its JAR and dependencies on the CoNet runtime classpath, and restart the service. Set `result.decoder` to the plugin ID. Built-in and external decoders use the same ServiceLoader contract; no central registry changes are required. Contract tests should cover malformed payloads, bounded output and the JSON document consumed by configured views.

Custom browser result components can use `ConetAppBuilder.registerView(type, renderer)` in an embedding page. The hosted editor currently validates the four built-in view types. Dataset generation and domain algorithms remain independent of the application builder.

## Build and verify

```bash
sbt -batch 'appbuilder/test' 'hosting/test' test stage
bin/conet restart-web
python3 scripts/smoke_web.py
python3 scripts/smoke_appbuilder.py
python3 scripts/smoke_appbuilder.py
python3 scripts/smoke_appbuilder_browser.py --chromium /path/to/chromium
```

The restart command updates only the portal and application HTTP services. It preserves running data nodes and the Union.


## Analysis products

See [Publish and share analysis products](products.md) for result descriptions, multi-party attribution and permissions, independent result pages, storage, expiration and revocation.

[Shared hosting](shared-hosting.md)

## Application delivery and file inputs

Design the workflow first, then its form, variable bindings and result views. Deliver the application as an importable/exportable [application package](application-packages.md). [File inputs](file-inputs.md) bind bounded browser uploads to run-scoped DACP Items. See `examples/uploaded-csv/` for CSV preview, column statistics and downloads. CoNet connects eight Node members: seven scientific data centers and one shared hosting center, coordinated by a separate Union.

## Application themes

Use **重新自动生成** inside the preview and choose a theme from the five miniature page previews in its settings step, or set `presentation.theme` in YAML. Choose from five teal and green themes: Data Teal (`coast`, the default), Woodland Green (`forest`), Night Sky Teal (`indigo`), Deep Sea Teal (`amber`) and Lake Teal (`rose`). Themes coordinate page backgrounds, headings, marks, buttons and download links, and travel with application packages. Check-dam, observatory and emergency examples use Woodland Green, Night Sky Teal and Deep Sea Teal respectively. Custom page colors render in teal tones in both the preview and published app. Uploaded background images retain their original colors. All published applications use `/apps/<id>/`; custom case pages and separate case HTTP listeners are not served.

## Published page presentation

Application pages use the configured cover and tags in a compact introduction, followed by inputs, execution status and results. On larger screens, polygon selection and parameters appear side by side. Themes apply to headings, form accents, status surfaces and downloads. Results stay empty until an analysis is submitted or a specific existing run is opened. Pages are independently shareable and do not include the authoring navigation.

## Backgrounds and suggested appearance

Edit the title, description and tags in **应用信息**, then open **查看预览** and use automatic-generation settings to see a suggested theme, background and thumbnail in the settings dialog. Suggestions match subject keywords and input capabilities against bundled visual presets; they do not send descriptions to a model or generate photos. **应用整套推荐** changes the draft only. Preview the selection, adjust individual images, then publish.

The background gallery offers **跟随主题**, **无背景** and five bundled backgrounds. Upload PNG/JPEG images (up to 2 MiB each) or enter an HTTPS image URL. The thumbnail is used on the application card and introduction; the background decorates the published page behind readable content surfaces.

```yaml
presentation:
  theme: indigo
  background: /assets/background-indigo.svg
  cover: /assets/observatory-cover.svg
  tags: [Multiband catalogs, Color analysis]
```

Omit `background` to follow the theme, or use `background: null` for a plain background. Uploaded backgrounds and thumbnails are embedded when exporting application packages. HTTPS images remain external links and must be publicly reachable.

Published pages adapt their layout to inputs. Maps keep a wide selection surface; file-based applications place controls beside results. ICRS selection has a coordinate sketch and zoom controls. Result tables have a bounded scrolling preview; scatter plots provide axes, zoom/reset and hover coordinates. If the geographic basemap cannot connect, maps explicitly show a longitude/latitude selection view; this is not a substitute for geographic imagery.

**开始分析** is disabled while a submission is in flight and throughout queued/running states. It becomes available after completion, failure, timeout or cancellation. Transient status polling failures keep it disabled while the client retries status checks.

## Global analysis admission and resource limits

Configure the web process in `conet.yaml` (not in individual application packages):

```yaml
appbuilder:
  execution:
    max_running: 2
    max_queued: 16
    min_free_bytes: 1073741824
```

These defaults allow two active analyses across all applications and sixteen waiting analyses. Each application still runs at most one analysis at a time; its own `limits.max_queued` bounds running plus waiting jobs for that application. The global queue skips applications already running so another application can use an available slot. A zero global queue permits only immediately runnable jobs. Admission is synchronized across concurrent submissions in this CoNet web process.

A full queue returns HTTP 429 without creating an analysis record. Insufficient disk space, or an inability to check it, returns HTTP 507. The server checks usable space on the analysis storage filesystem before admission, before starting queued work, and before writing results. A queued analysis that fails the start-time check is recorded as failed without submitting a backend Job. Cancelling queued work releases its queue slot immediately; failure and cancellation release execution slots after cleanup. Service shutdown rejects new work and cancels active analyses. Closing the browser does not cancel an accepted analysis. Change these deployment settings by restarting the web service after current analyses finish.

The disk threshold is a headroom check, not a reservation or per-job quota. Other writes can still consume space. These limits cover App Builder submissions in one web process, not direct DACP/Union submissions, multiple CoNet processes, file uploads, or storage retained by completed products. Set execution-node CPU/memory/container and concurrency limits separately; an analysis slot does not reserve a fixed amount of node resources. Per-application `max_result_bytes` limits returned results, not total working memory.

## Generate, preview and publish an application page

After configuring the Job, inputs, variable bindings and results, select **Automatic generation** to render the structured form, result and appearance settings, or **Intelligent generation** to design a page from task semantics and configured variables. Automatic generation uses `presentation.design` (`layout`, `hero`, `surface`, `density`) and the selected theme; it does not reuse an earlier model design. Intelligent generation reads the complete Job and variable usage locations. Intelligent generation composes a page from freely nested grids, content panels, text, images and analysis components. It chooses region proportions, ordering, grouping, spacing and a custom palette from the application content; it does not select a predefined page layout. It uses the server-side `appbuilder.page_generation.codex_config` connection; browsers never receive credentials.

Intelligent generation designs from the task, inputs and results independently of Page settings. Initial generation does not send the configured layout, theme, background, cover or previous page to the model. The generated page owns its theme, background and cover, overriding those settings when rendered. Page settings remain saved for automatic generation. Conversational adjustments use the current generated page.

Both modes open a large preview dialog with the actual configured input controls and initial result state. The toolbar offers **Regenerate automatically** and **Regenerate intelligently**. UNDO / REDO restores up to 20 preview versions; new changes clear redo history. Closing and reopening retains the current preview and conversation. Preview cannot submit analyses. Use the conversation beside the preview to request layout, color or wording changes; replies proposing changes show **Update now**. Only clicking it changes the preview and draft. Sending a chat message shows the waiting indicator on the send button without covering or reloading the left preview; current form values remain intact. Receiving a change proposal does not refresh the preview automatically. Answers without changes do not refresh the page. Undo, redo and regeneration invalidate older proposals. Generation never changes the Job, inputs, variable bindings, data scope or result contracts. Editing the configuration invalidates publication of the older preview; generate again before publishing.

Choose **Save and publish** to persist the exact previewed application. Existing revision checks still apply. The validated `presentation.page` specification is included in application packages, so export/import preserves the approved appearance. Automatically generated pages use `layout` (`split`, `stacked`, `wide`), `hero` (`banner`, `compact`, `centered`), `surface` (`soft`, `outlined`, `elevated`) and `density` (`comfortable`, `compact`). Intelligently generated pages use `composition`, an independent `palette` and `max_width` (640–1800 pixels). Both include six-digit hexadecimal `accent`, `heading` (80 characters) and `intro` (400 characters). Generated executable HTML, scripts and styles are not accepted. A model error leaves the draft and published application unchanged; automatic generation remains available without a model connection.

Generated pages may independently declare `theme`, `background` and `cover`; images may be null or local resources under `/assets/`. Generated pages may also declare `input_labels` (input path to label, up to 80 characters), `input_hints` (input path to help text, up to 240 characters) and `input_order` (a permutation of all top-level input names). Nested paths use dots. Only declared inputs may be referenced; names, widgets, bounds, variable bindings and result contracts remain unchanged. Preview conversations can propose changes to these presentation fields and layout; click **Update now** to apply them. **View preview** reopens the current page without generating again. After changing structural configuration, regenerate before publishing.

The preview conversation sidebar can be collapsed and expanded; collapsing gives the preview the full width. Package export is available from the application overview, outside the editor.

### Content-led page composition

`composition` is a presentation tree, independent of the automatic-generation templates. `grid`, `stack` and `panel` containers can nest freely. `text` and local `image` nodes provide explanation and visual context. The runtime supplies four `slot` components: `intro`, `inputs`, `progress` and `results`. Each must appear exactly once, in any position. Inputs retain real controls, upload/Item URI selection, variable bindings, submit/cancel behavior and validation; progress retains real status/errors; results retain charts and downloads. No analysis values are fabricated for the preview. Published pages and previews render the same tree. Narrow screens collapse grids to one column.

A scientific workbench can use a wide input surface beside a progress/result column:

```yaml
presentation:
  page:
    heading: 三天文台联合观测分析
    intro: 选择天区与观测质量，开展多波段交叉匹配与颜色分析。
    accent: '#6bbdff'
    max_width: 1480
    palette:
      background: '#101c30'
      surface: '#192a40'
      text: '#e1efff'
      muted: '#a5b8ce'
      border: '#344a62'
      accent: '#6bbdff'
    composition:
      type: grid
      columns: 12
      gap: 24
      children:
        - {type: slot, name: intro, span: 12}
        - type: panel
          span: 7
          children:
            - {type: slot, name: inputs, columns: 2}
        - type: stack
          span: 5
          children:
            - {type: slot, name: progress}
            - type: panel
              children:
                - {type: slot, name: results}
```

The model can choose a different hierarchy, ordering, proportions and palette for every application. `grid.columns` is 1–12 and a direct child's `span` must fit that grid. `stack` and `panel` arrange children vertically; their children do not set multi-column spans. Containers allow 1–20 children; a page permits at most 80 nodes and seven levels. Shared node fields are `gap`/`padding` (0–64 pixels), `radius` (0–40), six-digit `background`/`color`, and `align` (`start`, `center`, `end`). Panels may include `title` (80 characters) and `description` (400). Text allows `text` (600 characters), `size` (10–60) and `weight` (400–800). Images require a local `/assets/` resource and `alt`; `ratio` is 0.5–4. Input/result slots may select 1–3 `columns`; input slots may set `map_height` (240–640 pixels). Palette keys are `background`, `surface`, `text`, `muted`, `border` and `accent`.

The model returns the compact tree, rather than executable page code. The server rejects unknown components, duplicate or missing functional slots, external resources and invalid bounds. Intelligent generation uses low reasoning effort and a bounded response; conversations retain the current page and produce explicit proposals. The model never receives server credentials.

## Dataset and application ratings

The application service list, standalone App pages, dataset list and dataset detail pages offer 1–5 ratings, average scores and vote counts. Rating again from the same browser replaces its score without increasing the count. An HttpOnly Cookie distinguishes browsers without login; clearing it or using another browser creates a new rating source. Ratings are stored separately in `.state/ratings.json`, outside App definitions and DACP dataset metadata. Include that file in runtime-state backups.

`GET /api/ratings/app` and `GET /api/ratings/dataset` return aggregates and the current browser rating. `POST /api/ratings` accepts `kind` (`app`/`dataset`), an existing object `id`, and an integer `score` (1–5). Atomic replacement preserves ratings across service restarts.

Automatic generation includes a dedicated settings step: click **View preview** for an application without a generated page, or **Regenerate automatically** inside the preview, adjust theme, layout, hero, panels, spacing, background and cover, then click **Generate and preview**. Cancel discards these setting changes. Application information contains the name, description and tags. Intelligent generation designs the page directly without this settings step.

The editing toolbar contains only **Validate configuration**, **View preview** and **Finish editing**. View preview restores the last generated page from the current editing session or the saved application configuration. An application without a generated page opens automatic-generation settings. Automatic/intelligent regeneration and conversational adjustments are available inside the preview window.

## Application publication and deletion

Choose **Take offline** in the application overview to disable its public page and new analysis submissions and hide it from the homepage and application service list. Offline applications remain editable and exportable; **Publish online** restores service. Accepted analyses continue. Analysis history, result files and published datasets remain available.

**Delete** opens an in-page confirmation dialog and refuses deletion while analyses are running or queued. Deletion removes the application from management lists and disables it, retaining archived definitions, history and products. There is no UI undo and the identifier cannot be reused. Status persists across restarts in `.state/appbuilder/lifecycle.json`.

Management APIs: `POST /api/appbuilder/apps/<id>/status` accepts `{status: online|offline, revision: <current revision>}`; `POST /api/appbuilder/apps/<id>/delete` accepts `{revision: <current revision>}`. Both validate request origin and revision. Offline/deleted application pages and new submissions return HTTP 410; existing task records and result endpoints remain available.

Application information no longer exposes a data-context selector. Existing `data.scope` and manifest-backed defaults in application packages remain intact for execution.

### Analysis failures

The execution panel and each failed history entry show the saved failure reason and analysis record ID. A submission failure has no Union Job ID because execution has not started. Application Jobs return one stream through an explicit `client_sink@1.0` step. Use `item_source@1.0` for Item input and connect its selected view to downstream ports. Server logs contain full exception stacks; browser errors remain concise.

Union execution failures are shown in the progress area and saved in analysis history. The message includes the preparation/execution/commit phase, known step and operator, node identity, request ID and execution ID. A missing operator is identified explicitly. Complete exception stacks remain in node/Union logs; a cancelled result stream does not replace the recorded failure cause.

### Analysis records

The published App page contains the input form and the current run's progress and results. Its **Analysis records** link opens `/analyses/?app=<app-id>`. `/analyses/` groups runs by application and filters by application, execution state, and publication status; `/analyses/<app-id>/<run-id>` displays a single saved run using the shared CoNet layout. Robot record links use the same detail page.

Open **Execution topology** from an active run or its analysis record. The diagram shows Union, the operator repository and each participating execution node. Node cards show the configured location and change state as a subjob is received, its environment is prepared and its steps run. Blue dashed arrows show Union dispatch, purple dotted arrows show assigned operator distribution paths, and bright blue arrows show cross-node data and results returned to Union. Select a node or arrow label for step, timestamp and port details. A moving marker follows a link when successive samples show new payload bytes. Completed runs show final totals, and retries use the current attempt's counters. Operator paths display assigned versions and node-level preparation. Individual download bytes and cache hits are currently unreported. The status above the diagram highlights the current activity. The timeline tracks queueing, script parsing, input binding, the request for a physical plan, resource checks, subjob dispatch, node preparation, execution and saving results. The planning stage covers the request until Union acknowledges the Job. It includes the request round trip. Short activities may finish between status refreshes. A completed timeline still shows their order, with durations where timestamps were recorded.

During an active run, the execution view opens the saved Job YAML and reveals the physical plan DAG in place when Union returns a Job ID. Each stage opens in front of the previous windows. The two most recent windows remain layered behind it with their title bars visible. Select a rear title bar during replay to switch to that stage. The live status continues to update. The physical plan window shows reported scheduler figures such as evaluated candidates and estimated cross-node bytes. Separate counters compare acknowledged and ready nodes with the number expected for this attempt. The entire node card changes color as a node prepares, becomes ready, runs, completes or fails. Its acknowledgement and readiness badges stay visible alongside the reported running step. The preparation window lists reported execution units and runtimes. Windows slide and fade as they open, settle into the stack and close. Use **Play execution** (播放过程) on a finished run to revisit the script, available physical plan, node dispatch and readiness, recorded transfers, and outcome. The replay controls pause, step backward or forward, and return to the record. Replay uses the stored run record. Link animations illustrate the recorded byte counters, and each scene has its own playback duration.

The panel reads `GET /apps/<app-id>/api/jobs/<run-id>/progress` while it is open. Closing it stops visual updates. The backend continues running the Job.


Record pages show the saved application and inputs, timestamps, failure diagnostics, the Job DAG with substituted variables, processing descriptions, execution nodes, result previews and downloads, input retention/rerun actions, and dataset publication information. Result views use the saved run definition; application themes, backgrounds and generated page layouts are not applied. Offline applications retain readable run records. Refresh is manual on history pages; the App page continues to show live progress for its current submission.
