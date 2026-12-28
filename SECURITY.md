# Security Policy

## Supported versions

Only the latest release receives security fixes.

| Version | Supported |
| --- | --- |
| 0.1.0 | Yes |
| < 0.1.0 | No |

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Use
[GitHub private vulnerability reporting](https://github.com/logismikolabs/contractcheck/security/advisories/new),
or email logismikolabs@gmail.com if you cannot use GitHub reporting.
You get an acknowledgement, and fixes are coordinated before any
public disclosure.

## Scope notes

`contractcheck` drives a local browser through URLs you pass and records
network traffic, which can include cookies, request headers, and request
and response bodies. It writes that traffic, plus reports, to the paths
you choose. Reports are welcome for issues such as credentials leaking
into reports or logs beyond what the traffic file itself contains; unsafe
parsing of malicious HAR or OpenAPI documents; and crashes or hangs
triggered by hostile specs or bodies.

Out of scope: vulnerabilities in Chromium or Playwright themselves, and
sensitive data you chose to record and commit.
