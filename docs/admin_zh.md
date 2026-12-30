# CoNet 管理员

[English](admin.md)

点击主导航的**管理员**或打开 `/admin/`，输入管理员 Token。管理页提供应用开发机器人和产品加工机器人的入口，两个机器人共用同一个会话。访客可以访问公开应用、数据目录及已发布的数据产品。

## Token 配置

CoNet 启动时读取 `.state/admin-token`。文件不存在时，CoNet 会生成一个密码学随机 Token，并以 `0600` 权限写入文件。使用同一个文件重启后，Token 保持有效。登录响应和服务启动输出均不包含 Token。

```yaml
admin:
  token_file: .state/admin-token
  secure_cookie: false
```

`token_file` 可使用绝对路径，也可使用相对于 CoNet 项目根目录的路径。预置的 Token 须包含 32 至 256 个可见 ASCII 字符，且不含空白。将文件权限设为 `0600` 或 `0400`，仅允许 CoNet 服务账号读取。轮换 Token 时，替换文件并重启 CoNet，已有管理员会话随即失效。

通过 HTTPS 部署时，设置 `admin.secure_cookie: true`，并在反向代理中保留对外的 `Host` 请求头。会话使用 `HttpOnly`、`SameSite=Strict` Cookie，有效期为 7 天。访问管理功能时会自动续期，每天最多续期一次。服务端以 `0600` 权限将会话摘要存入 `.state/admin-sessions.json`，Web 服务重启后仍可继续使用有效会话。退出登录会立即撤销当前浏览器的会话。请用同一个 CoNet 主机名访问，以复用浏览器的 Cookie。

## HTTP 会话

| 方法 | 地址 | 用途 |
| --- | --- | --- |
| GET | `/api/admin/session` | 查询当前会话的 `authenticated` 登录状态 |
| POST | `/api/admin/session` | 以 JSON 提交 `{"token":"…"}`，并保留响应中的会话 Cookie |
| POST | `/api/admin/logout` | 携带会话 Cookie 以 JSON 提交 `{}`，撤销会话 |

机器人 API 需要会话 Cookie。会话缺失或已过期时返回 `401`。
