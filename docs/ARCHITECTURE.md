# 架构、扩展和验证

## 改名兼容

QuotaWink 改变显示名。更新包按[平台分别命名](UPDATES.md)，以下标识用于访问已有数据或与旧客户端通信。

| 范围 | 固定值及用途 |
| --- | --- |
| Mac | `local.aimeter.desktop` 关联偏好、通知和单实例检查。`AI Meter main` 与 `AIMeterMain` 保留窗口及菜单栏位置。 |
| Windows | 默认目录 `$LOCALAPPDATA\Programs\Argus AI Usage`，原程序 `Argus AI Usage.exe`，自选目录从 `Uninstall\AIMeter` 恢复。Windows 版从 2.0.2 起显示 QuotaWink，保留原安装目录和可执行文件名。事件 `Local\AI-Meter-Open-v1` 与窗口类 `ArgusUsageDashboard`、`ArgusLiveUsage` 协调唤醒。沿用 `Argus AI Usage\WebView2` 和 `Argus AI Usage\Updates` 中的状态。 |
| 账本与同步 | 查找 `Argus AI Usage`、`.argus-ai-usage`、`AI Meter`、`.ai-meter`，保留受信任的 CLI 工作目录。旧设备继续交换 `Argus AI Usage Sync`、`AI Meter Sync` 和私有仓库的 `argus-ai-usage-sync`。 |
| 导入导出 | 备份标识 `argus-ai-usage-v1`、`ai-meter-v1` 和 `argus-ai-usage-claude.jsonl` 用于兼容旧文件。 |
| 运行与测试 | 保留 `argus.invalid`、`argus-live.invalid`、`argus:`、`argus-native`、`argus-*` 事件、`window.argus`、`argus.update.later`、`argus-ready` 和 `argus-sidebar`。沿用包名、Go 模块、网络客户端标识、临时目录前缀、冒烟输出及 `ARGUS_*`、`AIMETER_*`、`AI_METER_HOME`。测试必须验证 `argus-ai-usage-smoke-`、`argus-ai-usage-interactive-`、`.argus-ui-fixture`，防止读取真实账本。 |

## 跨平台文件交换测试

[跨平台测试](../.github/workflows/drive-exchange.yml) 使用独立的 Mac 和 Windows 运行环境。Mac 生成一份模拟用量，Windows 读取并返回自己的记录，Mac 再将其合并。中间通过 GitHub Actions 传递测试文件，不使用个人网盘或真实账本。该测试验证两端文件格式、目录选择和重复接收，不验证 Apple 的账户或传输服务。

## 桌面架构

系统交互由各平台自己的桌面程序负责。Mac 使用 SwiftUI 和 AppKit 处理菜单栏、刘海与主窗口。Windows 使用 Go 管理 Win32 窗口、托盘、实时栏和更新，在 WebView2 内呈现 React 界面。两端共用 TypeScript 和 Node.js 实现的账本、定价、去重与同步逻辑。这样，同一组历史记录在两端使用同一套规则计算，调整一边的窗口也不需要重写另一边的交互。

## 进程和数据流

