# Argus AI Usage 迭代记录

这里记录每次改动的起因、用户能看到的变化，以及验证到哪一步。历史版本根据仓库标签和提交整理。点击版本号可以查看当时的安装包，点击「代码变化」可以查看具体修改。

## 开发中 · Mac 主窗口与使用引导

- **One Reset 在哪？** 以前要右键点菜单栏图标才能找到它。现在主窗口右上角也能直接打开 One Reset。两个入口共用同一个窗口，公开公告与账号常规重置时间仍分开显示。
- **那三条横线是做什么的？** 它们用来打开完整表格、编辑和导出功能。工具栏现在写明「详细工具」，点「返回概览」回到当前页的 SwiftUI 视图。原有编辑器和未保存更改提示都保留。
- **看清额度和费用。** 5 小时与每周额度分别显示百分比、进度条和重置时间。API 等效费用带「估算」标签，实际支出单独列示。紧凑窗口也能看清 Claude Code 的平台名称和占比。
- **减少查找和比对的时间。** 侧栏支持一键清空搜索，底部显示同步状态。最近活动、分析表和模型价格表统一了列对齐、分隔线和悬停反馈。最近 60 秒没有用量时会直接说明。
- **首次使用。** Mac 的三步引导改用 SwiftUI。可以切换语言、预览刘海上零到两个活跃工具的状态，或直接进入账号和同步设置。

用中、英、日、韩四种语言的示例数据生成 37 张预览，覆盖浅色、深色、1024 和 760 点宽的窗口。使用临时账本验证 Mac 导航、详细工具与返回路径，未改动已安装版本或真实账本。

## [1.6.0](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.6.0) · 2026-12-27

[Mac · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.6.0/Argus-AI-Usage-1.6.0-macOS-arm64.dmg) · [Windows · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.6.0/Argus-AI-Usage-1.6.0-Windows-x64.exe) · [代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.6...v1.6.0)

### 重大更新 · One Reset，重置前用好每一份额度

**为什么做这个功能？** 很多时候，我们知道今天用了多少 Token，却不知道剩下的额度还来不来得及用。比如今晚打算收工，代码审查排在明早，结果半夜平台临时重置，原本够跑完这轮审查的额度就这样过期了。

One Reset 把决定交给你。**先看重置时间，再看账号还剩多少，把值得做的任务放在合适的窗口里。** 如果只剩一点额度，先补几条测试。如果还很充裕，可以提前跑一轮代码审查，把下一轮额度留给明天的重构。

<p align="center"><img src="docs/images/one-reset-zh-CN.png" width="680" alt="One Reset 的 Mac 示例。左侧是上一次，右侧是下一次预告的截止时间"></p>

#### 从一条 Tibo 公告到三个独立来源

1. **先解决漏看临时重置的问题。** 原先的 5 小时和每周倒计时只反映账号常规周期。我们从 Tibo 的 Codex 公告开始，把公开时间线和只读 MCP 集成进 Argus，无需注册、配置 MCP 或提供 API 密钥。
2. **再解决时间的可信度。** 三个平台各用一个专门的第三方来源。每条公告可回到原始出处核对。某一站失败时，其他站照常工作，失败的来源保留最近结果并提示稍后重试。
3. **最后只留下两个时间。** 从 Mac 菜单栏或 Windows 托盘打开 One Reset，选择 Codex、Claude 或 Gemini。去掉表盘和重复入口，左边看「上一次」，右边看「下一次」。设置图标保持单色，工具保留品牌原色。

