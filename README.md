[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Argus AI Usage

**See which coding tools are active, how much quota is left and when it resets.** Argus lives in the Mac menu bar, with an optional shared usage history across Macs and Windows PCs.

![Argus 1.5 preview on a Mac, showing the live quota panel](docs/images/notch-en.jpg)

*1.5.0 preview. The Mac scene is generated. The interface uses the actual components with sample data.*

## Downloads

**Stable · AI Meter 1.4.1** is the last published release under the original name. The Mac notch, four-language tour and private GitHub sync shown here are in the **Argus 1.5.0 preview**. The downloads below still use the 1.4.1 interface.

| Computer | Download |
| --- | --- |
| **macOS 14+** | [Universal DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.zip) |
| Apple Silicon · M1, M2, M3, M4… | [arm64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-arm64.zip) |
| Intel Mac | [x64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-x64.zip) |
| Windows | [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x86.exe) |

[Release notes](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1) · [SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/SHA256SUMS-1.4.1.txt)

Mac builds are ad hoc signed and have no Apple notarization. Windows installers are unsigned. Check the published SHA-256 before opening a download.

## While you code

![A hover preview with two active tools](docs/images/hover-en.png)

- **One tool, one spot.** Multiple Codex sessions count as one. With three or more tools active, the two with the most tokens today take the left and right sides. The overlay hides when activity stops. Recent local log entries drive this view, so silent, long-running jobs may disappear.
- **Hover to peek, click to expand.** Switch between quota, tokens and API equivalent with the arrow keys. On the quota page, press **C** or ⌘-click the chart for a bar, a ring, a grid, ticks or a trend based on samples collected since launch. Press **Esc** to close.
- **No notch needed.** Option-click the menu bar icon, or press ⌥⌘I while Argus is in front.

## What the numbers mean

![Usage overview with token history, costs and account limits](docs/images/usage-en.png)

**Six sections keep the sidebar short.** Open Overview for live activity, Usage Analysis for models and project budgets, or Cost for subscriptions and billing. Sign in under Accounts & limits. Data management handles imports, backup and sync. Settings covers appearance, language and alerts. Press **⌘F** on Mac to jump straight to a feature such as budgets, FX rates or GitHub.

| Question | Where to look |
| --- | --- |
| When can I use my allocation again? | **Accounts & limits** shows used or remaining quota and reset times reported by Claude Code and Codex. Connect through their official clients. Orca is optional. |
| How much work did I do? | **Tokens** counts the usage found in logs and imports. Filter by model, project or device. Exact repeats are skipped. A corrected import with the same stable request ID replaces the counts and updates pricing. |
| What would the API have cost? | **API equivalent** applies model rates to recorded token categories, including caching where supported. Missing prices reduce pricing coverage. A subscription payment stays in the separate spending ledger. |

A context meter, quota percentage or five-hour window cannot recover missing cloud token counts. Use an export containing usage when available. [Supported tools and formats](docs/PLATFORMS.md) · [Cloud export instructions](docs/claude-export.en.txt)

## Set up once

1. On a fresh desktop profile, Argus scans supported local history, including archived Codex sessions. No account is required to view local usage. Return to **Settings → General → Quick tour** at any time. Choose English, 简体中文, 日本語 or 한국어.
2. For verified quotas, sign in using the official Claude Code or Codex client, then select **Accounts & limits → Connect & check**. You can leave both disconnected.
3. **Optional device sync** is off by default. In **Data management → Device sync**, choose the same private OneDrive, iCloud Drive, Google Drive or custom folder on every machine. Or sign in with [GitHub CLI](https://cli.github.com/) and give each account write access to a dedicated, initialized private repository. No Argus server to run.

Sync sends timestamps, model and tool names, token counts and pseudonymous identifiers. Conversation text, code, credentials, project names, bills and quotas stay out of sync files. Files are compressed without additional encryption. Repository collaborators can read them and Git history remains after disconnecting. Keep your live database out of sync folders.

## Measured on a Mac

Averages on an Apple M1 Pro with 32 GB running macOS 27.2.1. Each idle run used the same 1,000 synthetic logs for six minutes with account checks and sync off. The third row is a separate three-minute sample of the installed 1.5.0 preview with a real local ledger and coding activity.

| State | CPU | Memory | CPU power |
| --- | ---: | ---: | ---: |
| Idle menu bar, before | 0.159% | 61.2 MiB | 1.981 mW |
| Idle menu bar, after | 0.057% | 55.8 MiB | 0.515 mW |
| Dashboard open, build 13 | 0.826% | 257.65 MiB | 3.769 mW |

100% CPU means one logical core. Totals include the local service and any WebKit helpers. Power is based on [macOS CPU energy counters](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md). It excludes display and GPU power and cannot predict battery life. Large imports, account checks and unsaved drafts can increase resource use. [Method and measurements](docs/PERFORMANCE.md)

## Build and contribute

Use Node.js 24.24, then run `npm ci`, `npm run check` and `npm test`. Build on macOS with Xcode command line tools and `npm run mac`. Windows installers require Go and NSIS with `npm run windows`. Quit the previous version before switching applications. Existing ledgers are recognized in place.

[Build and usage guide (中文)](docs/GUIDE.zh-CN.md) · [Architecture and tests](docs/ARCHITECTURE.md) · [Report a bug](https://github.com/ws0325/argus-ai-usage/issues)

[MIT](LICENSE) © 2026 ws0325. The Mac interaction draws inspiration from [CodexIsland](https://github.com/ericjypark/codex-island). Argus implements its own panels, charts and usage service. [Reference license](mac/CodexIsland-MIT.txt) · [Third-party notices](docs/THIRD_PARTY.md)
