<p align="center"><a href="README.md">简体中文</a> &nbsp;·&nbsp; <strong>English</strong> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a> &nbsp;·&nbsp; <a href="README.ko.md">한국어</a></p>

<h1 align="center">
  <img src="public/mark.svg" width="84" height="84" alt=""><br>
  QuotaWink
</h1>

<p align="center"><strong>Your AI quotas at a glance</strong></p>

<p align="center">See what Claude Code, Codex and Gemini are doing, how much quota is left and when it resets. All in your Mac’s notch.</p>

<p align="center"><a href="https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg"><img src="docs/images/get-mac-en.svg" width="192" height="44" alt="Download for Mac"></a></p>

<p align="center"><sub>macOS 14+ · Apple silicon</sub><br>
  <a href="https://github.com/ws0325/quotawink/releases/tag/v2.0.2">2.0.2 Release notes</a> &nbsp;·&nbsp; <a href="docs/GUIDE.en.md">User guide</a></p>

<p align="center"><img src="docs/images/quotawink-quota-en.png" width="640" alt="Quota usage and reset times for Claude Code, Codex and Gemini"></p>

<p align="center"><sub>Mac app shown with sample data.</sub></p>

## Three agents running. Which one needs you?

Let Claude Code refactor, ask Codex for tests, and give Gemini the diff to review. Go back to your editor. The notch shows each tool’s state, so you can tell when one is waiting for approval.

<p align="center"><img src="docs/images/quotawink-island-en.png" width="337" alt="Codex thinking on the left and Claude Code writing on the right"></p>

**Hover for a preview. Click for the details.** Each session shows elapsed time and tokens for the current turn. Average speed appears while the tool is working and has reported output. Pin the panel to keep it in sight as you type.

<p align="center"><img src="docs/images/quotawink-sessions-en.png" width="640" alt="Two active sessions showing average speed and one completed session"></p>

**No notch?** Center the panel at the top of the screen or click the eyes in the menu bar. Choose the activity-only mode to reclaim that space when your tools are idle.

## One Reset · Skip the refresh loop on X

Enough weekly quota left for another test run tonight? Open One Reset with **⌘2** and follow Codex. When Tibo gives a reset deadline, you get a countdown in your own time zone.

<p align="center"><img src="docs/images/quotawink-reset-en.jpg" width="100%" alt="One Reset shows the last public reset alongside the next announced deadline"></p>

**“By 8 AM tomorrow” is a deadline.** If it passes without confirmation, the announcement stays pending. Once a public reset is confirmed, QuotaWink checks your connected accounts. You only see a personal before-and-after when the numbers actually change.

Choose the feeds you want. All are off by default. Public requests send no account or usage data.

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## Is the subscription worth it?

Say you paid **$20** for a month. The same usage at published API rates would have cost **$60**. That’s **3×** the value of your subscription, with $20 recorded as spending. Pay-as-you-go API bills stay out of that ratio.

<p align="center"><img src="docs/images/quotawink-dashboard-en.jpg" width="100%" alt="Daily usage by tool with API estimates and actual spending shown separately"></p>

Click a bar to select a day, then choose a tool in the legend to trace the spike. Break usage down by model, project or date. Missing prices stay visible so you can fill them in and recalculate.

<details>
<summary>See model details and 53 weeks of activity</summary>

<p align="center"><img src="docs/images/quotawink-history-en.jpg" width="100%" alt="Model costs and a contribution-style activity calendar"></p>

</details>

## Separate accounts, one usage history

- **Keep work and personal quotas separate.** Open Accounts with **⌘5**. Clients that support independent sign-ins can have up to three accounts per platform, including the system account. The island shows your default.
- **Use more than one computer.** Point Mac and Windows at the same private sync folder or private GitHub repository. Matching usage records count once.
- **Keep the ledger local.** Start with supported usage logs, no sign-in required. QuotaWink doesn’t save chats or code. Optional sync shares usage metadata only. Bills and credentials stay off the sync channel. Files have no extra encryption, so use a private location.

## Install and update

**[QuotaWink 2.0.2 · Mac ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

Drag QuotaWink to Applications. Click the eyes in the menu bar. Already installed? Right-click the icon and choose **Check for Updates…**.

**Upgrading from Argus AI Usage**　Your ledger, preferences and sync folder carry over. Finder may keep the old filename after an in-app update. [Renaming instructions](docs/GUIDE.en.md#install-and-update).

**[QuotaWink 2.0.2 · Windows x64 ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/Argus-AI-Usage-2.0.2-Windows-x64.exe)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

Argus AI Usage is now QuotaWink on Windows. The installer filename and installation folder keep their original names so existing installations can update. Your history and settings carry over.

<sub>In-app updates are signature-verified. The Mac app is ad hoc signed and has not been notarized by Apple. The Windows installer has no Authenticode signature.</sub>

---

[User guide](docs/GUIDE.en.md) · [Supported tools](docs/PLATFORMS.md) · [Changelog](CHANGELOG.md) · [Past benchmarks](docs/PERFORMANCE.md) · [Build and test](docs/ARCHITECTURE.md) · [Feedback](https://github.com/ws0325/quotawink/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) · [Codex Island](mac/CodexIsland-MIT.txt) · [Third-party notices](docs/THIRD_PARTY.md)
