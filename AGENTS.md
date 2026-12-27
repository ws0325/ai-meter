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
| 灵动岛与实时状态 | 修改状态映射前，先核对本机真实日志的事件类型和写入间隔，只看元数据，不能只凭事件名推断。分开判断工作结束和面板收起。验证思考、工具等待、结束、静默、暂停、进程退出、续轮和睡眠唤醒。思考时不显示上一轮的速度。耗时、速度和 Token 只算本轮，不用历史累计补数。交替写入 Token 时，同一对工具不交换左右，状态切换不重新弹窗。移除同名会话只影响选中的那条。每次展开先显示额度，会话列表不顶替它。按渲染像素核对各状态下图标和圆环尺寸不变。 | `tests/heartbeat.test.ts`、`tests/scanLifecycle.test.ts`、`tests/antigravity.test.ts`、`mac/Tests/IslandTests.swift`、`bash scripts/island-test.sh` |
| 用量、额度与隐私 | 订阅实付和 API 等效估值分开。用实际 Token 分项按价格计估值，缺数据就标明。账号额度和重置时间用核实结果。切换已用与剩余不改变风险颜色。只提取必要元数据，对话正文不得进入摘要、账本或同步文件。 | `tests/liveSessions.test.ts`、`node scripts/island-activity.mjs`、`scripts/windows-design.mjs` |
| 导入与跨设备同步 | 完全相同的记录重放不增量，同一请求计数更正后替换并重算。分开验证本机写入、网盘传输和对端合并。仅有本机文件不能宣告双向同步成功。关闭同步后验证重启不会自动恢复写入。 | `tests/reimport.test.ts`、`tests/deviceSync.test.ts`、`scripts/windows-sync-test.mjs` |
| Windows 客户端与升级 | 分别检查桌面应用、命令行、账号登录和额度读取。单独缺少命令行不能据此判定桌面端未安装。验证从应用内下载、提示重启、自动退出旧进程并重新打开。区分模拟验证与 Windows 实机验证。 | `scripts/windows-clients.mjs`、`scripts/windows-update-ui.mjs`、`scripts/windows-restart-test.ps1` |
| 导航与排版 | 调整入口时同步核对侧栏、搜索、快捷键、原生页面和 Web 编辑器。检查中英日韩、最小窗口与紧凑窗口，确认 One Reset、引导页按钮和最后一项均可见可点。 | `bash scripts/mac-design.sh`、`scripts/e2e.mjs`、`scripts/smoke.mjs --fixture` |
| 本机安装与正式发布 | 同版本号也可能是不同构建。安装时核对构建标识或文件校验值，重启后确认运行路径、主窗口和后台进程。区分本地提交、远端推送、正式发布。获准发布后核对公开下载文件和更新清单。界面入口有变化时，逐项对照当前导航、四语 README、使用指南和设计约定，确认下载链接指向新的正式版，历史示例标明版本。 | [桌面更新流程](docs/UPDATES.md)、`scripts/mac-smoke.sh`、`scripts/windows-smoke.ps1` |

依赖打包产物的脚本先运行 `npm run build`。完整单元测试使用 `npm test`。平台专用脚本的环境和参数见 [macOS 工作流](.github/workflows/macos.yml) 和 [Windows 工作流](.github/workflows/windows.yml)。
