<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>把 Claude Code 和 Codex 的额度放在 Mac 刘海两侧。</strong><br>
  抬眼看还剩多少，悬停看多久重置。换到 Windows，两台电脑的用量也能合在一起算。
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.dmg"><img src="docs/images/get-mac-zh-CN.svg" width="151" height="42" alt="Mac 通用 DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-Universal.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows 通用安装包"></a>
</p>

<p align="center">macOS 14+ · Apple silicon &amp; Intel · <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6">1.5.6 · 全部安装包与更新说明</a> · <a href="CHANGELOG.md">迭代记录</a></p>

<p align="center"><em>下载的是正式版 1.5.6。下文预览开发中的 1.6.0，包含 One Reset、Gemini 额度和 Windows 实时栏。</em></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-zh-CN.webp">
  <img src="docs/images/notch-zh-CN.jpg" alt="Mac 上的 Argus 实时刘海。悬停看额度与重置时间，点击展开并切换图表" width="100%">
</picture>

## 下一轮重构，交给谁？

你正准备让 Codex 跑一轮重构。把指针移到刘海上，发现它的 5 小时额度已经用了 **86%**，距离重置还有 **2 小时 24 分钟**。旁边的 Claude Code 才用到 **46%**。

![悬停时，Codex 和 Claude Code 的用量和重置倒计时分列刘海两侧](docs/images/hover-zh-CN.png)

点开刘海，切到「剩余」，两边就变成了 **14%** 和 **54%**。想知道刚才那轮任务消耗得快不快？按 **C** 切到折线图，就能回看 Argus 启动以来的额度变化。

- **只在有活动时出现。** 开三个 Codex 会话也只占一边。超过两款工具同时活跃时，显示其中今天累计 Token 最多的两款。空闲后自动收起。
- **重置时间跟着账号走。** Argus 从 Claude Code 和 Codex 官方客户端获取额度和重置时间。
- **没有刘海也能用。** 点菜单栏图标展开同一个面板，再点一下或按 **Esc** 收起。用 **← →** 切换额度、Token 和 API 等效费用。右键可打开模型明细和设置。

## One Reset · 重置前，剩下的额度还够做什么？

今晚就跑代码审查，还是留到明天？假如 Codex 预告明早 8 点前重置，而你的账号还剩 40%，可以先把最重要的改动交给它审一遍，明天再接着做重构。

<p align="center"><img src="docs/images/one-reset-zh-CN.png" width="680" alt="One Reset 示例，左侧显示上一次重置，右侧显示下一次预告的截止时间"></p>

右键点 Mac 菜单栏或 Windows 托盘里的 Argus 图标，选择 **One Reset**。按需开启 Codex、Claude 或 Gemini 提醒，三项默认关闭。左边看上一次重置，右边只显示有明确时间的公开预告，没有预告就写「尚未公布」。Claude 需要手动使用的重置券单独显示。

点「账号与额度」核对自己的剩余量和重置时间。公开公告可能只覆盖部分账号。Gemini 的 5 小时和每周额度可通过 Google 官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) 查询。

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## 这一轮任务用了多少，账上又花了多少？

在 Mac 的 SwiftUI 总览中，把时间切到「最近 14 天」。上方看账号还剩多少额度，下方看哪些天用得最多。「最新活动」会列出每次请求用的模型。

![Mac 原生总览示例，Claude Code 和 Codex 的额度、用量趋势与费用](docs/images/dashboard-1.6-zh-CN.png)

这组示例里，Claude Code 和 Codex 共发出 **958 次请求，用掉 6,378.16 万 Token**。两笔金额回答的是不同的问题。

| 金额 | 含义 |
| --- | --- |
| **¥284.80 实际支出** | 这段时间记入账本的付款。 |
| **¥700.10 API 等效费用** | 将输入、输出、缓存等用量分别按对应模型的 API 单价折算。 |

比如你订阅了每月 20 美元的套餐，记一次订阅付款就够了。每次请求的 API 等效费用只用来比较，不会重复入账。想知道是哪次重构拉高了用量，可以按项目或模型展开明细。

### Windows 上，往左下角看一眼

工具开始工作时，实时栏出现在**屏幕左下角、任务栏上方**。悬停看额度和重置时间，点击展开最近 7 天的 Token 或请求次数。同一工具合并显示，最多两个，空闲时自动隐藏。可以在「设置 → 通用」关闭。

