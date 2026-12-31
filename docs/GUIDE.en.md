# QuotaWink desktop guide

[Home](../README.en.md) · [简体中文](GUIDE.zh-CN.md) · English · [日本語](GUIDE.ja.md) · [한국어](GUIDE.ko.md)

[Install](#install-and-update) · [Mac island](#dynamic-island-on-mac) · [Account](#add-an-account-on-mac) · [One Reset](#one-reset) · [Spending](#spending) · [Sync](#sync-mac-and-windows) · [Backup](#import-export-and-backup)

QuotaWink 2.0.2 is available for Mac and Windows x64. Follow tasks in the island on Mac or the live bar above the Windows taskbar. On both platforms, clients that support separate sign-ins can show quotas for up to three accounts per provider.

## Install and update

- **Mac** requires macOS 14 or later on Apple silicon. Drag the app from the DMG to Applications. Click the eyes in the menu bar to open the island. Right-click for the dashboard, preferences, **Check for Updates…** and Quit. Closing the dashboard leaves the menu bar app running. Use ⌘Q to quit.
- **Windows** requires x64. Run the installer, choose a drive and an empty folder, and let the installer add WebView2 if needed. Click the tray icon to reopen the dashboard. Right-click for quota, sync and Quit. The ledger lives outside the installation folder.
- Find [downloads, checksums and upgrade options](../README.en.md#install-and-update) in the README. For versions through 1.5.0 or an older Universal or x86 Windows install, quit first and install the current package manually once. Automatic checks run on launch, when you reopen the dashboard and daily at 9 a.m. local time. A missed daily check runs after wake. You can still check manually with automatic updates off.

**Moving from Argus AI Usage.** Keep your existing data and sync folders. Avoid running two copies against the same ledger. After an in-app update on Mac, Finder may still show the old filename. Quit before renaming the original app to `QuotaWink.app`. If a copy with that name already exists, check which one to keep first.

## Getting started

The first scan reads existing [supported logs](PLATFORMS.md) on this computer. In the Mac tour you can choose another folder, connect Claude Code, Codex or Gemini, and choose tools for the demo. Connecting accounts and enabling sync are optional. Skip with Esc or replay in **Settings → General → Quick tour**. Replaying without changes preserves your island settings. General settings include language and accent color.

| Mac shortcut | Page | Main tasks |
| --- | --- | --- |
| ⌘1 | Overview | Check quotas, public resets, usage, activity and spend |
| ⌘2 | One Reset | Follow announcements and configure personal alerts |
| ⌘3 | Live Sessions | View projects, progress and usage over the last minute |
| ⌘4 | Spending | Edit bills, project budgets, prices and FX rates |
| ⌘5 | Account | Connect accounts, refresh limits and see snapshots |
| ⌘6 | Data | Manage sources, sync and backup |
| ⌘, | Settings | Choose General, Dynamic Island or Privacy |

Use ⌘F or ⌘K on Mac, Ctrl+F or Ctrl+K on Windows to find a feature. Arrow keys and Return open a result. On Mac, ⌘[ and ⌘] go back and forward, ⌘R syncs and ⇧⌘M locates the menu bar icon.

## Dynamic Island on Mac

Open **Settings → Dynamic Island**. Under **Style**, **Standard** shows the icon and state, **Compact** keeps just the icon and light, and **Hidden** hides the closed view. With **Hidden**, hover to preview and click to expand, or click the menu bar icon. **⌥⌘I** toggles the island only when QuotaWink is in front.

| When to show | At rest | While working |
| --- | --- | --- |
| Smart (default) | Leaves the menu bar clear. Hover to preview your default tool. | Shows active tools and tools awaiting confirmation. |
| While running | Hidden, with no hover preview. | Same as Smart. |
| Always | Keeps your pinned tools. | Preserves your choices and order. |

**Tools at once** sets a limit of one or two. Multiple sessions of one tool share a place. With **Always**, choose **Pinned tools** and use **Swap sides** to reverse them. With **Smart**, **Default tool** controls the idle preview. The default account determines which limits you see for a given tool.

**Position.** The first tool appears on the left, the next on the right. If they start together, the one with more tokens today goes on the left. They keep their sides while both work. A third waits for space. Completion keeps an existing place for eight seconds. Pausing and waiting release it immediately. When the left side clears, the right light fades out and reappears on the left. Each side fits its text. A single tool leaves the right side clear.

**Status light.** The thin ring stays still and changes brightness. Violet means Thinking, cyan Planning, blue Running, pale blue Writing and purple Compacting. Amber calls for confirmation, green marks completion and two gray arcs show a paused task. Waiting has no light. See the color key in Settings. Reduce Motion keeps the colors still.

**Display.** With multiple displays, **Automatic** prefers one with a notch. You can select **Main display** instead. If any display has no notch, **Without a notch** offers **Top center** for a pill in the menu bar or **Menu bar icon**. Connecting or removing a display needs no restart.

**Preview and open.** Hover for a preview below the notch. Its sides stay put. In Standard, one tool shows five-hour and weekly limits on separate lines. Two tools get one line each. Compact shows status, percentage and time to reset. Click to expand. Select tabs by clicking or with Tab and Space. Swiping, dragging and arrow keys leave the tab unchanged.

- **Quota** opens first, one default account per tool. The status appears below the tool and plan. Select an active status to see the session. Press C to change charts. History covers samples taken since launch. The Used/Left switch changes the display. Colors always follow usage, orange at 65% and red at 85%.
- **Usage & cost** ranks tools by this month’s tokens. The two Gemini sources share one row. Scroll for the full list. Numbers update in place until you reopen the panel.
- **Live Sessions** shows time and tokens for the current turn. Once local logs have enough data, working sessions show the turn’s average speed, such as **Avg 48 tok/s**. The calculation excludes time spent running tools or waiting for you. The average stays visible as work progresses and disappears immediately on confirmation requests, completion, idle or pause. The dashboard uses the same rule. The closed island, preview and Quota labels show the state only. Click a row to see that tool in the dashboard. The supported Antigravity database can supply tokens but no generation speed.

Pin the panel to leave it open while typing in another app. To close it, click the title or collapse arrow, or move the pointer into the panel and press Esc. Pinning lasts for this opening only.

**Timing.** Requests for approval can stay visible for six minutes with the timer paused. After completion, the session list shows Completed for eight seconds, then keeps the session for up to six minutes in total. Interrupted sessions stay in the list for three minutes. Confirmed process exit leaves at most 12 seconds. An open Codex turn with a recorded start can stay in Thinking for up to 10 minutes after its last write, ending sooner on completion or process exit. Without that start event the limit is 25 seconds. The indicator reveals no private reasoning.

## Accounts and quota

Open **Account (⌘5) → Connect account** on Mac or **Quotas & resets → Refresh** on Windows. Complete sign-in with the official client. Return and choose **I’ve signed in** if necessary. Disconnecting stops checks in QuotaWink and preserves the existing client sign-in and local history.

- **Claude Code** uses the official `/usage` report. Cloud sessions can affect quota. To count their individual tokens, [export records that contain usage](claude-export.en.txt) and import the JSONL. A percentage cannot recover missing tokens.
- **Codex** uses the official client’s `account/rateLimits/read` response. Sign in with your ChatGPT subscription. An API key cannot retrieve subscription limits.
- **Gemini** uses [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) for five-hour and weekly limits. Older Gemini CLI usage stays separate in the ledger. On Mac, **Refresh** can also retrieve a plan. If current limits lack a plan, use **Select plan**. This choice stays on Account until automatic detection succeeds. It creates no bill.

### Add an account on Mac

Check quotas and reset times separately for **up to three accounts** per platform, including your original system account and up to two additional accounts. Connecting an account does not fill gaps in token history. Usage comes from local logs or records you import. This Mac keeps additional sign-ins separate. Adding accounts and changing the default leave your usual command-line sign-in intact.

1. Connect the first account and choose **Add account** on its card. Choose the platform and a unique **Account name** of 1–24 characters. Avoid email addresses, links, paths and keys.
2. Choose **Sign in** and finish signing in through Terminal and the browser. Return to QuotaWink. If necessary, choose **I’ve signed in**. Once you see the limits, finish or choose **Add another**.
3. For **No sign-in found**, finish signing in and choose **Retry**. **Not now** or closing the dialog leaves the pending account in the list. Its … menu lets you **Sign in again** or **Remove account**.
4. Claude Code and Gemini require clients that keep sign-ins separate. QuotaWink checks this again after the first Gemini sign-in. If multiple accounts are unavailable, use **Manual reading** to save a snapshot for reference. Your current sign-in stays intact.

**Read the card.** An account is available if it has current readings and every open window is below 85% used. **Most left** compares each account’s lowest remaining percentage, breaking ties by the five-hour window. The default account appears first. An expired or failed reading shows its reason in place of the gauges and appears under **Not updated**.

**Manage.** Choose **Set as default** from the row’s … menu. Only Account lists all names. The island, Overview, One Reset, reminders and plan suggestions in Bills use the default for each tool. Switching from 91% used to 6% used creates no reset, notification or history entry. Use **Rename**, then Return to save or Esc to cancel.

**Remove an account.** Confirm in the … menu. The button shows **Removing…**. For an extra Claude account, QuotaWink asks Claude Code to sign out only that account and checks the result before deleting its separate sign-in folder. If the check fails, the account stays in the list so you can retry. Reinstall Claude Code first if you removed it after connecting the account. Removing an extra Codex or Gemini account deletes its separate folder and the sign-in files it contains. The system account only offers **Disconnect**, which leaves you signed in.

**Refresh.** **Refresh** checks one row. **Refresh all** checks all connected accounts on the card. Opening Account refreshes platforms with multiple accounts. Under **Background updates**, the default follows the 5, 15 or 30 minute interval, or the next reset if earlier. Other automatic checks are at least 30 minutes apart. **Manual only** stops scheduled checks. Opening the multi-account page, returning from sign-in and confirmed public resets still trigger checks. Pending sign-ins are skipped by automatic refresh.

## One Reset

Press ⌘2 on Mac or open **Quotas & resets → One Reset** on Windows. Enable the public feeds you want. Choose **Follow Tibo** on Mac for Codex announcements. Use **My quota** for your own windows and reminders.

The feeds use [codex-reset.com](https://codex-reset.com/), [Claude Resets](https://clauderesets.com/) and [AGY Resets](https://agyresets.com/). Each is optional and checked at most every 15 minutes. Public requests carry no personal account or usage information. “By 8 a.m.” is a deadline. The countdown reaching zero leaves your personal quota unchanged. A newly confirmed reset refreshes all connected accounts for that platform, even in Manual only mode.

## Windows live bar

The live bar appears above the taskbar at the lower left of your main display. Hover for quota and reset times. Click for seven days of tokens or requests. It groups sessions by tool and shows up to two active tools, ordered by today’s tokens. It hides at rest and in full screen. Disable it under **Live bar** without stopping collection.

For desktop-only Codex or Claude, choose **Scan again** in **Quotas & resets**. Local usage and official quota have separate checks. Logs with token counts work without a separate CLI installation. If quota is unavailable, check **Official quota** and confirm which subscription the client uses.

## Spending

In **Overview → Usage details** on Mac or **Usage Analysis** on Windows, filter by date, model, tool, project or device. Activity covers 53 calendar weeks. A share card uses the selected report period and hides money by default.

- **API equivalent** estimates the cost of logged tokens by model, date and token type. Missing prices, breakdowns or exchange rates can leave part of the total unpriced. Edit effective rates under **Spending → Pricing** or **Costs & budgets → Model prices**. Manual prices take precedence. Public lookups use vendor pages and, if needed, the models.dev catalog without sending local model names or usage.
- **Bills** records subscription payments, API costs and credits. Enter the amount, currency, payment date and next renewal date. ChatGPT can match Codex, and Google AI can cover both Gemini sources. A detected plan only suggests a bill. Avoid entering an expense already included in imported usage.
- **Paid this period** follows payment dates. **Actual spend** also includes the latest full payment for each continuing subscription paid before the period and still active without a payment inside it. Three distinct $20 payments for the same plan on the same day total $60. A new term starting more than seven days before the previous one ends counts separately. A November 29 subscription renewed on December 29, or two days early, remains one subscription.
- Subscription value compares priced usage with the associated subscription payments. A $20 payment covering $60 at API rates gives 3×. Overlapping plans count matching usage once. Unpriced subscriptions still count toward spend. Partial estimates show a lower bound. Project budget alerts use estimated costs and never block requests.
- FX rates for USD, CNY and MYR use the latest available quote on or before the charge date. The app checks daily at 9 a.m. and preserves manual entries and previous data while offline.

## Sync Mac and Windows

Sync is off by default. Choose **Data → Sync** on Mac and **Data & settings → Device sync** on Windows. Use the same method on both computers. Turn off sync before changing locations.

1. Choose the same private OneDrive, iCloud Drive, Google Drive or other synced folder on both computers. Keep `Argus AI Usage Sync` available offline. Existing `AI Meter Sync` folders remain usable. OneDrive sends up to 2,000 new records in a delta and up to 25,000 records per history pack.
2. Alternatively, initialize a dedicated **private** GitHub repository with a README. Give each participant read and write access. Sign into [GitHub CLI](https://cli.github.com/) on each machine and select the same `owner/repo`. Collaborators can read the uploaded usage. Git history remains when sync is turned off.
3. Check both computers for received records. Local file creation, cloud upload and import on the other device are separate steps. If a device is missing, check the folder, account, cloud status and local scan warnings on both ends. Keep currency and time zone consistent for comparisons.

The compressed files have no extra encryption. They contain usage metadata and anonymous IDs. Conversations, code, sign-ins, project names, bills, budgets and account limits stay local. Turning off sync clears the local cache of remote usage and leaves your own ledger and remote files intact. Keep the live database outside synced folders.

## Import, export and backup

Use **Data → Backup** on Mac or **Import & Backup** on Windows. Preview UTF-8 JSON arrays, JSONL or CSV with headers before confirming, up to 32 MB and 100,000 entries per import. Usage needs `timestamp`, `platform` and `total_tokens` or input and output counts. Bills need `date`, `platform`, `kind`, `amount` and `currency`. Give distinct payments different `bill_id` values. Reimporting the same request skips unchanged counts and updates corrected ones.

Usage with only a date (such as `2026-12-01`) stays on that day and is excluded from hourly charts. Timestamps follow the selected time zone. Platform reports include payments even without usage and count each subscription payment once. Backups replace email addresses in account fields with consistent identifiers so bills still match usage. When an older imported record has an estimate with no currency and no payment, restore keeps its tokens and drops that estimate.

Export detailed usage or bills in CSV or JSON to move individual records. Summary reports cannot restore individual requests. JSON backups include local usage, prices, rates, bills, snapshots and preferences. They are unencrypted and restore by merging, up to 38 MB. Extra login directories (`profiles/`), account names and the account list are excluded from backups, device sync, drive packs and GitHub. Sign in again on the other device.

## Privacy and development

Mac uses a local loopback service. Windows uses a private process pipe for the dashboard. Keep browser-mode links private. QuotaWink stores selected metadata and excludes conversation text. The local database relies on OS permissions. API statement checks require a key supplied for that request. The optional gateway forwards the request and authorization to your chosen service.

For a source build, use Node.js 24.24 or a compatible newer version. From the project folder run `npm ci`, `npm run build` and `npm start`. Use `AI_METER_HOME` for an isolated ledger. Run `npm run check` and `npm test`. For packaging, use `npm run mac` with Xcode Command Line Tools or `npm run windows` with Go and NSIS. Use `node scripts/smoke.mjs --fixture --arch=arm64` for Mac checks with synthetic data.

[Architecture and tests](ARCHITECTURE.md) · [Design](DESIGN.md) · [Third-party notices](THIRD_PARTY.md) · [GNU AGPL v3 (AGPL-3.0-only)](../LICENSE) © 2026 ws0325
