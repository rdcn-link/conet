# CoNet administration

[中文](admin_zh.md)

Use **Administrator** in the main navigation or open `/admin/`, then enter the administrator Token. The administration page links to the application development and product processing robots. Both robots share the same session. Public applications, the catalog and published data products are accessible to visitors.

## Token configuration

On startup, CoNet reads `.state/admin-token`. If the file is missing, CoNet generates a cryptographically random Token and writes it with permission `0600`. Restarting CoNet with the same file preserves the Token. The Token is never included in the login response or server startup output.

```yaml
admin:
  token_file: .state/admin-token
  secure_cookie: false
```

`token_file` accepts an absolute path or a path relative to the CoNet project root. A supplied Token must contain 32–256 visible ASCII characters with no whitespace. Keep the file readable only by the CoNet service account, using permissions `0600` or `0400`. To rotate the Token, replace the file and restart CoNet. This revokes existing administrator sessions.

For an HTTPS deployment, set `admin.secure_cookie: true` and preserve the public `Host` header when proxying requests. The session uses an `HttpOnly`, `SameSite=Strict` cookie with a seven-day lifetime. Administrator activity renews it at most once a day. The server stores session digests in `.state/admin-sessions.json` with permission `0600`, so a web restart preserves active sessions. Signing out revokes that browser's session immediately. Use the same CoNet hostname in the browser to reuse its cookie.

## HTTP session

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/admin/session` | Read the current session's `authenticated` status |
| POST | `/api/admin/session` | Send `{"token":"…"}` as JSON and retain the session cookie from the response |
| POST | `/api/admin/logout` | Send `{}` as JSON with the session cookie to revoke it |

Robot APIs require the session cookie. They return `401` when the session is missing or expired.