<p align="center"><img src="docs/images/live-1.6-zh-CN.png" width="360" alt="Windows 实时用量展开示例，包含两个工具和七天的用量图表"></p>

## 白天用 Mac，晚上用 Windows，月底看同一份用量

在两台电脑的「数据管理 → 设备同步」里选同一个 **OneDrive、iCloud Drive 或 Google Drive** 文件夹。也可以用不同的 GitHub 账号，通过 [GitHub CLI](https://cli.github.com/) 连接同一个有读写权限、已初始化的专用私有仓库。无需自建服务器。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-zh-CN-dark.png">
  <img src="docs/images/sync-zh-CN.png" alt="设备同步中分别列出 Mac 和 Windows 的贡献及合并结果" width="100%">
</picture>

在「同步对账」里能看全部历史。这台 Mac 上有 **336 条**记录，Windows 上有 **84 条**。两边合起来用了约 **4,599 万 Token**。

**每个月都导一次完整历史也没关系。** 同一请求有稳定标识时，完全相同的记录直接跳过。确认导入修正后的 Token 数，Argus 会更新原记录，按请求当天的价格重新计算等效费用，实付账单保持不变。

## 第一次打开，就能回看昨天

1. **安装后打开总览。** Mac 打开 DMG，把 Argus 拖入「应用程序」。Windows 运行 EXE，选好安装盘和文件夹，完成后直接打开独立窗口。以后单击系统托盘图标即可回到总览。
2. **新账本自动补扫。** 无需登录，即可读取本机已有的 Claude Code、Codex（含归档）、OpenCode、Gemini CLI、Qwen Code、Kimi Code 和 ZCode [用量记录](docs/PLATFORMS.md)。
3. **想看剩余额度，再连接账号。** 在「账号与额度」通过官方客户端登录，点「连接并核实」。在 Mac 上按 **⌘F** 搜索「预算」「汇率」或「同步」，可以直接跳到对应页面。

**只装了桌面版也能统计。** Windows 版会查找 Codex 和 Claude Code 的本机用量日志。到「账号与额度」点「重新检测」，就能看到本机记录和账号额度各自的状态。统计 Token 无需另外安装命令行。

**更新时不必找托盘。** Windows 1.5.4 起，新版本会在主窗口提示。点「下载更新」后可以继续工作，校验完成再点「立即重启」。Mac 可从菜单栏检查更新。

**两台电脑，一份用量。** 把使用 OneDrive 的设备都升级到 1.5.5 或更高版本，历史用量打包保存，平时只同步新增的一小份。测试中，23,085 条记录只用了两个文件。

<details>
<summary><strong>安装包、系统要求与校验</strong></summary>

- **macOS 14 及以上** · [DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-Universal.zip) · [Apple silicon ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-arm64.zip) · [Intel ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-macOS-x64.zip)
- **Windows** · [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/Argus-AI-Usage-1.5.6-Windows-x86.exe)
- [1.5.6 更新说明](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) · [SHA-256 校验清单](https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/SHA256SUMS-1.5.6.txt)

不确定处理器型号时，Mac 选 DMG，Windows 选 Universal EXE。Mac 版采用本机签名，尚未经 Apple 公证。Windows 安装包未签名。建议打开前核对校验值。

</details>

<details>
<summary><strong>数据留在哪里？云端调用能算进去吗？</strong></summary>

账本默认只保存在当前设备上。你可以随时开启或关闭设备同步。同步文件只含时间、工具、模型、Token 分项和去重标识等用量数据。对话、代码、凭证、项目名、账单和账号额度都不会写入同步文件。文件经过压缩，未额外加密。只选私人目录或专用私有仓库。仓库协作者能读取同步数据，断开后 Git 历史仍会保留。

刘海根据最近写入的本机记录判断活动，日志停更时可能暂时收起。Claude 云端会话可以影响账号额度。要统计逐次 Token，需要[导出含用量的记录](docs/Claude云端用量导出.txt)后导入。Argus 不会用上下文占比或五小时窗口倒推缺失的 Token。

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

*演示采用 Argus 原生组件和示例数据，Mac 场景为示意图。*

[MIT 许可证](LICENSE) © 2026 ws0325 · [刘海交互致谢](mac/CodexIsland-MIT.txt) · [第三方声明](docs/THIRD_PARTY.md)
