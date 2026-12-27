# Argus AI Usage 迭代记录

这里记录每次改动的起因、用户能看到的变化，以及验证到哪一步。历史版本根据仓库标签和提交整理。点击版本号可以查看当时的安装包，点击「代码变化」可以查看具体修改。

## 未发布

### 重大更新 · Tibo 的 Codex 临时重置提醒

有时 Codex 会在常规周期之外恢复额度。原来的 5 小时和每周倒计时看不到这类临时变化。Argus 加入可选的公告提醒，方便你判断何时值得再查一次账号。

- 在「设置 → 扫描与提醒」开启。首次读取用来确定起点，后续新公告才提醒。
- 查看公告时间和 Tibo 原帖。只有来源明确提供实际生效时间时才显示，未确认的消息会单独标注。
- 公告和个人额度分开。Argus 保留官方客户端返回的额度与重置时间，绝不会根据公告把个人用量清零。
- 默认关闭。开启后直接读取第三方公开时间线，不需要注册或提供个人账号，查询中不携带用量记录。数据来源为 [Data: codex-reset.com](https://codex-reset.com/)，详见[开发接口说明](https://codex-reset.com/developers)。

实测公开时间线存在「有公告时间、尚无生效时间」的记录。两者分开显示正是为了处理这种情况。

### 并行使用几个工具时，怎样少看一个窗口？

Windows 实时用量栏位于屏幕左下角、任务栏上方，展开时向右上方延伸。只统计本机正在活动的工具，同一个工具的会话合并显示。超过两个工具时，按当天累计 Token 选前两个。悬停预览，点击展开。没有活动时自动收起，可在「设置 → 通用」关闭。

### 两个平台的界面各自适配系统

- Mac 主窗口向 SwiftUI 迁移。优先使用系统图标、侧栏、搜索、图表与系统材质。保留原有的刘海入口。
- Windows 简化窗口边线和侧栏图标。安装包、任务栏和可执行文件统一使用同一个扁平标志。

### 客户端已登录，为什么还有同步提醒？

桌面客户端登录、官方额度、日志读取和设备之间交换文件分属不同步骤。已找到的情况包括官方客户端返回的日期格式不同、已登录但需要确认查询目录、会话索引存在但没有实际用量，以及 OneDrive 本机写入失败时跳过了另一台设备的记录。

**验证边界**　测试会话和临时网盘目录可以复现这些情况。出现全局同步提醒的那台 Windows 电脑当时已关机，具体触发原因尚未确认。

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