| 平台 | 公告来源 | 如何阅读 |
| --- | --- | --- |
| Codex | [Data: codex-reset.com](https://codex-reset.com/) | 优先看明确的生效时间。Tibo 说「8 点前」就保留「前」字。 |
| Claude | [Claude Resets](https://clauderesets.com/) | 需要手动使用的重置券单独提示。发券和自动恢复额度分开记录。 |
| Gemini · Antigravity | [AGY Resets](https://agyresets.com/) | 只看 Antigravity 的 Gemini 公告。概率、历史间隔和个人周额度都不用于推算下一次。 |

**时间怎么读？** 上一次缺少生效时刻时标明「公告时间」。只有日期就只写日期。下一次仅显示有明确时间的公开预告，其余写「尚未公布」。预告到期也不会自动判定恢复。公告可能只覆盖部分方案，实际剩余量请在「账号与额度」核实。Argus 不会替你消费 Token 或领取重置券。

**使用与隐私。** 三个提醒默认关闭，按平台分别开启。首次读取不提醒历史消息，后续有新消息才标未读。每个来源至少间隔 15 分钟检查，同一条消息重复出现不会反复提醒。查询不会携带本地用量、对话或账号凭证。开关和已读状态仅保存在本机。

### 账号与额度 · Gemini 接入 Antigravity

通过 Google 官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) 读取 Gemini 的 5 小时及每周额度。可切换已用和剩余，按官方时间核实，随时断开。旧版 Gemini CLI 的本地用量继续独立统计。子代理日志补齐或修正 Token 后，同一请求只计一次。

### Windows 实时栏随工具活动出现

Windows 实时用量栏位于屏幕左下角、任务栏上方，展开时向右上方延伸。只统计本机正在活动的工具，同一个工具的会话合并显示。超过两个工具时，按当天累计 Token 选前两个。悬停预览，点击展开。展开后可切换最近七天的 Token 和请求次数。没有活动时自动隐藏，可在「设置 → 通用」关闭。

在小屏幕上放大系统界面后，实时栏可用的空间也会变小。测试发现部分按钮会被裁掉。现在先调整图表高度，空间仍不足时再缩放内容，左边和底边的位置保持不变。

### 两个平台的界面各自适配系统

- Mac 主窗口使用 SwiftUI 分栏、SF Symbols 和 Swift Charts。macOS 26 及以上可使用系统玻璃效果。搜索优先显示名称匹配的页面，可用上下键和回车选择。保留原有的刘海入口，部分编辑和导入操作仍由内嵌页面完成。
- Windows 简化窗口边线和侧栏图标。安装包、任务栏和可执行文件统一使用同一个扁平标志。
- 两个平台的设置和导航采用单色图标，AI 工具和模型保留各自的品牌图案和颜色。

### 客户端已登录，为什么还有同步提醒？

桌面客户端登录、官方额度、日志读取和设备之间交换文件分属不同步骤。已找到的情况包括官方客户端返回的日期格式不同、已登录但需要确认查询目录、会话索引存在但没有实际用量，以及 OneDrive 本机写入失败时跳过了另一台设备的记录。

现在可以直接从提示进入对应的设备同步或数据来源设置。即使本机写入失败，也会尝试接收另一台设备的数据。单独的会话索引无法还原每次请求消耗的 Token，Argus 会说明还缺哪些记录。

### 手动同步刚完成，下一笔用量也能及时发出

手动同步和自动同步恰好撞在一起时，自动检查发现数据已经发出，仍会让下一笔用量等满一轮。现在只有实际发起同步才会开始计时。用同一台 Mac 上的两个独立账本和临时共享目录测试，反向同步从约 13.6 秒缩短到约 2.3 秒。连续三轮都核对了两端总量，也确认关闭同步后只显示本机记录。

### 从这一版开始，只维护两个安装包

- **Mac** 继续支持 macOS 14 及以上的 Apple 芯片机型。通用版 1.5.6 在 Apple 芯片上可直接检查更新。手动安装和应用内更新共用同一份签名校验的 DMG。
- **Windows** 继续支持 Intel 和 AMD 的 x64 电脑。1.5.6 x64 专用版可直接在主窗口更新。旧通用版或 x86 版会按旧文件名查找更新，需要退出后[在原位置安装一次 x64 版](docs/GUIDE.zh-CN.md#获取桌面更新)，保留账本，后续恢复应用内更新。
- Intel Mac、Windows ARM64 和 32 位 Windows 保留 [1.5.6 历史下载](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6)，停止提供新版本。

**验证范围**　160 项自动化测试通过。最终的 Apple 芯片 DMG 通过只读挂载、主窗口和双向同步测试。Windows x64 客户端通过主窗口与安装测试。旧版 x64 更新器能核实新安装包的签名清单和哈希值。三家公告站点分别实测，Google 官方客户端在 Mac 只读核实。两端界面覆盖中、英、日、韩。测试账本间交换使用临时目录，未计入个人网盘实际传输耗时。

## 2026-12-27

### [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) · 旧安装位置也能升级

早期 Windows 版本的默认目录和新版不同，更新器可能找不到已安装的应用。现在会识别旧版默认位置并校验安装内容，保留原来的安装目录。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.5...v1.5.6)

### [1.5.5](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.5) · 只装桌面应用也能统计

Windows 增加对 Codex 和 Claude 桌面版内置工具及本机用量目录的识别，登录返回后重新核实额度。只统计本机 Token 时无需另装命令行。主窗口增加退出入口，更新中断后可以重试。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.4...v1.5.5)

### [1.5.4](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.4) · 少传文件，在应用里完成更新

为减少网盘处理大量小文件的等待，OneDrive 改为合并传输历史和增量记录。同步卡住时也可以断开。Windows 新版本提示移入主窗口，下载并校验完成后可以直接选择「立即重启」。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.3...v1.5.4)

### [1.5.3](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.3) · 区分本机写入和对端收到

文件写入同步文件夹后，网盘可能仍在排队。设备同步分开呈现本机写入、网盘上传和另一台设备的记录，便于判断卡在哪一步。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.2...v1.5.3)

### [1.5.2](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.2) · Windows 使用独立桌面窗口

仪表盘从浏览器迁入 EXE 自带的 WebView2 窗口，改用进程间私有通道，取消浏览器端口。安装时可选择磁盘与目录，增加网盘路径检测。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.1...v1.5.2)

### [1.5.1](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.1) · 合并重复弹窗

Mac 菜单栏与刘海共用一个用量面板，取消重复的白色弹窗。加入 Mac 与 Windows 的签名更新检查。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.5.0...v1.5.1)

### [1.5.0](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.0) · Argus AI Usage 正式版

AI Meter 更名为 Argus AI Usage。Mac 加入按工具显示的实时刘海，仪表盘将相关功能归入同一入口。提供中、英、日、韩界面和首次使用指引。[代码变化](https://github.com/ws0325/argus-ai-usage/compare/v1.4.1...v1.5.0)

## 2026-12-26

- [1.4.1](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1)　提供 macOS 和 Windows 通用安装包，减少选错处理器架构的问题。
- [1.4.0](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.0)　加入 Windows 托盘、首次启动历史补扫和可选的跨设备同步。

## 2026-12-25

- [1.3.3](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.3.3)　每月重复导入时，完全相同的请求跳过，同一请求修正了 Token 就替换并重新计价。中文界面改用万、亿等单位。
