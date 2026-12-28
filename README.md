<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>写代码时，抬眼就知道谁还在跑，额度还剩多少。</strong><br>
  Claude Code、Codex 和 Gemini 住进 Mac 刘海。Tibo 一公布临时重置，One Reset 就替你盯着时间。
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg"><img src="docs/images/get-mac-zh-CN.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 · 1.8.3 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0">Mac 1.9.0 · 更新说明</a></p>

<p align="center"><a href="#mac"><strong>Mac 1.9 · 把任务钉在屏幕上</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows 实时栏</a> &nbsp; · &nbsp; <a href="#安装与更新">安装与更新</a></p>

<p align="center"><img src="docs/images/island-1.9-zh-CN.png" width="620" alt="Claude 在生成，Gemini 在思考"></p>

<p align="center"><sub>1.9 版 Mac 实际界面，使用示例数据。图中的预告时间仅供演示。</sub></p>

## Mac

你把代码审查交给 Claude，把测试交给 Codex，然后切回编辑器。屏幕上沿的 **48 tok/s** 告诉你 Claude 还在输出，绿色对勾告诉你 Codex 已经跑完。点一下刘海，就能对照每轮任务的耗时、Token 和额度。

<p align="center"><img src="docs/images/sessions-1.9-zh-CN.png" width="680" alt="灵动岛展开后的实时会话，分别显示生成中、思考中和已完成"></p>

**切回编辑器，进度留在眼前。** 点一下图钉，灵动岛就会保持展开。在编辑器里按 Esc 也不会误关它。想知道 Qwen Code 背后跑的是哪个模型？打开「用量与费用」，当其他厂商的某个模型系列占了过半用量，工具名下就会标出它。

在「设置 → 灵动岛」选一两个常用工具。智能混合模式会给刚开工的工具让位。没有刘海的 Mac，点菜单栏图标也能打开同一块面板。

**想看哪个项目用得最快？** 按 **⌘3** 查看实时会话和最近一分钟的用量。日志提供足够信息时才显示速度。「思考中」只表示运行状态。Argus 不展示或保存对话正文和模型推理内容。

## One Reset

**Tibo 要按重置键了？不用再蹲 X。**

按 **⌘2** 打开 One Reset，开启 Codex 公告提醒。Tibo 预告「明早 8 点前」重置时，侧栏、总览和公告页会一起倒计时。趁还有余量，把原本留到明天的测试先跑完。

<p align="center"><img src="docs/images/reset-1.9-zh-CN.jpg" width="100%" alt="One Reset 按本地时区倒数到 Codex 的公开重置截止时间"></p>

「8 点前」是截止时间。倒数结束时，Argus 会标明是否仍待确认。收到对应的重置记录后，有可比时间就显示提前或延后了多久。没有明确预告时显示「尚未公布」。要确认自己的额度，到「账号」重新核实。

**我的五小时额度什么时候回来？** 切到「个人额度」，按自己的使用周期设置提前提醒。三个公开来源分别开启，默认关闭。Codex 已内置 MCP 查询，无需另装插件。查询不附带个人账号或用量。

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## 一份订阅，这个月用回了多少？

<p align="center"><img src="docs/images/dashboard-1.9-zh-CN.jpg" width="100%" alt="Mac 主窗口的账号额度、用量趋势与实际支出"></p>

在 **⌘1 总览** 里搜一个模型，数字、趋势和明细会一起变化。上图的 958 次请求，按 API 单价折算约 **¥665.35**，同期实际支出为 **¥284.80**。两笔金额分开看，查账时不会把估值再加一次。

按 **⌘4** 打开「花费」。比如你付了 20 美元月费，同一账期内这个平台的用量按 API 报价折合 60 美元，订阅价值就是 **3×**。单独按量付费的账单不参与计算。点「价格」能查到缺价型号和历史报价，手填价格始终优先。

### 回看过去 53 周

鼠标停在「使用记录」的任意一天，就能看到那天用了多少 Token、折合多少钱、主要用哪个工具。想分享给朋友？点「生成分享卡」，选本周、本月或近 30 天。图片在本机生成，默认隐藏金额，也不带项目名和账号。

<p align="center"><img src="docs/images/history-1.9-zh-CN.jpg" width="100%" alt="总览下方的用量明细、模型占比和每周使用记录"></p>

## 白天用 Mac，晚上用 Windows，月底看同一份用量

