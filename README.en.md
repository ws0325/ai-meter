<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>See what’s left before your limits reset.</strong><br>
  Watch Claude Code and Codex on either side of your Mac’s notch. Pick up on Windows and see combined token counts and API value across both machines.
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg"><img src="docs/images/get-mac-en.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0">v1.7.0 · Release notes</a></p>

<p align="center"><a href="#mac"><strong>New in 1.7 · Smart mix on Mac</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows live bar</a> &nbsp; · &nbsp; <a href="#install-and-update">Install and update</a></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-en.webp">
  <img src="docs/images/notch-en.jpg" alt="Argus on a Mac. Hover for quota and reset times, click to open, then switch charts." width="100%">
</picture>
<p align="center"><sub>The demos use sample data and an illustrated Mac. Some images show 1.6. The dashboard now uses a dark theme.</sub></p>

**Upgrading from 1.6.0?** On Mac, right-click Argus in the menu bar and choose **Check for Updates…** On Windows x64, update in the dashboard. If you installed Universal or x86, [switch to x64 once](#install-and-update).

## Mac

With **Smart mix**, Claude Code and Codex can sit beside the notch when idle. Give Gemini a task and it takes a spot while it works. When the task ends, a checkmark stays up for eight seconds, then fades to Standby. Read the diff and run your tests without the panel popping in and out between turns.

**Which agent gets the next refactor?**

Codex has used **86%** of its five-hour allowance. The reset is **2 hours and 24 minutes** away. Claude Code is at **46%**. You can see all three numbers without leaving your editor.

![Hovering over the notch reveals how much each tool has used and the time to its next reset.](docs/images/hover-en.png)

Click the notch and switch from **Used** to **Left**. Now you’re looking at **14%** and **54%**. Press **C** to cycle through the charts. The line chart shows how quickly you’ve been using your quota since you opened Argus.

- **Choose your tools.** Press **⌘6** to open **Island & menu bar**. Pick one or two favorites from seven tools. **Smart mix** makes room for running tasks. Choose **Pinned only** to keep your favorites in place or **Live only** to hide the island when idle.
- **Follow one turn at a time.** The panel always opens on **Quota**. Click a status beside a tool to open **Live Sessions**. See elapsed time, tokens and, when available, output speed in tok/s. Speed stays hidden during thinking. Completed turns stay visible for up to six minutes. Click × in Standby to dismiss one.
- **No notch?** Click the menu bar icon. Use **← →** to switch between **Quota**, **Usage & cost** and **Live Sessions**. Compare tokens and API value for today, this week and this month under **Usage & cost**. Press **Esc** to close.

## One Reset

**Run that review tonight or leave it for tomorrow?**

You have 40% of your Codex quota left. One Reset shows that a reset is due **by 8 a.m.** If the announcement applies to your account, you can review the riskiest changes tonight and save tomorrow’s quota for the refactor.

<p align="center"><img src="docs/images/one-reset-en.png" width="650" alt="Codex example with a previous reset and the announced deadline for the next one"></p>

Open **One Reset** from **Quotas & resets**. On Mac, you can also click **One Reset** at the top right of the dashboard. Alerts for Codex, Claude and Gemini are off by default. Enable the ones you want and open the original posts right from the panel. No MCP setup or API key required.

**Previous** shows the last reset. **Next** shows an announced time, a deadline such as “by 8 a.m.” or **Not announced**. Open **Quotas & resets** to see whether your own quota has refreshed.

<details>
<summary><strong>See the Claude and Gemini panels</strong></summary>

<p align="center">
  <img src="docs/images/one-reset-claude-en.png" width="48%" alt="Claude example with a separate reset credit status">
  <img src="docs/images/one-reset-gemini-en.png" width="48%" alt="Gemini example with no announced reset time">
</p>

Claude credits that need manual activation appear separately. Gemini tracks public Antigravity notices. Argus checks each source independently, keeps alert settings on this device and sends no account details or usage records to these sites.

</details>

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## Windows

While a tool is active, a small panel appears in the **bottom left, just above the taskbar**. Hover for limits and reset times. Click for seven days of tokens or requests. Sessions are grouped by tool, with up to two tools visible. The panel disappears when idle. Turn it off under **Live bar** in the sidebar.

<p align="center"><img src="docs/images/live-1.6-en.png" width="360" alt="Expanded Windows live panel with sample limits and a seven-day chart"></p>

## What did the work cost?

Open the dashboard on Mac and choose **Last 14 days**. Check the quota for each tool at the top, then follow the trends to see when usage spiked.

![Native Mac dashboard with sample Claude Code and Codex limits, trends and spending](docs/images/dashboard-1.7-en.png)

In this example, Claude Code and Codex handled **958 requests** and used **63.78 million tokens**. The amounts below are in Chinese yuan.

| Amount | What it means |
| --- | --- |
| **¥284.80** actual spend | Payments recorded for this period. |
| **¥700.10** API equivalent | The same usage priced at each model’s input, output and cache rates. |

On a $20 monthly plan, record your subscription payment once. The API estimate stays separate. Break down usage by project or model to find the refactor behind a spike. Record subscriptions and payments or set a monthly project budget in **Costs & budgets**.

## Start on a Mac. Run the tests on Windows. Count the work once.

In **Data & settings → Device sync**, choose the same private OneDrive, iCloud Drive or Google Drive folder on each computer. Prefer GitHub? Each device can use a different account through the [GitHub CLI](https://cli.github.com/). Give both accounts read and write access to the same dedicated, initialized private repository. There’s no server to run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-en-dark.png">
  <img src="docs/images/sync-en.png" alt="Device sync shows what the Mac and Windows PC contributed to the total." width="100%">
</picture>

Over the full history, this Mac contributed **336 records** and the Windows PC added **84**. Together they account for **45.99 million tokens**.

**Importing your entire history every month?** Argus skips identical records. If you confirm a correction for the same stable request ID, Argus replaces the token counts and recalculates the API equivalent using rates for the original request date. Your payments stay as you entered them.

**OneDrive keeps the daily transfer small.** Update all devices to 1.5.5 or later. Argus groups older records into archives and sends new usage in a small rolling file. In our test, 23,085 records fit in two files.

## Yesterday’s usage is there on day one

1. **Open your dashboard.** On Mac, drag Argus from the DMG to Applications. On Windows, run the EXE and choose a drive and folder. The dashboard opens in its own window. Click the tray icon to bring it back.
2. **Look back.** A new profile scans [supported local logs](docs/PLATFORMS.md) for Claude Code, Codex including archived sessions, OpenCode, Gemini CLI, Qwen Code, Kimi Code and ZCode. You can explore local usage without signing in.
3. **Connect for live limits.** In **Quotas & resets**, sign in through the official client and choose **Connect & check**. On Mac, **⌘F** jumps to features like budgets, exchange rates and sync.

**Using the desktop apps?** Argus for Windows finds local Codex and Claude Code usage logs. In Quotas & resets, scan again to see local tracking and account verification separately. Counting tokens requires no separate CLI installation.

**Using Gemini?** Sign in to Google’s [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) and open **Quotas & resets → Gemini · Antigravity** for your five-hour and weekly limits. Token history from the older Gemini CLI is counted separately.

## Install and update

| Download | Update from 1.6.0 |
| --- | --- |
| [Mac · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg) | macOS 14 or later. You can update the Universal build directly from the menu bar. |
| [Windows · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe) | Intel or AMD x64. Choose **Download update**, then **Restart now** in the dashboard. |

**Using 1.5.0 or earlier?** Quit Argus and install the current version manually once. Future updates will appear in the app.

**Installed Universal or x86 on a Windows x64 PC?** The old updater looks for its original installer name. Quit Argus and run the [x64 installer](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe) once in the same folder. Keep your ledger and settings. Future updates will appear in the app.

For Intel Macs, Windows ARM64 or 32-bit Windows, [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) is the last supported release.

In-app updates verify signed metadata. The Mac app is ad hoc signed and has not been notarized by Apple. The Windows installer has no Authenticode signature. Use the SHA-256 checksums below to verify manual downloads.

[SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/SHA256SUMS-1.7.0.txt) · [Release notes](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0) · [Changelog (中文)](CHANGELOG.md)

<details>
<summary><strong>What syncs? What about cloud sessions?</strong></summary>

By default your data stays on your computer. Optional sync exchanges usage metadata such as timestamps, tools, models, token counts and identifiers for deduplication. Conversations, code, credentials, project names, bills and account quotas stay out of sync files. Files are compressed without extra encryption. Choose a private location. Repository collaborators can read the data, and Git history remains after you disconnect.

Argus infers activity from local logs, so a long gap between writes can make a task appear finished early. For Antigravity, Argus checks only file times and sizes. These reveal neither token counts nor output speed. Claude cloud sessions can count against your account quota. To include their tokens, [export records that contain usage](docs/claude-export.en.txt) and import them into Argus. A quota percentage or context meter can’t tell you how many tokens are missing.

</details>

<details>
<summary><strong>What does it take to keep Argus running?</strong></summary>

**1.6.0 development build at idle** averaged **0.0416% CPU**, **59.61 MiB** of memory and **0.737 mW** of CPU power. This two-minute run on an M1 Pro used 1,000 synthetic logs with the dashboard closed and account checks, sync and reset alerts off. Power covers only the CPU use of the test processes.

**Argus AI Usage 1.5.0** · We measured six minutes of menu bar idle time and three minutes with the dashboard open while coding on an Apple M1 Pro with 32 GB of memory running macOS 27.2.1.

| Average | Idle | Dashboard |
| --- | ---: | ---: |
| CPU | 0.057% | 0.826% |
| Memory | 55.8 MiB | 257.65 MiB |
| CPU power | 0.515 mW | 3.769 mW |

The idle run used 1,000 synthetic logs with account checks and sync disabled. The dashboard run used a real usage history. 100% CPU represents one logical core. Power covers the app processes’ CPU use only. [Method and full results](docs/PERFORMANCE.md)

</details>

<details>
<summary><strong>Build from source</strong></summary>

Use Node.js 24.24. Run `npm ci`, `npm run check`, then `npm test`. On Mac, install Xcode Command Line Tools and run `npm run mac`. On Windows, install Go and NSIS and run `npm run windows`. [Architecture and tests, in Chinese](docs/ARCHITECTURE.md)

</details>

[Full guide in Chinese](docs/GUIDE.zh-CN.md) · [Supported tools and formats](docs/PLATFORMS.md) · [Report an issue or suggest a feature](https://github.com/ws0325/argus-ai-usage/issues)

[MIT License](LICENSE) © 2026 ws0325 · [Notch interaction credit](mac/CodexIsland-MIT.txt) · [Third-party notices](docs/THIRD_PARTY.md)
