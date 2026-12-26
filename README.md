[English](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/README.md) · [简体中文](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/README.zh-CN.md) · [日本語](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/README.ja.md) · [한국어](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/README.ko.md)

# Argus AI Usage

**写代码时，抬眼就能看到哪款工具在工作、还剩多少额度、几点重置。** Argus 常驻 Mac 菜单栏，也可以把多台 Mac 和 Windows 的用量合在一起看。

![Mac 顶部展开的 Argus 额度面板](https://raw.githubusercontent.com/ws0325/argus-ai-usage/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/images/notch-zh-CN.jpg)

*1.5.0 预览。Mac 展示场景由图像工具生成，界面取自实际组件，使用示例数据。*

## 下载

**公开稳定版是 AI Meter 1.4.1**，保留原来的安装包名称。图片展示的是 **Argus AI Usage 1.5.0 预览版**。刘海浮层、四语引导和 GitHub 私有仓库同步是预览版新增的功能。

| 设备 | 下载文件 |
| --- | --- |
| **macOS 14+** | [Universal DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.zip) |
| Apple Silicon · M1, M2, M3, M4… | [arm64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-arm64.zip) |
| Intel Mac | [x64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-x64.zip) |
| Windows | [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x86.exe) |

[发布说明](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1) · [SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/SHA256SUMS-1.4.1.txt)

Mac 版采用本机签名，尚未经 Apple 公证。Windows 安装包未签名。打开前建议核对 SHA-256。

## 不离开编辑器，也能看用量

![悬停查看两个活跃工具](https://raw.githubusercontent.com/ws0325/argus-ai-usage/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/images/hover-zh-CN.png)

- **一个工具占一个位置。** 同时开几个 Codex 会话也只占一边。三个以上工具同时活跃，只显示其中今天累计 Token 最多的两个。空闲时自动收起。活跃状态依据近期本机记录，长时间没写日志的任务可能暂时消失。
- **悬停预览，点击展开。** 左右键切换额度、Token 和 API 等效费用。额度页按 **C** 或按住 ⌘ 点图表，切换进度条、圆环、点阵、刻度和本次运行的实测曲线。按 Esc 收起。
- **没有刘海也能用。** 按住 Option 点菜单栏图标，或在 Argus 处于前台时按 ⌥⌘I。

## 额度、用量和账单分开看

![总览中的用量趋势、计价覆盖率和账号额度](https://raw.githubusercontent.com/ws0325/argus-ai-usage/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/images/usage-zh-CN.png)

**侧栏只有六项。** 在「总览」看实时活动，在「用量分析」按模型或项目查看细节，在「费用」记录订阅或核对账单。登录和重置时间归入「账号与额度」，导入、备份和同步归入「数据管理」。外观、语言和提醒都在「设置」。按 **⌘F** 搜索「预算」「汇率」或「GitHub」就能直达对应页面。

| 想知道什么 | 看哪里 |
| --- | --- |
| 什么时候恢复额度？ | **账号与额度** 通过 Claude Code 和 Codex 官方客户端核实，可切换已用或剩余，并显示账号返回的重置时间。无需运行 Orca。 |
| 今天一共用了多少？ | **Token** 汇总本机记录和导入的用量，可按模型、项目、设备查看。完全重复的记录直接跳过。同一请求有稳定标识且用量有变化时，用新分项替换并重算费用。 |
| 换成按 API 计费值多少钱？ | **API 等效费用** 按记录中的输入、输出和缓存分项套用对应模型报价。缺少报价的部分会反映在计价覆盖率中。订阅费只在实际支出里记录。 |

上下文占用、额度百分比和五小时窗口都无法还原缺失的云端 Token。能导出实际用量时，可[按说明导出](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/Claude云端用量导出.txt)后导入。[支持的工具与文件格式](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/PLATFORMS.md)

## 第一次使用

1. 全新账本自动补扫支持的本机历史记录，包括 Codex 归档。查看本机用量无需登录。在「设置 → 通用 → 使用引导」可重新查看引导，也可以切换中文、英语、日语和韩语。
2. 想看订阅额度时，通过 Claude Code 或 Codex 官方客户端登录，在「账号与额度」点「连接并核实」。账号连接是可选的。
3. **跨设备同步默认关闭。** 在「数据管理 → 设备同步」选择同一个 OneDrive、iCloud Drive、Google Drive 或私人同步目录。也可通过 [GitHub CLI](https://cli.github.com/) 各自登录，让不同账号对同一个已初始化的专用私有仓库拥有读写权限。无需自建服务器。

同步文件只包含时间、工具、模型、Token 分项和用于去重的标识等用量信息。对话、代码、凭证、项目名称、账单和账号额度不会写入同步文件。数据经压缩，未额外加密。仓库协作者可以读取，断开后 Git 历史仍会保留。不要把运行中的账本直接放进网盘。

## Mac 实测占用

Argus 1.5.0 预览版在 Apple M1 Pro、32 GB、macOS 27.2.1 上的平均值。前两行使用同一套 1,000 份模拟日志，各约 6 分钟，无账号查询或设备同步。第三行是已安装的新版主窗口，使用实际账本，期间有编程工具活动，约 3 分钟。

| 使用状态 | CPU | 内存 | CPU 功率 |
| --- | ---: | ---: | ---: |
| 菜单栏静置，优化前 | 0.159% | 61.2 MiB | 1.981 mW |
| 菜单栏静置，优化后 | 0.057% | 55.8 MiB | 0.515 mW |
| 主窗口打开，构建 13 | 0.826% | 257.65 MiB | 3.769 mW |

CPU 100% 代表一个逻辑核心。统计包含本地服务和关联的 WebKit 进程。功率由 [macOS 的 CPU 能耗计数器](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md)计算，未计入屏幕或 GPU，不能直接换算整机续航。大批量导入、账号核实和保留编辑草稿都会影响占用。[实测方法与详细结果](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/PERFORMANCE.md)

## 从源码构建

主分支对应 1.4.1 稳定版。需要构建图中的 1.5.0 预览版，请使用 [预览版源码](https://github.com/ws0325/argus-ai-usage/tree/f5181189cb1019e2e827a5cfce7c059a9c307cff)。

建议使用 Node.js 24.24。依次执行 `npm ci`、`npm run check` 和 `npm test`。Mac 需要 Xcode 命令行工具，用 `npm run mac` 打包。Windows 需要 Go 和 NSIS，用 `npm run windows` 打包。切换版本前先退出旧版，新版会识别原账本。

[1.4.1 使用与构建指南](https://github.com/ws0325/argus-ai-usage/blob/ab5e2a71ddcce60bf63a00068a9febc2a0023442/README.md#桌面版功能) · [1.5.0 完整使用指南](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/GUIDE.zh-CN.md) · [架构与测试](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/ARCHITECTURE.md) · [反馈问题](https://github.com/ws0325/argus-ai-usage/issues)

[MIT](LICENSE) © 2026 ws0325。Mac 浮层交互参考 [CodexIsland](https://github.com/ericjypark/codex-island)，界面、图表和用量服务由本项目实现。[参考项目许可](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/mac/CodexIsland-MIT.txt) · [第三方声明](https://github.com/ws0325/argus-ai-usage/blob/f5181189cb1019e2e827a5cfce7c059a9c307cff/docs/THIRD_PARTY.md)
