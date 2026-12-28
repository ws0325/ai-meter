<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>See who’s still working and how much quota you have left.</strong><br>
  Claude Code, Codex and Gemini in your Mac’s notch. When Tibo announces a reset, One Reset starts the countdown.
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg"><img src="docs/images/get-mac-en.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 · 1.8.3 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0">Mac 1.9.0 · Release notes</a></p>

<p align="center"><a href="#mac"><strong>Mac 1.9 · Pin your live sessions</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows live bar</a> &nbsp; · &nbsp; <a href="#install-and-update">Install and update</a></p>

<p align="center"><img src="docs/images/island-1.9-en.png" width="620" alt="Claude is streaming while Gemini thinks"></p>

<p align="center"><sub>Actual Mac views from 1.9, rendered with sample data. Times are illustrative.</sub></p>

## Mac

You asked Claude to review a change and Codex to run the tests. Back in your editor, **48 tok/s** tells you Claude is still writing. A green check means Codex is done. Click the notch to see time, tokens and quota for each task.

<p align="center"><img src="docs/images/sessions-1.9-en.png" width="680" alt="Live sessions in the island with streaming, thinking and completed tasks"></p>

**Keep your editor in focus and your agents in sight.** Pin the island and go back to typing. Pressing Esc in your editor leaves the panel open. In **Usage & cost**, you can also see when a model family from another vendor accounts for more than half a tool’s tokens.

Choose one or two favorites in **Settings → Dynamic Island**. Smart mix makes room for a tool that just started working. On a Mac without a notch, open the same panel from the menu bar.

**Which project is using tokens fastest?** Press **⌘3** for live sessions and the last minute of usage. Speed appears only when logs support it. Thinking is a status. Argus never displays or stores prompts or private reasoning.

## One Reset

**Waiting for Tibo to press the reset button? Skip the refresh loop on X.**

Press **⌘2** and turn on Codex announcements. When Tibo says limits will reset by 8 a.m. tomorrow, the sidebar, Overview and One Reset all count down in your time zone. Put spare quota to work on that last test run.

<p align="center"><img src="docs/images/reset-1.9-en.jpg" width="100%" alt="One Reset counting down to a public Codex deadline in local time"></p>

“By 8 a.m.” is a deadline. At zero, Argus distinguishes pending confirmation from a reported reset. When both times are available, you’ll see how early or late it was. No announcement means no guessed date. Check **Account** to verify your own limits.

**When will my five-hour window refresh?** Switch to **My quota** for reminders tied to your account. Each public feed is opt-in. Codex support includes an MCP client, with no plug-in to install. Queries carry no personal account or usage data.

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## What did your subscription buy this month?

<p align="center"><img src="docs/images/dashboard-1.9-en.jpg" width="100%" alt="The new Mac dashboard showing account limits, trends and spending"></p>

Search for a model in **Overview (⌘1)**. The totals, chart and table update together. In this example, 958 requests would cost about **¥665.35** at API rates. Actual spending was **¥284.80**. Argus keeps those amounts separate so the estimate never lands on your bill.

Open **Spending (⌘4)**. If a $20 subscription covered usage worth $60 at API rates on that platform during the same billing cycle, you’ll see **3×**. Pay-as-you-go charges stay out of that calculation. Under **Pricing**, review missing rates and older quotes. Your own prices always take precedence.

### Look back over 53 weeks

Hover over a day in **Activity** for its token count, estimated cost and top tool. Select **Create share card** for this week, this month or the past 30 days. The image is drawn on your Mac, leaves out account and project names and hides money by default.

<p align="center"><img src="docs/images/history-1.9-en.jpg" width="100%" alt="Usage details by model and a weekly activity grid in Overview"></p>

## Start on a Mac. Run the tests on Windows. Count the work once.

Press **⌘6** on Mac and choose **Data → Sync** or open **Data & settings → Device sync** on Windows. Choose the same private OneDrive, iCloud Drive or Google Drive folder on each computer. Prefer GitHub? Each device can use a different account through the [GitHub CLI](https://cli.github.com/). Give both accounts read and write access to the same dedicated, initialized private repository. There’s no server to run.

**Importing your entire history every month?** Argus skips identical records. If you confirm a correction for the same stable request ID, Argus replaces the token counts and recalculates the API equivalent using rates for the original request date. Your payments stay as you entered them.

**OneDrive keeps the daily transfer small.** Update all devices to 1.5.5 or later. Argus groups older records into archives and sends new usage in a small rolling file. In our test, 23,085 records fit in two files.

## Windows

While a tool is active, a small panel appears in the **bottom left, just above the taskbar**. Hover for limits and reset times. Click for seven days of tokens or requests. Sessions are grouped by tool, with up to two tools visible. The panel disappears when idle. Turn it off under **Live bar** in the sidebar.

## Yesterday’s usage is there on day one

On first launch, Argus shows which tools it found on your Mac. Connect an account and pick what goes on each side of the notch, or skip ahead and set it up later.

<p align="center"><img src="docs/images/welcome-1.9-en.jpg" width="720" alt="First launch on Mac showing tools and local record counts"></p>

1. **Open your dashboard.** On Mac, drag Argus from the DMG to Applications. On Windows, run the EXE and choose a drive and folder. The dashboard opens in its own window. Click the tray icon to bring it back.
2. **Look back.** A new profile scans [supported local logs](docs/PLATFORMS.md) for Claude Code, Codex including archived sessions, OpenCode, Gemini CLI, Qwen Code, Kimi Code and ZCode. You can explore local usage without signing in.
3. Open **Account** with **⌘5** on Mac or **Quotas & resets** on Windows. Follow the prompts to verify your official client. On Mac, **⌘F** finds any feature.

**Using the desktop apps?** Argus for Windows finds local Codex and Claude Code usage logs. In Quotas & resets, scan again to see local tracking and account verification separately. Counting tokens requires no separate CLI installation.

**Using Gemini?** Sign in to Google’s [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) and open **Mac Account / Windows Quotas & resets → Gemini · Antigravity** for your five-hour and weekly limits. Token history from the older Gemini CLI is counted separately. On Mac, Argus also tries to detect your plan. If it can’t, choose one in **Account**. Choosing a plan does not create a bill.

## Install and update

| Download | In-app update |
| --- | --- |
| [Mac 1.9.0 · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg) | macOS 14 or later. You can update the Universal build directly from the menu bar. |
| [Windows 1.8.3 · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe) | Intel or AMD x64. Choose **Update now** (**Download update** on older versions) in the lower right, then **Restart now**. |

**Using 1.5.0 or earlier?** Quit Argus and install the current version manually once. Future updates will appear in the app.

**Installed Universal or x86 on a Windows x64 PC?** The old updater looks for its original installer name. Quit Argus and run the [x64 installer](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe) once in the same folder. Keep your ledger and settings. Future updates will appear in the app.

For Intel Macs, Windows ARM64 or 32-bit Windows, [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) is the last supported release.

In-app updates verify signed metadata. The Mac app is ad hoc signed and has not been notarized by Apple. The Windows installer has no Authenticode signature. Use the SHA-256 checksums below to verify manual downloads.

[Mac SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/SHA256SUMS-1.9.0.txt) · [Windows SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/SHA256SUMS-1.8.3.txt) · [Release notes](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0) · [Changelog (中文)](CHANGELOG.md)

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

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) © 2026 ws0325 · [Notch interaction credit](mac/CodexIsland-MIT.txt) · [Third-party notices](docs/THIRD_PARTY.md)