- [mac/App.swift](../mac/App.swift) 负责 AppKit 窗口、非持久化 WKWebView、原生打开与保存对话框、启动和回收 Node 子进程。应用只接受本次本机服务地址，外部定价链接交给默认浏览器。命令行运行时没有 AppKit 外壳。
- [mac/Status.swift](../mac/Status.swift) 将 NSStatusItem 的点击交给同一个 MeterIsland。右键菜单提供导航、显示偏好、更新和退出。用量及账号变化由本机服务推送，每分钟补查跨日与过期窗口。无活动时释放面板内容。显示偏好保存在 UserDefaults。
- Mac 使用 [Sparkle](https://sparkle-project.org/documentation/) 验证绑定应用标识的更新源和 arm64 DMG。Windows 在 [updates.go](../windows/updates.go) 验证签名、版本、架构、长度及 SHA-256，退出时再次锁定并核对文件。[setup.nsi](../windows/setup.nsi) 等待旧进程释放服务，先解包再替换。发布步骤见[更新指南](UPDATES.md)。
- [server/index.ts](../server/index.ts) 在 Windows 桌面应用内使用管道，在 Mac 和命令行 Web 模式下通过回环地址提供本地 HTTP 服务。打包后只依赖 Node 标准库和内嵌依赖。React 客户端按版本增量拉取新事件，页面不可见时停止定时拉取。目录扫描由 worker thread 串行执行，重复触发合并。Mac 启动扫描完成后空闲 12 秒即释放扫描线程，后续扫描及其他平台的等待时间为 55 秒。服务通过标准输入管道感知父进程退出。WebKit 按需加载，关闭主窗口时释放，编辑中的表单和导入预览除外。
- [server/watch.ts](../server/watch.ts) 监听已启用的目录。对长时间保持打开的活动日志，另按设置的间隔核对文件编号、大小和修改时间。只有发生变化的来源才会触发增量读取。Claude 日志与桌面索引一起检查。索引文件未变时复用内存中的匿名标识和活动时间，每次重新匹配当前日志。手动刷新会跳过该缓存。不支持监听的目录按原间隔重试。默认每 5 分钟重建监听并补查，若设置的扫描间隔更长则按该间隔补查。Mac 对有系统监听且静置满 5 分钟的目录将备用检查间隔延至至少 45 秒，文件事件会提前触发检查。macOS 只在写入方关闭文件后才通知目录监听，所以[另外监听](../server/openFiles.ts)每个来源最近写入的 16 个日志文件，空闲时没有开销。未变更且无待重试任务的受监测来源跳过重复扫描。
- [server/store.ts](../server/store.ts) 使用 SQLite WAL。events 存放单调修订号、稳定主键、来源、事件时间和结构化 JSON。kv 存放应用配置、费用、汇率、价格、快照与用户命名。cursors 按来源和文件路径摘要保存检查点。数据和游标按文件事务写入，失败可重试。删除或修正用量后在同一事务内更新 epoch，前端重新装载全量数据。
- [server/scan.ts](../server/scan.ts) 按目录策略发现文件，不跟随扫描树中的符号链接。JSONL 按字节分块读取，用 inode、修改时间、读取位置和末尾摘要识别追加与替换。未完成的尾行延迟，合法末行即使没有换行也可读取。被截断或替换的文件重新解析，稳定主键防重。SQLite 上游使用只读连接、白名单列、更新时间和回看窗口。
- [server/parse.ts](../server/parse.ts) 是日志归一层。Adapter 是 [shared/types.ts](../shared/types.ts) 中目录注册表的键，统一入口为 normalize(key, record, cursor, device)。输出是可选用量、额度快照和错误标志。模型厂商按可识别型号前缀推断，服务商只取上游记录。原始标识经摘要处理，不依赖目录明文匹配项目。
- [server/import.ts](../server/import.ts) 处理 schema 校验、文件预览、导入和备份合并。[server/cloud.ts](../server/cloud.ts) 限定各平台地址、查询范围、鉴权头和分页。[server/gateway.ts](../server/gateway.ts) 单独监听用户主动启用的本机地址，转发普通 JSON 或 SSE 并提取末次 usage。
- [shared/pricing.ts](../shared/pricing.ts) 提供版本选择、分项报价和跨币种换算。原始事件不固化可变化的等效费用，生成报告时导出原始参考金额、命中的价格版本和汇率依据。[server/status.ts](../server/status.ts) 与主窗口共用计价函数，按时间边界、修订号、价格、币种和时区缓存汇总，仅将汇总数据传给菜单栏。
- [src/core.ts](../src/core.ts) 实现时区日期、汇总、分组和导出。dashboard、analysis、billing、connections 和 manage 分别承担总览、分析与报告、账单、连接和设置。共享页面的图表以 SVG 绘制，使用实际样本。无记录的时间桶不代表平台保证零用量。图上空白时间在趋势线中按基线连接，悬浮显示缺失。应用不调用外部 AI 进行分析。

## Dashboard 导航与布局

[Mac 主窗口](../mac/Dashboard.swift) 的分栏、搜索、前进后退和工具栏由 SwiftUI 与 AppKit 负责。[页面映射](../mac/DashboardPages.swift) 将十九个页面目标归入七个侧栏入口，总览中的明细分组与花费中的汇率仍可直接打开。[窗口宿主](../mac/DashboardWindow.swift) 在系统玻璃上放置透明的非持久 WKWebView。[页面入口](../src/mac/app.tsx) 使用同一份账本和导航状态渲染总览、One Reset、会话、分析、账单及设置。Windows 不注册 Mac 消息通道。

[窗口模型](../mac/DashboardModel.swift) 只接收导航与工具栏所需摘要，按需向页面发送动作。关闭窗口前检查草稿，释放网页后保留待打开的目标。[本机提醒](../mac/DashboardReminders.swift) 对相同窗口去重，在测试中隔离通知中心。预览只使用 [模拟数据](../scripts/fixture.mjs)，由 [独立宿主](../mac/Tests/DashboardPreview.swift) 采集本进程的窗口与绘制桌面。

### Windows 与浏览器导航

[dashboard.oui](../src/dashboard.oui) 使用 [OpenUI](https://github.com/thesysdev/openui) 描述七个入口、页面归属和总览、模型、项目页的面板排列。[构建插件](../scripts/dashboardLayout.ts) 用官方解析器和本地组件定义校验页面及面板，拒绝未知、缺失、重复或未解析的项目。应用只接收静态布局数据，无需模型、密钥或在线服务。工具链的许可见[第三方声明](THIRD_PARTY.md)。

[导航](../src/navigation.ts) 将固定快捷键和搜索词映射到同一组页面。[侧栏](../src/sidebar.tsx) 按两个分区列出七个入口，内容区顶部的标签切换同组页面。搜索只使用界面文案。窗口内的返回和前进历史保留最近 40 项，切换页面时检查待保存的同步或扫描设置。

### Windows 实时栏

[实时栏宿主](../windows/live_host_windows.go) 将独立的 WebView2 窗口放在主屏幕工作区左下角、任务栏上方。[定位逻辑](../windows/live_layout.go) 按 DPI 换算尺寸和边距。悬停预览、点击展开，主屏全屏时暂时隐藏。窗口使用内嵌的[本地页面](../windows/live.html)，没有额外的 HTTP 监听器。

[汇总服务](../server/status.ts) 按今日 Token 选出最多两个活跃工具，只传工具级汇总、近七日数据和有效的官方额度。窗口不接收会话 ID、模型明细或账号凭证。[子进程](../windows/live_process_windows.go) 按需创建，无活动时隐藏，持续空闲约 12 秒后释放。关闭实时栏不影响账本扫描。

## 桌面启动与设备同步

[desktop.ts](../server/desktop.ts) 只在桌面端的空白配置中执行一次目录发现。已存在事件或数据源选择时保留原配置。[Windows 托盘](../windows/main_windows.go) 使用命名事件转发重复启动，唤起同一个 [Win32 窗口](../windows/dashboard_windows.go)。WebView2 的静态资源由宿主按白名单提供，界面和托盘通过[私有管道](../windows/pipe.go)与 Node 子进程交换数据，桌面总览不启动 HTTP 监听器。关闭管道会结束子进程。安装向导可选择程序目录，更新沿用已注册的路径，账本独立保存。

### 桌面安装包

- [运行时清单](../scripts/runtimes.mjs) 固定各平台的 Node.js 版本与 SHA-256，下载和缓存复用时都会校验。从 1.6.0 起，两个发布目标为 macOS 14+ 的 Apple 芯片 Mac 和 Windows x64，均内置 Node.js 24.24.0。
- [Windows 打包](../scripts/windows.mjs) 核对托盘程序与 Node.js 的 PE 架构均为 x64。[NSIS 安装器](../windows/setup.nsi) 只接受原生 x64 系统。安装与卸载均检查同一个运行事件，防止覆盖正在使用的程序文件。
- [Mac 打包](../scripts/mac.sh) 编译 arm64 主程序，连同 arm64 版 Node.js 签名并封装成 DMG。[安装检查](../scripts/mac-smoke.sh) 只读挂载 DMG，验证应用签名、可执行文件架构和「应用程序」链接，并使用临时账本进行启动测试。
- 两个平台都只打包发行文件。测试环境从同一次构建中下载相同的安装包，分别在对应架构上验证。跨设备测试只使用临时目录和合成日志。

### 设备同步

[deviceSync.ts](../server/deviceSync.ts) 在扫描线程内运行。传统文件格式按本机实际记录数分组，每片最多 2,000 条。文件按设备和分片命名，先写临时文件再原子重命名。只发布本机 events。未变化时跳过重写，普通追加只更新受影响的片，修正或删除事件后重新发布。远端文件检查文件名、大小、解压上限、内容字段及版本顺序，单片成功后事务替换 peer_events。缺失、损坏或旧版本保留上次有效值并提示。网盘可以延迟、乱序交付，各片之间不保证同一时刻可见。

[combined.ts](../server/combined.ts) 对 Claude 使用请求标识摘要，对其他来源使用稳定事件标识摘要。相同请求只保留最近一次手动修正的分项，时间相同时按设备标识稳定归属。修订时间依赖设备时钟，建议开启系统自动校时。缺少稳定标识时无法保证跨来源去重。原始记录归属和重复项分配可能不同。主窗口与菜单栏共用合并视图，采用当前设备的计价配置。备份仍只导出本机账本。

[drivePacks.ts](../server/drivePacks.ts) 为 OneDrive 发布每台设备的历史包和增量文件。自选目录会检查 OneDrive 环境变量、路径与本机已有的新格式文件，避免切换入口后退回旧分片。历史包最多 25,000 条，增量文件保存最多 2,000 条新记录及历史包的 SHA-256。接收方校验后在一次数据库事务中应用整组变化，保留乱序交付时的上次有效值。旧分片不主动删除。配置变化时更换同步标识，阻止旧任务写回已断开的连接。

[githubSync.ts](../server/githubSync.ts) 调用已登录的 GitHub CLI。验证仓库的可见性、写权限、用户与仓库标识，随后按设备传输分片。用户切换 GitHub 账号后需要重新确认权限。网盘目录和私有仓库复用同一套分片校验和合并规则。同步默认关闭，停用不会删除远端文件或历史提交。

[自动交换](../server/driveWatch.ts) 在目录模式下合并短时间内的连续写入。定时器执行前再次检查已发布的版本号与修订标记。若手动同步或接收另一台设备的数据时已发布该版本，直接返回，不消耗下一轮的 15 秒发送间隔。[定时测试](../tests/driveWatch.test.ts) 覆盖手动与自动同步重叠的情况。[双端测试](../scripts/device-pair.mjs) 在两个独立服务之间检查去重、修正、双向自动送达与关闭同步。超时会列出写入端、预期和两边的 Token、检查与写入时间和错误标记。

### 同步诊断

[主窗口](../src/main.tsx) 将服务连接、扫描任务、设备交换和单个来源的读取错误分开。任务未完成时仍可查看上次提交的账本。点状态进入设备同步或数据来源，服务断开时重试读取。[目录监听](../server/driveWatch.ts) 结合文件事件与每分钟复查，GitHub 模式约每 45 秒检查一次。本机写入、网盘上传和远端成功读入是三个不同阶段。「同步对账」依据本机实际接收的数据统计。

## Mac 实时浮层

[活动检测](../server/activity.ts) 与统计分开。仅近期本机活动决定哪些工具可以出现，历史补扫、异机导入、归档记录和额度轮询不会单独点亮灵动岛。最近一分钟的用量统计、工作结束时间 `activeUntil` 和会话列表显示期限 `leaseUntil` 各自独立。正常完成后提示 8 秒，随后在列表中显示待命，从完成起共保留 6 分钟。中断后保留 3 分钟，确认进程退出后最多保留 12 秒。

本机日志按请求写入，无法反映每个 Token 的生成时刻。`tokensPerSecond` 取本轮累计输出 Token 除以对应的累计工作秒数。客户端记录了请求耗时就采用该值，估算间隔时扣除工具执行和等待用户的时间。小于 200 毫秒的间隔并入下一段。同一请求的多行只记一份 Token，后续更正替换原数值。新一轮同时清零两项。灵动岛收起态、悬停预览及额度标签只显示状态。展开的实时会话、Mac 主窗口及 Windows 会话列表只在工作中且有读数时显示本轮平均速度。最近 60 秒的统计单独计算。

在本机隔离目录运行官方 Codex 客户端，只核对事件元数据，确认 `task_started` 能标记一轮开始。没有结束事件的该轮思考，最后写入后允许静默 10 分钟。结束事件、进程退出或超时都能终止思考。没有开始事件时仍为 25 秒。进程存在、读取面板或定时查询都不能延长时限。

[模型](../mac/IslandModel.swift) 合并同一工具的多个会话，按先左后右保留正在工作或待确认的工具。只有同时到达时才比较今日 Token。已完成只能保留原有位置 8 秒，暂停和等待立即退出。智能和仅运行时在空闲时释放两侧空间。始终显示按用户选择排列。文字逐侧量宽，同一轮只增不减。[状态灯](../mac/IslandHalo.swift) 预绘环线和光晕，只对透明度做动画。尺寸与颜色见[设计约定](DESIGN.md#mac-灵动岛)。

[控制器](../mac/IslandController.swift) 在屏幕变化时重新选择显示器。无可见内容时释放视图、定时器和灯光图层，仅保留透传鼠标点击的跟踪区。智能模式空闲时允许悬停预览默认工具，仅运行时空闲不预览。样式设为“隐藏”时可悬停预览后点按展开，或点击菜单栏图标。[显示菜单](../mac/App.swift)的 ⌥⌘I 只在 QuotaWink 位于前台时生效。应用不注册系统级快捷键，也不监听全局按键。每次展开先显示额度，再按需切换用量与费用或实时会话。[额度曲线](../mac/IslandCharts.swift)只在内存保留本次运行的采样。[组件测试](../mac/Tests/IslandTests.swift)与[空闲测试](../mac/Tests/Idle.swift)使用合成数据。

## 账号查询与菜单栏

### 桌面多账号

[迁移](../server/accounts.ts)在一个事务中将账号结构从 v2 升到 v3。旧的已连接账号保留为系统账号，标识为 `default`。每个平台最多 3 个，含系统账号和 2 个额外账号。系统账号标识固定，用户可以另选默认账号。[本机账号数据](../server/profiles.ts)在同一事务中保存 `accountProfiles` 和默认账号的读数 `accounts[provider]`。默认账号未连接时清空对应读数。各账号分别保存更新时间、有效性、窗口和手选套餐。

- Mac 和 Windows 的账号管理界面使用 `/api/state` 中的 `accountProfiles` 和 `checkingSlots` 展示多行。其他页面、原生状态汇总 `/api/status`、灵动岛、One Reset、提醒及账单按工具读取默认账号。备注和账号列表不进入这些展示。识别套餐只能建议填写账单，不能代替用户确认付款。
- `POST /api/account-slot-add` 接收平台与 1 至 24 字符备注。服务拒绝同平台重复备注、邮箱、路径等内容。成功只返回平台与本机随机 ID，不启动登录。页面收到 ID 后通过原生桥发送 `{ provider, slotId }`。登录路径由原生端独立构造。未完成登录可在原行重试或移除。
- `account-slot-check` 传 ID 刷新一行，省略则刷新该平台所有已连接账号。登录返回附加 `afterLogin: true`。同一账号合并重叠请求，登录后可撤销旧查询。改备注、设为默认、移除与 Gemini 手选套餐分别使用 `account-slot-rename`、`account-slot-primary`、`account-slot-remove` 和 `account-slot-plan`。
- 系统账号沿用原登录。额外账号使用 `<数据目录>/profiles/<provider>/<id>/`，ID 由 6 个随机字节生成，必须匹配 `^[a-f0-9]{12}$`。平台限定为 `codex`、`claude` 或 `gemini`。逐级使用 `lstat`、`realpath` 校验目录、所有者和权限，Unix 目录为 `0700`。拒绝符号链接和越界。创建、启动客户端和移除前都要检查。断开系统账号只停止查询。移除额外账号先取消该账号的查询，仅清除其独立目录和账号记录，不能改动官方客户端的系统登录。
- Mac 和 Windows 在登录额外的 Codex 账号时使用独立的 `CODEX_HOME` 和 `cli_auth_credentials_store="file"`。移除目录时一并清除该目录中的登录文件。系统账号保留原配置。
- [Claude](../server/claude.ts) 用 `CLAUDE_CONFIG_DIR` 分开登录，额度查询使用独立的 `Quota/<id>/` 工作目录。添加或重新登录额外账号前，在新建的私有空目录检查 `claude auth status --json`，仅当 `loggedIn` 明确为 `false` 才允许继续。移除先等当前查询进程结束，在同一队列中用当前客户端和新空目录再次确认登录相互独立，防止旧账号或更换客户端后误退出系统登录。随后在已校验的额外账号目录执行 `claude auth logout`，同目录复查登录状态。仅确认已退出才删除，失败或超时保留账号。缺少客户端时仅允许删除从未连接的账号。旧记录已有核实时间但登录历史不明时，保留账号并提示安装客户端。不对系统账号执行退出，不直接操作钥匙串。
- [Gemini](../server/gemini.ts) 在临时空 `HOME` 限时检查 `agy --no-server` 和登录隔离。只有退出码大于零且整段输出为一行明确的未登录提示才可继续。接受 `not signed in` 和 `not signed in; run 'agy login' to sign in`，后者也可带 `Error: ` 前缀。命令名或路径须以 `agy` 结尾。拒绝企业登录、附加诊断和多行输出。首次登录后再检查一次，始终不调用 Gemini 的退出命令。无法确认 Claude 或 Gemini 的登录相互独立时，返回 `multiAccountSupported: false`，允许手动记录。
- 登录材料由官方客户端管理。应用不采集邮箱、头像、登录令牌或凭证文件内容，页面不接收登录目录路径。`profiles/`、账号列表及私有路径均不进入应用备份、设备同步、网盘整包及增量、GitHub 分片、日志或诊断输出。自选扫描或同步目录不能与账号目录重叠。不要将整个数据目录用作交换目录。
- 仅已连接、已更新且有未到期窗口的账号参与可用性判断。所有有效窗口已用比例都小于 85% 才算可用。比较剩余量时先看用量最高的窗口，再看 5 小时窗口。过期和失败都不能沿用旧额度。历史快照不参与当前读数。
- 默认账号按选定的 5、15 或 30 分钟周期与下次窗口重置时间中较早的一项刷新。其余账号的定时刷新至少间隔 30 分钟。“仅手动”停止周期查询。打开多账号页、手动刷新、登录返回或公开重置确认另行触发。Codex、Gemini 各最多 2 个并发，Claude 串行，切换账号间隔至少 1.5 秒。
- [重置记录](../server/resetInbox.ts)仅比较同一账号 ID 的同一窗口。由 91% 切至另一账号的 6% 不产生重置、历史或通知。默认账号选择不切换官方客户端的登录。静音键对系统账号沿用 `platform|name|minutes`，额外账号使用 `platform|id|name|minutes`，只将真实账号窗口的本机 ID 纳入键。

[服务测试](../tests/accountProfiles.test.ts)和[页面检查](../scripts/mac-profile-check.mjs)采用隔离客户端与合成账号。验证真实额外账号仍需用户在官方客户端登录。

### 官方客户端与额度

[claude.ts](../server/claude.ts) 参考了 [CodexBar 的 CLI 数据来源说明](https://github.com/steipete/CodexBar/blob/main/docs/claude.md) 和 [ClaudeStatusProbe](https://github.com/steipete/CodexBar/blob/main/Sources/CodexBarCore/Providers/Claude/ClaudeStatusProbe.swift) 的隔离目录思路，独立实现非交互查询。先以系统用户身份运行官方认证检查，仅对 Claude 订阅执行内置命令。查询在应用数据下的私有 Quota 目录运行，关闭项目设置、会话持久化、用户钩子、工具和 MCP，限定环境、输出上限和超时。解析额度行中的日期、时间和时区，兼容 Windows 客户端仍返回本地时区的情况。忽略会话费用、插件和建议等其余文字。程序不操作终端信任提示，不访问浏览器 Cookie 或钥匙串。登录由客户端处理。

[gemini.ts](../server/gemini.ts) 查找 Google 的 Antigravity CLI，核对客户端支持的命令，在临时目录调用 `agy usage --json`。只接收 `gemini-5h` 和 `gemini-weekly` 的有效剩余比例和未来重置时间。Google 登录交给官方客户端。Mac 首连、手动刷新、可执行文件变化或上次尝试超过 24 小时后，在核对命令行参数且额度读取成功的前提下，通过 [geminiPlan.ts](../server/geminiPlan.ts) 在临时空目录调用系统 Expect。一次性设置的状态栏命令仅通过本机私有套接字回传套餐名。8 秒内未返回时终止本次进程组，必要时再等 2 秒强停。没有终端支持、回调失败或超时都不影响已读取的额度。旧版 Gemini CLI 的本地日志走独立扫描流程，重复写入同一请求时按标识修正。

macOS 状态栏和 React 共用账号结果。已连接时本机日志和旧版账户窗口不参与该账号的额度展示。本地 Token 的折算仍使用独立的价格引擎。CodexBar 的 MIT 许可项目仅作开发参考，发行包未嵌入其可执行文件。

### One Reset · 三个独立的公开消息源

[Mac 的 One Reset 页面](../src/mac/reset.tsx) 和 [Windows 托盘对话框](../src/oneReset.tsx) 使用同一份[消息结构](../shared/resetFeed.ts)。默认都不查询，按平台单独开启。[调度与缓存](../server/resetFeed.ts) 共用一个计时器，各来源独立保存上一次、预告、已读状态和重试时间。状态留在本机 SQLite，不参与设备同步。

| 来源 | 请求和判断 |
| --- | --- |
| [Data: codex-reset.com](https://codex-reset.com/) | 首次用 [REST 时间线](https://codex-reset.com/developers)读取详细记录。后续内置 MCP 读取 `get_reset_timeline`。Mac 还通过 `get_reset_forecast` 读取已确认的 `last_reset_at` 和 Tibo 原帖的 `official_signal`，忽略预测概率。缺少详情时再通过同一来源的时间线核对。 |
| [Claude Resets](https://clauderesets.com/) | [JSON Feed](https://clauderesets.com/feed.json) 中的自动重置和手动重置券分开处理，只有日期的记录不补时分。 |
| [AGY Resets](https://agyresets.com/) | 从 [Antigravity 状态](https://agyresets.com/api/v1/status) 中读取重置记录和明确预告。忽略概率和历史间隔。 |

[来源适配器](../server/resetSources.ts) 限定站点与链接。请求不携带账号及用量，禁止跳转，超时 10 秒，响应上限 1 MiB。各来源最短检查间隔 15 分钟，支持条件请求与失败退避。单个站点失败时保留已知结果，其他站点可继续刷新。

首次成功读取只建立基线。公开时间不写入个人额度。明确的「最晚于」保留截止语义，无预告时不外推。[Mac 公告时钟](../src/mac/publicReset.ts)在预告到时切换显示，并单独标明「等待平台确认」。原定时间在本机保留，确认后按生效时间或明确标注的观测时间计算偏差。没有这两个时间时不推算偏差。确认后展示一天，之后仍可在「上一次」查看历史。平台出现新确认的公开重置后，额外刷新该平台所有已连接账号，包括选择“仅手动”的账号。预告、倒计时归零和重复通知都不触发这次查询。

构建服务后运行 [离线管道测试](../scripts/reset-feed-check.mjs) `node scripts/reset-feed-check.mjs`，使用临时账本和模拟时间线验证各来源开关、基线、提醒、已读与停用。[Windows 界面测试](../scripts/windows-reset-ui.mjs) 覆盖四种语言、明暗主题、预告过期和重试。

## 动画和后台开销

[原生浮层](../mac/IslandMotion.swift) 在切换前后各调整一次窗口大小，过渡期间由 Core Animation 插值外形和内容透明度。遇到连续操作时从屏幕当前呈现的轮廓开始，只有最后一次过渡能完成清理。用户启用减少动态效果时直接切换。动画结束后不保留逐帧计时器。

- 在支持图形会话的 Mac 上执行 `ARGUS_TEST_MOTION=1 AI_METER_ISLAND_RENDERS=.build/notch bash scripts/island-test.sh`。测试窗口使用合成数值，在桌面下方独立运行。核对悬停、展开、打断、关闭、外接屏、无动画路径和两倍分辨率黑色边缘。
- 用 `ARGUS_TEST_IDLE=1 bash scripts/island-test.sh` 检查三种样式空闲一分钟。测试要求没有挂载内容、定时任务、灯光图层或动画回调。另可在隔离的图形会话加入 `ARGUS_TEST_POINTER=1` 检查真实指针路径，或在支持的系统上加入 `ARGUS_TEST_GLASS=1` 检查实际窗口的玻璃。逐项验收标准见[开发规则](../AGENTS.md)。
- 关闭主窗口时，[桌面程序](../mac/App.swift) 检测编辑表单、导入预览和未完成操作，保留草稿以支持重新打开。如果表单有未保存输入，关闭窗口后可能仍有 WebKit 进程。日常查看完总览且没有草稿时，应用会卸载页面。

## 添加适配器

1. 在目录注册表增加工具名、相对路径和支持格式，标明数据范围。完善程序检测，审查能否纳入桌面首次扫描范围。
2. 在扫描层限定可读目录和文件名。数据库来源只选择必要的列，定义可靠的更新时间和回看规则。不要扫描登录配置或打印原始行。
3. 增加 normalize 分支，确定当次与累计计数、缓存口径、思考 Token 口径、来源特有的唯一键和缺失字段行为。不同提供商使用同一型号时保留独立服务商字段。
4. 用独立样本覆盖空文件、乱序、重放、并发会话、历史归档和损坏行，验证金额与参考报价。更新接入矩阵，明确实机验证状态。
5. 新增远端服务必须单独核对官方认证、用途和金额单位，保留一次性授权与固定目标限制。不能从 OpenAI 对话兼容推断账单兼容。

## 1.5.0 本地验证

以下验证记录对应当时的发行范围。Intel Mac、Windows x86 和 Windows ARM64 的旧安装包保留在 [1.5.6 历史发行版](https://github.com/ws0325/quotawink/releases/tag/v1.5.6)。

- 通过 75 项自动测试、类型检查、生产构建及四种语言的独立 Swift 组件测试。覆盖首次引导、跨设备冲突修正、静态文案、缓存失效和浮层交互。GitHub 交换使用模拟接口和三份临时账本。
- 对四种语言的 100 个静态界面状态逐一检查 390、760、820、1024、1440 像素五种宽度。交互测试覆盖六个侧栏入口、17 个页面、网关详情、快速搜索、键盘操作和未保存更改。示例图片均使用合成数据。
- `node --expose-gc --import tsx scripts/bench-status.ts` 使用临时账本。首次读取后，用 12,000 条记录做 5 组各 500 次无变化读取。在 Apple 芯片 Mac、Node 26.13.0 下，单次平均 CPU 时间的组间中位数从 236 微秒降到 51 微秒。此项只测汇总函数，不代表整款应用的常驻 CPU 或内存。
- 已在 Apple M1 Pro 上安装并打开 1.5.0（构建 13）。原账本、界面语言和显示币种保留。刘海及菜单栏弹窗沿用构建 12 的原生实现。CPU、内存和进程 CPU 功率的测试条件见[Mac 实测记录](PERFORMANCE.md)。
- 对单架构 ZIP、通用 ZIP 和通用 DMG 分别执行 arm64 和 Rosetta x86_64 测试。六轮均在 WebKit 中切换了六个入口和 17 个页面，检查文件导出与两份独立账本的同步、修正及断开。Windows x64、x86、ARM64 和通用安装器已分别解包检查程序和 Node.js 的架构。每个提交的 Windows 安装与卸载测试结果见 [Windows 工作流](https://github.com/ws0325/quotawink/actions/workflows/windows.yml)。本地对账测试没有连接实际网盘或私人仓库。

## 旧版验证记录

此前在 Apple Silicon Mac 上执行了 TypeScript 严格类型检查、Vite 生产构建、esbuild 服务打包、Swift 编译、本机签名校验和 WebKit 启动测试。测试使用临时目录，生产模式没有样例种子。

| 验证 | 覆盖 |
| --- | --- |
| 58 项 Node 测试 | 七类日志、重复快照、SQLite 与 rollout 双来源、残行、目录缺失、长上下文、期限不同的缓存写入、汇率、账单、跨设备导入、官方响应模拟、可选网关、菜单栏日周月及模型汇总、变化合并、分来源检查、持续写入检测、请求修正与重算、中文数量单位、首次扫描、设备同步和月预算 |
| Chrome 端到端 | 新账本为空、拒绝未授权请求、导入预览、日期、币种、平台筛选、钻取、项目归类、付款与充值、额度、价格、导出回读、合并恢复、网关开关、云端 JSONL 粘贴与文件去重、纯更新导入与面板汇总重算、自动追加入库 |
| 窗口宽度 | 1440、1100、860、390 像素的八个页面检查主区域横向溢出。长表格内可独立横向滚动。另检查了深色总览及单平台筛选。 |
| 双实例 | `npm run test:pair` 在两个临时用户目录中启动真实服务，验证同时启用、历史补扫、去重、修正、费用重算、增量读取、独立备份与断开。 |
| Windows 安装 | x64 和 ARM64 系统分别验证独立版与通用版，x64 另测 x86 兼容版。检查安装文件架构、托盘启动、历史补扫、双实例同步、错误架构拦截、运行中更新保护和卸载。未验证原生 32 位系统、交互式登录或真实网盘。 |
| Mac 安装 | Apple 芯片与 Intel 分别检查主程序与运行时、单架构 ZIP、通用 ZIP、通用 DMG、原生菜单栏、WebKit 和双实例同步。 |
| 原生应用 | WebKit 载入八个菜单项、四张统计卡、曲线与活动行。验证 JS 到原生保存消息、原生状态栏按钮、授权汇总请求及弹出面板离屏排版。未自动点击系统保存对话框到用户目录。 |
| 实机数据 | Codex 活动与归档、Claude Code、OpenCode 和 ZCode 首次扫描成功，紧接复扫未增加重复记录。之后新增活动自动入库。两种独立算法复核 Claude Code 的本月费用。 |

### 1.3.2 菜单栏实测

在同一台 Mac 上，每种状态各取一次 32 秒样本。每秒读取应用、Node 和同一资源组内 WebKit 进程的累计 CPU 时间，每 8 秒采集一次合并物理内存占用。100% 表示一个核心。对照值会受日志写入量与系统缓存影响。临时启动的 Claude、Codex 客户端未计入，首次启动和整段账号刷新周期的峰值另计。

| 版本与状态 | 内存 | 平均 CPU |
| --- | --- | --- |
| 1.3.1 关闭主窗口后 | 297–303 MB | 1.31% |
| 1.3.2 只启动顶栏 | 83–85 MB | 0.44% |
| 1.3.2 打开后再关闭主窗口 | 125–126 MB | 0.28% |

最后一组包含关闭主窗口后仍在的 WebKit GPU 进程。采样期间仍有新记录自动导入。上述数字是短期观测值，不能作为上限。

## 边界

- 仅能还原仍可读取的数据，不保证与平台内部计费逐笔一致。日志格式变化、原始模型切换缺失、累计快照断层、未报告子代理、同一消息后写修订都可能影响核算。文件导入和粘贴可更新已知请求的 Token 分项。确认顺序决定新旧，单个文件取每个请求的最后一条有效记录。相同用量不重复写入。扫描旧日志或合并旧备份不会覆盖手动导入的修正。未携带稳定请求标识的记录无法可靠对应。
- 目前使用本机轮询、前端内存聚合和 SQLite。大规模全量加载、备份和重算受内存及文件上限影响。JSONL 单行超过约 64 MiB 可能跳过；修改内容但保留同一大小、时间和检查点的原地改写可能漏检。SQLite 回填过旧的记录可能需要重建来源。
- 仅在应用运行且系统唤醒时采集，系统节能策略可能推迟同步。状态栏在收到通知后刷新，原始日志另有写入和扫描延迟。额度仅显示最后有效快照，不外推重置时间。未知剩余额度不换算成 Token。
- 真实网盘传输、OTLP 接收、系统推送、完整多模态计价、Linux 安装包和除 Claude、Codex 之外的第三方账号真实联调不在本次验证范围。命令行 Web 模式可另行适配平台路径。

## 发布检查

1. 在同一个提交上完成 [Windows 验证](../.github/workflows/windows.yml) 和 [macOS 验证](../.github/workflows/macos.yml)，取回通过安装测试的 `windows-installers` 与 `macos-installers` 中的文件放到 `release/`。
2. 运行 `node scripts/checksums.mjs`，核对 `SHA256SUMS-版本号.txt`。校验清单仅包含当前版本的 Windows x64 EXE 和 macOS arm64 DMG，不会选入旧版本或工作目录里的应用副本。
3. 根据[桌面更新发布步骤](UPDATES.md)运行 `node scripts/sign-updates.mjs`，在发布目录复核文件。发布页应包含两个安装包、校验清单和两份已签名的更新文件 `appcast.xml`、`windows.json`。

## Mac 界面回归

- `bash scripts/dashboard-test.sh` 检查导航、搜索、待打开的页面与本地提醒计划。
- `npm run test:ui` 包括 [Mac 页面操作](../scripts/mac-account-layout.mjs)。使用拦截请求的测试环境检查首行、末行、图表、表单、同步关闭和三步引导。
- 在有图形会话的 Mac 上运行 `bash scripts/mac-design.sh`，按 [截图清单](../scripts/mac-shots.json) 核对四种语言、三档窗口和引导。重新生成的图片在 `.build/mac-design`。按路由、横向溢出、文字裁切和页面异常判定失败。
