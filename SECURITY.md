# Security Policy

DevHub is an Electron desktop application that stores your data locally. We take security reports seriously and appreciate responsible disclosure.

## Supported versions

DevHub is pre-1.0 and ships from `main`. Only the **latest released version** receives security fixes.

| Version | Supported |
| ------- | --------- |
| latest (`main`) | ✅ |
| older builds | ❌ |

## Reporting a vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

Instead, report them privately using **GitHub's private vulnerability reporting**:

1. Go to the repository's **Security** tab.
2. Click **Report a vulnerability**.
3. Provide a clear description, the affected version, reproduction steps, and the impact you observed.

If private reporting is unavailable to you, contact the maintainers privately rather than opening a public issue. <!-- TODO before publishing: add a fallback contact (e.g. a dedicated email) here. -->

### What to expect

- We will acknowledge your report on a best-effort basis.
- We will investigate and, if confirmed, work on a fix and a coordinated disclosure.
- Please give us a reasonable amount of time to address the issue before any public disclosure.

### Scope notes

DevHub runs locally and has no backend service. Relevant areas include (but are not limited to) the Electron main/preload boundary, IPC handlers, file/shell operations, and handling of imported backup data. Issues that require an attacker to already have full control of the user's machine or to hand-edit the local database are generally considered out of scope, but may still be worth reporting.
