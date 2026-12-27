<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>Claude Code and Codex, one on each side of your Mac’s notch.</strong><br>
  Glance up for limits and reset times. See what you used across your Mac and Windows PC in one place.
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.dmg"><img src="docs/images/get-mac-en.svg" width="151" height="42" alt="Download the universal Mac DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-Universal.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Download the universal Windows installer"></a>
</p>

<p align="center">macOS 14+ · Apple silicon &amp; Intel · <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6">1.5.6 · Downloads &amp; release notes</a> · <a href="CHANGELOG.md">Changelog (中文)</a></p>

<p align="center"><em>Downloads are for the stable 1.5.6 release. This preview of 1.6.0 includes One Reset, Gemini limits and the Windows live bar.</em></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-en.webp">
  <img src="docs/images/notch-en.jpg" alt="Argus on a Mac. Hover for quota and reset times, click to open, then switch charts." width="100%">
</picture>

## Which agent gets the next refactor?

Codex has used **86%** of its five-hour allowance. The reset is **2 hours and 24 minutes** away. Claude Code is at **46%**. You can see all three numbers without leaving your editor.

![Hovering over the notch reveals how much each tool has used and the time to its next reset.](docs/images/hover-en.png)

Click the notch and switch from **Used** to **Left**. Now you’re looking at **14%** and **54%**. Press **C** to cycle through the charts. The line chart shows how quickly you’ve been using your quota since you opened Argus.

- **One spot per tool.** Three Codex sessions share a spot. If more than two tools are active, the two with the highest token counts today get the space. The panel slips away when things go quiet.
- **Reset times come from your account.** Argus checks the official Claude Code and Codex clients for usage windows and reset times.
- **No notch?** Click the menu bar icon to open the same panel. Click again or press **Esc** to close it. Use **← →** to switch between quotas, tokens and API value. Right-click for model details and settings.

## One Reset · Is there time for one more review?

Suppose Codex announces a reset by 8 a.m. and you have 40% left. You could review the riskiest changes tonight and save tomorrow’s quota for the refactor.

<p align="center"><img src="docs/images/one-reset-en.png" width="680" alt="One Reset showing an earlier reset and the announced deadline for the next one"></p>

Right-click Argus in the Mac menu bar or Windows system tray and choose **One Reset**. Turn on alerts for Codex, Claude or Gemini individually. All three start off. **Previous** shows the last reset. **Next** shows a published time or **Not announced**. Claude reset credits that require manual activation appear separately.

An announcement may cover only some accounts. Open **Accounts & limits** to check your remaining quota and reset times. For Gemini, Argus reads five-hour and weekly limits from Google’s [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/).

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## What did the work cost?

Open the SwiftUI dashboard on Mac and choose **Last 14 days**. Check the quota for each tool at the top, then follow the trends to see when usage spiked.

![Native Mac dashboard with sample Claude Code and Codex limits, trends and spending](docs/images/dashboard-1.6-en.png)

In this example, Claude Code and Codex handled **958 requests** and used **63.78 million tokens**. The amounts below are in Chinese yuan.

| Amount | What it means |
| --- | --- |
| **¥284.80** actual spend | Payments recorded for this period. |
| **¥700.10** API equivalent | The same usage priced at each model’s input, output and cache rates. |

On a $20 monthly plan, record your subscription payment once. The API estimate stays separate. Break down usage by project or model to find the refactor behind a spike.

### A glance above the Windows taskbar

While a tool is active, a small panel appears in the **bottom left, just above the taskbar**. Hover for limits and reset times. Click for seven days of tokens or requests. Sessions are grouped by tool, with up to two tools visible. The panel disappears when idle. Turn it off in **Settings → General**.

<p align="center"><img src="docs/images/live-1.6-en.png" width="360" alt="Expanded Windows live panel with sample limits and a seven-day chart"></p>

## Start on a Mac. Run the tests on Windows. Count the work once.

In **Data management → Device sync**, choose the same private OneDrive, iCloud Drive or Google Drive folder on each computer. Prefer GitHub? Each device can use a different account through the [GitHub CLI](https://cli.github.com/). Give both accounts read and write access to the same dedicated, initialized private repository. There’s no server to run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-en-dark.png">
  <img src="docs/images/sync-en.png" alt="Device sync shows what the Mac and Windows PC contributed to the total." width="100%">
</picture>

Over the full history, this Mac contributed **336 records** and the Windows PC added **84**. Together they account for **45.99 million tokens**.

**Importing your entire history every month?** Argus skips identical records. If you confirm a correction for the same stable request ID, Argus replaces the token counts and recalculates the API equivalent using rates for the original request date. Your payments stay as you entered them.

## Yesterday’s usage is there on day one

1. **Open your dashboard.** On Mac, drag Argus from the DMG to Applications. On Windows, run the EXE and choose a drive and folder. The dashboard opens in its own window. Click the tray icon to bring it back.
2. **Look back.** A new profile scans [supported local logs](docs/PLATFORMS.md) for Claude Code, Codex including archived sessions, OpenCode, Gemini CLI, Qwen Code, Kimi Code and ZCode. You can explore local usage without signing in.
3. **Connect for live limits.** In **Accounts & limits**, sign in through the official client and choose **Connect & check**. On Mac, **⌘F** jumps to features like budgets, exchange rates and sync.

**Using the desktop apps?** Argus for Windows finds local Codex and Claude Code usage logs. In Accounts & Limits, scan again to see local tracking and account verification separately. Counting tokens requires no separate CLI installation.

**Update from the dashboard.** Starting with Windows 1.5.4, Argus tells you when an update is ready to download. Keep working while it downloads, then choose **Restart now** after verification. On Mac, check for updates in the menu bar.

**OneDrive keeps the daily transfer small.** Update all devices to 1.5.5 or later. Argus groups older records into archives and sends new usage in a small rolling file. In our test, 23,085 records fit in two files.

<details>
<summary><strong>Downloads, requirements and checksums</strong></summary>

- **macOS 14 or later** · [DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.zip) · [Apple silicon ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-arm64.zip) · [Intel ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-x64.zip)
- **Windows** · [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-x86.exe)
- [1.5.6 release notes](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) · [SHA-256 checksums](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/SHA256SUMS-1.5.6.txt)

Unsure which build to use? Pick the Mac DMG or Windows Universal EXE. The Mac app is ad hoc signed and hasn’t been notarized by Apple. The Windows installers are unsigned. Check the digest before opening your download.

</details>

<details>
<summary><strong>What syncs? What about cloud sessions?</strong></summary>

By default your data stays on your computer. Optional sync exchanges usage metadata such as timestamps, tools, models, token counts and identifiers for deduplication. Conversations, code, credentials, project names, bills and account quotas stay out of sync files. Files are compressed without extra encryption. Choose a private location. Repository collaborators can read the data, and Git history remains after you disconnect.

The notch follows recent local log activity. A long pause between writes may hide a running tool. Claude cloud sessions can count against your account quota. To include their tokens, [export records that contain usage](docs/claude-export.en.txt) and import them into Argus. A quota percentage or context meter can’t tell you how many tokens are missing.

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

*The demo uses native Argus views with sample data in an illustrated Mac setting.*

[MIT License](LICENSE) © 2026 ws0325 · [Notch interaction credit](mac/CodexIsland-MIT.txt) · [Third-party notices](docs/THIRD_PARTY.md)
