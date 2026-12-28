# Argus AI Usage 开发与验收规则

## 把已确认的错误固化成规则

1. 动手前先查下表、相关测试和 [迭代记录](CHANGELOG.md)，找出同类问题曾经漏掉的条件。
2. 收到问题反馈，先还原用户的操作和环境，分清现象、已验证的原因和仍待验证的猜测。修复产生错误的地方。
3. 能自动验证的缺陷，补一个能重现原问题的回归用例。尽量先看到它在旧逻辑下失败，再确认修复后通过。视觉或系统行为难以自动化时，记录复现条件、操作和可观察的通过标准。
4. 将可复用的教训写到最接近问题的测试、脚本或下表。已有规则失效就修订原条目，避免重复。一次性的操作选择只适用于当次任务。
5. 交付时说明验证了什么、哪些环境没测。需求变更时一并更新旧断言、预览和使用说明。

## 已知问题的防复发检查

按本次改动选择相关检查。测试使用隔离的临时目录和模拟数据，避免接触真实账本、对话和凭证。

| 涉及的改动 | 通过标准 | 已有验证入口 |
| --- | --- | --- |
| 强调色与品牌图标 | 改选中态或图标加载时，展开灵动岛后连续点选六种预设，核对原面板即刻换色、位置和页面不变，点色卡外仍能收起。重开恢复最后选择，保存失败恢复原值。Argus 图标始终为蓝色，额度按真实已用量着色。OpenAI 花结在 1× 和 2× 均为白色，在生产包和内联资源测试中都要能实际解码，不能只查路径或 DOM。 | `tests/accent.test.ts`、`scripts/mac-account-layout.mjs`、`scripts/windows-update-ui.mjs`、`bash scripts/mac-design.sh`、`ARGUS_TEST_GLASS=1 bash scripts/island-test.sh` |
| GitHub Actions 失败 | 先查失败步骤与任务注释。没有分配到机器、没有执行步骤时，核对运行器容量，跨平台文件交换须在真实 macOS 与 Windows 间跑完三段。SwiftUI 类型检查超时时，将格式化与按钮拆成明确类型，用默认编译参数验证。渲染对照要给两版设置同一套 `ARGUS_TEST_RESOURCES`。同一提交在 GitHub 上通过打包及安装检查后再判定修复。 | `.github/workflows/macos.yml`、`.github/workflows/drive-exchange.yml`、`bash scripts/island-test.sh` |
| 灵动岛与实时状态 | 修改状态映射前，先核对本机真实日志的事件类型和写入间隔，只看元数据，不能只凭事件名推断。分开判断工作结束和面板收起。验证思考、工具等待、结束、静默、暂停、进程退出、续轮和睡眠唤醒。规划结束、交互工具和审批请求应进入「待确认」。验证跨扫描的并发工具配对、原地回写和手动刷新撞上同毫秒追加帧。等待 8 秒后仍冻结计时和速率提示，6 分钟到期隐退，继续工作不计入等待耗时。收起态只在生成中显示速度。耗时、速度和 Token 只算本轮，不用历史累计补数。交替写入 Token 时，同一对工具不交换左右，状态切换不重新弹窗。移除同名会话只影响选中的那条。每次展开先显示额度，会话列表不顶替它。展开后列出全部账号，收起只留一两个，工具开工或收工时行序不变。按渲染像素核对各状态下图标和圆环尺寸不变。macOS 不会通知「一直开着的文件」有新写入，要监听文件本身，并用保持打开的文件测试。打开旧对话、关闭对话库都不算开始思考。玻璃固定用透明款，用户明确要这种通透感，不能为了可读性改成雾面。改动后要在面板获得焦点时截真实窗口核对，离屏预览看不出来。 | `tests/heartbeat.test.ts`、`tests/scanLifecycle.test.ts`、`tests/antigravity.test.ts`、`tests/watch.test.ts`、`mac/Tests/IslandTests.swift`、`bash scripts/island-test.sh`，本机另加 `ARGUS_TEST_MOTION=1` 测动画、`ARGUS_TEST_GLASS=1` 测玻璃 |
| 用量、额度与隐私 | 订阅实付和 API 等效估值分开。用实际 Token 分项按价格计估值，缺数据就标明。账号额度和重置时间用核实结果。切换已用与剩余不改变风险颜色。Mac 的 One Reset 首屏、总览与侧栏只取公开预告。个人额度更早到期也不能抢占。核对 MCP 的预告和已确认时间，区分「某时前」与确切时间。倒计时结束不写入个人额度。提前或延后只和原定时间比，绝不用本机刷新时间。只提取必要元数据，对话正文不得进入摘要、账本或同步文件。 | `tests/resetFeed.test.ts`、`tests/macReminders.test.ts`、`tests/liveSessions.test.ts`、`node scripts/island-activity.mjs`、`scripts/windows-design.mjs` |
| 导入与跨设备同步 | 完全相同的记录重放不增量，同一请求计数更正后替换并重算。分开验证本机写入、网盘传输和对端合并。仅有本机文件不能宣告双向同步成功。关闭同步后验证重启不会自动恢复写入。 | `tests/reimport.test.ts`、`tests/deviceSync.test.ts`、`scripts/windows-sync-test.mjs` |
| Windows 客户端与升级 | 分别检查桌面应用、命令行、账号登录和额度读取。单独缺少命令行不能据此判定桌面端未安装。验证从应用内下载、提示重启、自动退出旧进程并重新打开。区分模拟验证与 Windows 实机验证。 | `scripts/windows-clients.mjs`、`scripts/windows-update-ui.mjs`、`scripts/windows-restart-test.ps1` |
| 导航与排版 | 调整入口时同步核对侧栏、搜索、快捷键、原生页面和 Web 编辑器。检查中英日韩、最小窗口与紧凑窗口，确认 One Reset、引导页按钮和最后一项均可见可点。Mac 的引导与弹窗截图要核对当前目标，先关闭上一个弹窗或单独启动预览。所有截图须通过实际页面、文字裁切和横向溢出检查。Mac 账号页首行控件不得贴边或被工具栏遮挡，滚到底后最后一项必须留出完整底边距。760×560 原生窗口中，滚动菜单不能透过底部同步状态。复用分析图时检查堆叠柱从零向上连续、分组选项唯一、首列名称与占比条左对齐。 | `node scripts/mac-account-layout.mjs`、`bash scripts/mac-design.sh`、`scripts/e2e.mjs`、`scripts/smoke.mjs --fixture` |
| 本机安装与正式发布 | 升级时，客户端协议与测试均从 package.json 读取版本，不写死上个版本的请求头。核对 Info.plist 与更新清单。同版本号也可能是不同构建。安装时核对构建标识或文件校验值，重启后确认运行路径、主窗口和后台进程。区分本地提交、远端推送、正式发布。获准发布后核对公开下载文件和更新清单。界面入口有变化时，逐项对照当前导航、四语 README、使用指南和设计约定，确认下载链接指向新的正式版，历史示例标明版本。 | [桌面更新流程](docs/UPDATES.md)、`scripts/mac-smoke.sh`、`scripts/windows-smoke.ps1` |

依赖打包产物的脚本先运行 `npm run build`。完整单元测试使用 `npm test`。平台专用脚本的环境和参数见 [macOS 工作流](.github/workflows/macos.yml) 和 [Windows 工作流](.github/workflows/windows.yml)。
