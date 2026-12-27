<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>抬眼看余量，重置前用好每一份额度。</strong><br>
  Claude Code 和 Codex 分列 Mac 刘海两侧。换到 Windows，照样能看两台电脑的 Token 总量和 API 等效费用。
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg"><img src="docs/images/get-mac-zh-CN.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0">v1.7.0 · 更新说明</a></p>

<p align="center"><a href="#mac"><strong>1.7 新功能 · Mac 智能混合灵动岛</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows 实时栏</a> &nbsp; · &nbsp; <a href="#安装与更新">安装与更新</a></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-zh-CN.webp">
  <img src="docs/images/notch-zh-CN.jpg" alt="Mac 上的 Argus 实时刘海。悬停看额度与重置时间，点击展开并切换图表" width="100%">
</picture>
<p align="center"><sub>演示采用示例数据与 Mac 场景示意图，部分画面沿用 1.6 版。1.7 的主窗口已改为深色。</sub></p>

**从 1.6.0 升级**　Mac 右键点菜单栏里的 Argus，选「检查更新…」。Windows x64 版可在主窗口更新。Windows 旧通用版或 x86 版请先看[升级步骤](#安装与更新)。

## Mac

打开「智能混合」，平时把 Claude Code 和 Codex 放在刘海两侧。交给 Gemini 一项任务，它就临时占一个位置。任务完成后，对勾亮 8 秒，随后变成「待命中」。你有时间看完改动、跑测试，刘海也不会在两轮提问之间反复弹出。

**下一轮重构，交给谁？**

你正准备让 Codex 跑一轮重构。把指针移到刘海上，发现它的 5 小时额度已经用了 **86%**，距离重置还有 **2 小时 24 分钟**。旁边的 Claude Code 才用到 **46%**。

![悬停时，Codex 和 Claude Code 的用量和重置倒计时分列刘海两侧](docs/images/hover-zh-CN.png)

点开刘海，切到「剩余」，两边就变成了 **14%** 和 **54%**。想知道刚才那轮任务消耗得快不快？按 **C** 切到折线图，就能回看 Argus 启动以来的额度变化。

- **选好常用工具。** 按 **⌘6** 打开「灵动岛与顶栏」，从七款工具中选一款或两款。「智能混合」会为正在工作的工具让位。想一直看同一组，选「纯固定锁定」。想在空闲时隐藏，选「仅实时浮现」。
- **看清这一轮。** 每次展开先看「额度」。点工具名旁的状态进入「实时会话」，查看本轮耗时、Token 和生成速度（有数据时以 tok/s 显示）。思考时隐藏速度，正常结束后最多保留 6 分钟，待命时点 × 可提前移除。
- **没有刘海也能用。** 点菜单栏图标打开面板，用 **← →** 切换「额度」「用量与费用」「实时会话」。在「用量与费用」里可以一起看今日、本周和本月的 Token 与 API 等效费用。按 **Esc** 收起。

## One Reset

**今晚就跑代码审查，还是留到明早？**

收工前，Codex 还剩 40% 额度。你打开 One Reset，看到平台预告明早 **8 点前**临时重置。如果你的账号在这次重置范围内，就可以把最重要的改动先交给它审一遍，明天再用新额度做重构。

<p align="center"><img src="docs/images/one-reset-zh-CN.png" width="650" alt="Codex 重置示例，上一次在左，下一次预告的截止时间在右"></p>

在「额度与重置」打开 **One Reset**。Mac 也可以直接点主窗口右上角的 **One Reset**。Codex、Claude 和 Gemini 各有一个开关，默认都关闭。开启后能从面板打开原帖，无需配置 MCP 或提供 API 密钥。

左边看**上一次**，右边看**下一次**。「8 点前」是截止时间，实际重置可能更早。没有明确预告，就显示「尚未公布」。想确认自己的额度有没有恢复，点「额度与重置」。

<details>
<summary><strong>看看 Claude 和 Gemini 的重置面板</strong></summary>

<p align="center">
  <img src="docs/images/one-reset-claude-zh-CN.png" width="48%" alt="Claude 示例，重置券的状态单独列出">
  <img src="docs/images/one-reset-gemini-zh-CN.png" width="48%" alt="Gemini 示例，平台尚未公布下一次重置时间">
</p>

Claude 需要手动使用的重置券会单独标注。Gemini 面板跟踪 Antigravity 的公开消息。三个来源独立检查，提醒只留在这台设备上，查询不附带账号信息或用量记录。

</details>

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## Windows

工具开始工作时，实时栏出现在**屏幕左下角、任务栏上方**。悬停看额度和重置时间，点击展开最近 7 天的 Token 或请求次数。同一工具合并显示，最多两个，空闲时自动隐藏。可以在侧栏的「实时栏」里关闭。

<p align="center"><img src="docs/images/live-1.6-zh-CN.png" width="360" alt="Windows 实时用量展开示例，包含两个工具和七天的用量图表"></p>

## 这一轮任务用了多少，账上又花了多少？

在 Mac 的「总览」里，把时间切到「最近 14 天」。上方看账号还剩多少额度，下方看哪些天用得最多。「最新活动」会列出每次请求用的模型。

![Mac 原生总览示例，Claude Code 和 Codex 的额度、用量趋势与费用](docs/images/dashboard-1.7-zh-CN.png)

在上图的示例中，Claude Code 和 Codex 共发出 **958 次请求，用掉 6,378.16 万 Token**。两笔金额回答的是不同的问题。

| 金额 | 含义 |
| --- | --- |
| **¥284.80 实际支出** | 这段时间记入账本的付款。 |
| **¥700.10 API 等效费用** | 将输入、输出、缓存等用量分别按对应模型的 API 单价折算。 |

比如你订阅了每月 20 美元的套餐，记一次订阅付款就够了。每次请求的 API 等效费用只用来比较，不会重复入账。想知道是哪次重构拉高了用量，可以按项目或模型展开明细。在「费用与预算」里记录订阅和付款，按项目设置月预算。

## 白天用 Mac，晚上用 Windows，月底看同一份用量

在两台电脑的「数据与设置 → 设备同步」里选同一个 **OneDrive、iCloud Drive 或 Google Drive** 文件夹。也可以用不同的 GitHub 账号，通过 [GitHub CLI](https://cli.github.com/) 连接同一个有读写权限、已初始化的专用私有仓库。无需自建服务器。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-zh-CN-dark.png">
  <img src="docs/images/sync-zh-CN.png" alt="设备同步中分别列出 Mac 和 Windows 的贡献及合并结果" width="100%">
</picture>

在「同步对账」里能看全部历史。这台 Mac 上有 **336 条**记录，Windows 上有 **84 条**。两边合起来用了约 **4,599 万 Token**。

**每个月都导一次完整历史也没关系。** 同一请求有稳定标识时，完全相同的记录直接跳过。确认导入修正后的 Token 数，Argus 会更新原记录，按请求当天的价格重新计算等效费用，实付账单保持不变。

**23,085 条记录，两个文件。** 在一次 OneDrive 测试里，Argus 把历史用量合成一个包，新记录放在另一个小文件里。平时只更新增量，减少网盘需要处理的文件数。

## 第一次打开，就能回看昨天

1. **安装后打开总览。** Mac 打开 DMG，把 Argus 拖入「应用程序」。Windows 运行 EXE，选好安装盘和文件夹，完成后直接打开独立窗口。以后单击系统托盘图标即可回到总览。
2. **新账本自动补扫。** 无需登录，即可读取本机已有的 Claude Code、Codex（含归档）、OpenCode、Gemini CLI、Qwen Code、Kimi Code 和 ZCode [用量记录](docs/PLATFORMS.md)。
3. **想看剩余额度，再连接账号。** 在「额度与重置」通过官方客户端登录，点「连接并核实」。在 Mac 上按 **⌘F** 搜索「预算」「汇率」或「同步」，可以直接跳到对应页面。

**只装了桌面版也能统计。** Windows 版会查找 Codex 和 Claude Code 的本机用量日志。到「额度与重置」点「重新检测」，就能看到本机记录和账号额度各自的状态。统计 Token 无需另外安装命令行。

**Gemini 用户**　在 Google 官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) 里登录后，打开「额度与重置 → Gemini · Antigravity」核实 5 小时和每周额度。旧版 Gemini CLI 的 Token 记录仍然单独统计。

## 安装与更新

| 下载安装包 | 从 1.6.0 更新 |
| --- | --- |
| [Mac · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg) | macOS 14 或更高版本。原通用版也可以从菜单栏直接更新。 |
| [Windows · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe) | Intel 或 AMD x64。打开主窗口，点「下载更新」，校验完成后点「立即重启」。 |

**1.5.0 或更早版本**　请先退出旧版，手动安装一次新版。之后即可在应用内更新。

**Windows 原来装的是 Universal 或 x86？** 旧更新器会按原来的安装包名称查找新版。若电脑是 x64，请退出 Argus，下载 [x64 安装包](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe)，在原位置覆盖安装一次。无需卸载或删除账本，之后可直接在应用内更新。

Intel Mac、Windows ARM64 和 32 位 Windows 请使用 [1.5.6 历史版本](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6)。这些架构不再接收新版。

应用内更新会核验签名。Mac 版采用本地签名，尚未经 Apple 公证。Windows 安装包没有 Authenticode 签名。手动下载时可对照下方的 SHA-256 校验文件。

[SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/SHA256SUMS-1.7.0.txt) · [更新说明](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0) · [迭代记录](CHANGELOG.md)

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

[MIT 许可证](LICENSE) © 2026 ws0325 · [刘海交互致谢](mac/CodexIsland-MIT.txt) · [第三方声明](docs/THIRD_PARTY.md)