Mac 按 **⌘6** 打开「数据 → 同步」，Windows 从「数据与设置」进入。选同一个 **OneDrive、iCloud Drive 或 Google Drive** 文件夹。也可以用不同的 GitHub 账号，通过 [GitHub CLI](https://cli.github.com/) 连接同一个有读写权限、已初始化的专用私有仓库。无需自建服务器。

**每个月都导一次完整历史也没关系。** 同一请求有稳定标识时，完全相同的记录直接跳过。确认导入修正后的 Token 数，Argus 会更新原记录，按请求当天的价格重新计算等效费用，实付账单保持不变。

**23,085 条记录，两个文件。** 在一次 OneDrive 测试里，Argus 把历史用量合成一个包，新记录放在另一个小文件里。平时只更新增量，减少网盘需要处理的文件数。

## Windows

工具开始工作时，实时栏出现在**屏幕左下角、任务栏上方**。悬停看额度和重置时间，点击展开最近 7 天的 Token 或请求次数。同一工具合并显示，最多两个，空闲时自动隐藏。可以在侧栏的「实时栏」里关闭。

## 第一次打开，就能回看昨天

Mac 首次打开会帮你找到用过的工具。接着可以连接账号，再选刘海左右两侧显示什么。连接账号和设备同步都可以留到以后。

<p align="center"><img src="docs/images/welcome-1.9-zh-CN.jpg" width="720" alt="Mac 初次扫描找到的工具与记录条数"></p>

1. **安装后打开总览。** Mac 打开 DMG，把 Argus 拖入「应用程序」。Windows 运行 EXE，选好安装盘和文件夹，完成后直接打开独立窗口。以后单击系统托盘图标即可回到总览。
2. **新账本自动补扫。** 无需登录，即可读取本机已有的 Claude Code、Codex（含归档）、OpenCode、Gemini CLI、Qwen Code、Kimi Code 和 ZCode [用量记录](docs/PLATFORMS.md)。
3. Mac 用 **⌘5** 打开「账号」，Windows 进入「额度与重置」。按提示核实官方客户端，即可查看支持的额度窗口。用 **⌘F** 搜索 Mac 上的其他功能。

**只装了桌面版也能统计。** Windows 版会查找 Codex 和 Claude Code 的本机用量日志。到「额度与重置」点「重新检测」，就能看到本机记录和账号额度各自的状态。统计 Token 无需另外安装命令行。

**Gemini 用户**　在 Google 官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) 里登录后，打开「Mac 账号 / Windows 额度与重置 → Gemini · Antigravity」核实 5 小时和每周额度。旧版 Gemini CLI 的 Token 记录仍然单独统计。 在 Mac 上，Argus 还会尝试识别套餐。没有读到时，可以在「账号」手动选择，选套餐不会新增账单。

## 安装与更新

| 下载安装包 | 应用内更新 |
| --- | --- |
| [Mac 1.9.0 · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg) | macOS 14 或更高版本。原通用版也可以从菜单栏直接更新。 |
| [Windows 1.8.3 · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe) | Intel 或 AMD x64。点右下角「立即更新」（旧版为「下载更新」），校验完成后点「立即重启」。 |

**1.5.0 或更早版本**　请先退出旧版，手动安装一次新版。之后即可在应用内更新。

**Windows 原来装的是 Universal 或 x86？** 旧更新器会按原来的安装包名称查找新版。若电脑是 x64，请退出 Argus，下载 [x64 安装包](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe)，在原位置覆盖安装一次。无需卸载或删除账本，之后可直接在应用内更新。

Intel Mac、Windows ARM64 和 32 位 Windows 请使用 [1.5.6 历史版本](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6)。这些架构不再接收新版。

应用内更新会核验签名。Mac 版采用本地签名，尚未经 Apple 公证。Windows 安装包没有 Authenticode 签名。手动下载时可对照下方的 SHA-256 校验文件。

[Mac SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/SHA256SUMS-1.9.0.txt) · [Windows SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/SHA256SUMS-1.8.3.txt) · [更新说明](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0) · [迭代记录](CHANGELOG.md)

<details>
<summary><strong>数据留在哪里？云端调用能算进去吗？</strong></summary>

账本默认只保存在当前设备上。你可以随时开启或关闭设备同步。同步文件只含时间、工具、模型、Token 分项和去重标识等用量数据。对话、代码、凭证、项目名、账单和账号额度都不会写入同步文件。文件经过压缩，未额外加密。只选私人目录或专用私有仓库。仓库协作者能读取同步数据，断开后 Git 历史仍会保留。

灵动岛根据本机日志判断运行状态，长时间没有新记录时可能提前显示任务结束。Antigravity 只检查文件时间与大小，无法据此计算 Token 或生成速度。Claude 云端会话可以影响账号额度。要统计逐次 Token，需要[导出含用量的记录](docs/Claude云端用量导出.txt)后导入。Argus 不会用上下文占比或五小时窗口倒推缺失的 Token。

</details>

<details>
<summary><strong>常驻 Mac 要用多少 CPU、内存和电？</strong></summary>

**1.6.0 开发版菜单栏静置**　平均 CPU **0.0416%**、内存 **59.61 MiB**、CPU 功率 **0.737 mW**。在 M1 Pro 上用 1,000 份模拟日志测了约 2 分钟，主窗口关闭，账号核实、设备同步和重置提醒均关闭。功率只计测试进程的 CPU 消耗。

**Argus AI Usage 1.5.0** · 在 Apple M1 Pro、32 GB、macOS 27.2.1 上，分别测了菜单栏静置 6 分钟、写代码时打开主窗口 3 分钟的平均值。

| 平均值 | 菜单栏静置 | 主窗口打开 |
| --- | ---: | ---: |
| CPU | 0.057% | 0.826% |
| 内存 | 55.8 MiB | 257.65 MiB |
| CPU 功率 | 0.515 mW | 3.769 mW |

静置测试使用 1,000 份模拟日志，关闭账号查询与同步。主窗口测试使用实际账本。CPU 100% 代表一个逻辑核心，功率只计相关进程的 CPU 消耗。整机功耗还包括屏幕、GPU 等。[测试方法与完整结果](docs/PERFORMANCE.md)

</details>

<details>
<summary><strong>从源码构建</strong></summary>

使用 Node.js 24.24，依次运行 `npm ci`、`npm run check` 和 `npm test`。Mac 安装 Xcode 命令行工具后运行 `npm run mac`。Windows 安装 Go 和 NSIS 后运行 `npm run windows`。[构建与测试说明](docs/ARCHITECTURE.md)

</details>

[完整指南](docs/GUIDE.zh-CN.md) · [支持的工具与文件格式](docs/PLATFORMS.md) · [反馈问题或建议](https://github.com/ws0325/argus-ai-usage/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) © 2026 ws0325 · [刘海交互致谢](mac/CodexIsland-MIT.txt) · [第三方声明](docs/THIRD_PARTY.md)
