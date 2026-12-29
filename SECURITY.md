# Security Policy

## Trust Boundary

FlexiGrid handles client-side presentation, formatting, and initial input validation. The host application and backend server remain the sole authority for authentication, row/field authorization, optimistic version checks, business rules, and audit logging. Modifying DOM attributes in the browser cannot grant write permissions.

## Built-in Safeguards

| Threat | Control Implemented |
|---|---|
| Active content / XSS in data | All cell values, headers, banners, and conflict comparisons render exclusively via `textContent` or `.value`. No `innerHTML` or raw HTML editors are used for user data. |
| Prototype pollution & unsafe paths | Column fields are restricted to flat own-property identifiers. `__proto__`, `prototype`, `constructor`, and nested paths are rejected before DOM mount. |
| Dynamic code execution in formulas | The formula engine uses a dedicated recursive-descent parser with a fixed operator/function allowlist (`ROUND`, `MIN`, `MAX`, `ABS`, `IF`), static cycle detection, and a 200-step evaluation cap. `eval` and `new Function` are never used. |
| CSV / Spreadsheet formula injection | Untrusted text values beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` during CSV export. |
| Concurrent overwrite | Remote updates require explicit row `version` checks and never auto-retry failed `PATCH` requests. |
| Data leakage | Grid internals do not persist rows, drafts, or credentials to `localStorage`, `sessionStorage`, or console logs. |

## Server-Side Requirements

When integrating with a backend (see `examples/laravel/`):
- Always scope queries and mutations by tenant/organization and user policy before counting totals or returning conflict payloads.
- Validate both field names (against a strict allowlist) and typed values on the server.
- Perform version checks and increments inside an atomic database transaction.
- Preserve CSRF protection for cookie-authenticated sessions.

## Reporting a Vulnerability

If you discover a security issue, please report it privately to the repository maintainer with a minimal reproduction using synthetic data. Do not include production credentials, tokens, or real user data in public issues.
