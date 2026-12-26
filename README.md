# Argus AI Usage

原名 AI Meter。当前发布的 1.4.1 安装包仍使用原名称。

Argus AI Usage 将本机 AI 编程工具的历史用量、API 参考价格、实际账单和额度快照保存在 SQLite。总览主数字是按真实 Token 折算的 **API 等效费用**。付款记录独立核算，订阅价格对用量计价没有上限、抵扣或分摊作用。

## 下载 AI Meter 1.4.1

不确定处理器型号时，直接选 [Windows 通用安装包](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) 或 [Mac 通用安装盘](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg)。两者都自带运行环境，安装时无需再下载组件。

| 电脑 | 推荐下载 | 适用范围 |
| --- | --- | --- |
| Windows 通用 | [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) | 安装时自动选择 x64、ARM64 或 x86 |
| Windows 64 位 | [x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x64.exe) | Intel 或 AMD 的 64 位系统 |
| Windows on Arm | [ARM64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-arm64.exe) | 骁龙等 ARM64 电脑 |
| Windows 32 位 | [x86 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x86.exe) | 兼容版，验证环境为 64 位 Windows 的 32 位兼容模式 |
| Mac 通用 | [DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg) · [ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.zip) | Apple 芯片和 Intel，macOS 14 及以上 |
| Apple 芯片 Mac | [ARM64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-arm64.zip) | M 系列，macOS 14 及以上 |
| Intel Mac | [x64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-x64.zip) | Intel，macOS 14 及以上 |

[查看发布说明与全部文件](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1) · [SHA-256 校验值](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/SHA256SUMS-1.4.1.txt)

Windows 安装包未做 Authenticode 签名，Mac 应用采用本地签名，未经过 Apple 公证。系统可能会显示安全提示。更新前先从菜单栏或系统托盘退出旧版，保留原来的账本目录。

## 桌面版功能

- Mac 常驻菜单栏，Windows 常驻系统托盘。首次打开新账本时只读补扫本机已有的[标准用量目录](docs/PLATFORMS.md)。登录核实、Orca 历史和跨设备同步默认关闭。旧账本保留已有目录与停用选择。
- 「总览」将 API 等效费用、Token、请求次数和实际支出分列。「计价覆盖率」列出缺少报价、型号、可靠分项或汇率的记录。
- 「项目分析 → 设置预算」按本机项目标识设置每月 API 等效费用上限。每个自然月重新统计，使用本机时区和预算币种。达到设置里的百分比阈值时在应用内铃铛提醒。未计价记录和订阅费不计入预算，预算不会阻止实际调用。

## Mac 与 Windows 合并统计

1. 两端安装同一个网盘客户端并登录同一私人账号。推荐 OneDrive，也可使用 iCloud Drive 或已有的本地同步目录。
2. 分别打开「设置 → 设备同步」。选择同一个网盘目录，在两台电脑上分别点「开启设备同步」。如果网盘移动过，选择「自选文件夹」填写已有目录的本机绝对路径。软件会在目录下创建 `AI Meter Sync`，两端都应选择它的父目录。
3. 建议将此子目录设为[始终保留在本机（OneDrive）](https://support.microsoft.com/en-us/onedrive/save-disk-space-with-onedrive-files-on-demand-for-windows)或[固定到本机（iCloud Drive）](https://support.apple.com/en-ph/guide/icloud-windows/icw8531ad6b7/icloud)。应用启动时、手动刷新时和运行期间每 90 秒检查一次。文件到达速度由网盘决定。
4. 「总览 → 全部设备」合并相同请求，也可按设备筛选。「设置 → 设备同步 → 同步对账」可查原始条数、去重数、每台设备的贡献和最近写入时间。写入时间只代表该设备最后一次发布数据。两端应采用相同的币种、时区和报价以比较费用。
5. 各设备只发布自己的时间、平台、模型、Token 分项、记录类型及匿名请求和设备标识。压缩文件**未额外加密**，请只使用私人目录。对话、代码、登录信息、项目名、账单、预算和账号额度留在本机。账号百分比不会跨设备相加。无法从额度或上下文还原缺失的云端调用。
6. 关闭后本机停止读写网盘并清除其他设备的缓存，原始账本和网盘文件保留。若需清除网盘文件，先在所有设备关闭同步。不要把使用中的 SQLite 数据库放入网盘。

## 在 Windows 使用

运行 EXE，按向导完成当前用户安装。单击托盘图标在默认浏览器打开本机总览，右键查看今日用量、额度、立即同步或退出。关闭浏览器仍会继续采集。从开始菜单再次启动会打开已有实例。卸载前先从托盘退出，卸载保留账本。Windows 右下角图标可能在隐藏图标区。若系统拒绝注册托盘图标，AI Meter 会打开一个备用控制窗口，可打开总览、立即同步、最小化到后台或退出。

从源码打包需要 Node.js 24.24、Go 1.24 或更新版本、NSIS 3.10 或更新版本、curl 和系统解压工具。Windows 可设置 `MAKENSIS` 为 makensis.exe 的完整路径，Mac 可用 Go 交叉编译。运行 `npm ci`、`npm run windows` 生成全部四个 EXE，也可用 `npm run windows -- arm64` 只生成一个版本。打包脚本会校验下载文件及托盘程序、运行环境的处理器类型，在 `release/` 输出安装器。详见 [Windows 验证流程](.github/workflows/windows.yml)。

## 在 Mac 上构建

使用 macOS 14 或更高版本、Xcode Command Line Tools 和 Node.js 24.24 或兼容的较新版本。Apple 芯片与 Intel Mac 均可构建。

```sh
git clone https://github.com/ws0325/argus-ai-usage.git
cd argus-ai-usage
npm ci
npm test
npm run mac
```

构建会生成通用版 `release/AI Meter.app`、一个通用 DMG 和三个 ZIP。首次打包会下载并校验两种处理器的 Node.js 运行时。ZIP 会解压并逐一验证应用签名和两份可执行文件的架构。运行 `bash scripts/mac-smoke.sh` 可在当前 Mac 上验证单架构 ZIP、通用 ZIP 和挂载后的 DMG，使用的都是临时账本。详见 [Mac 验证流程](.github/workflows/macos.yml)。

## 在 Mac 使用

1. 打开 DMG，将 `AI Meter.app` 拖入「应用程序」。使用 ZIP 时，解压后拷贝到「应用程序」。更新时覆盖原安装位置，避免同时保留两个运行中的实例。打开应用后点击菜单栏的三条斜线图标。
2. 首次启动自动扫描这台电脑上支持的现有日志，包括 Codex 的活动与归档目录。在「设置 → 数据源」查看状态、修改路径或断开。其他位置和首次启动后才出现的目录可手动连接。无变化时默认每 5 分钟补查一次，刷新会立即检查已连接来源。已清除、未记录或仅存在于服务端的用量无法补扫。
3. 「总览」选择 Claude Code、本月和 USD，即可查看该工具本月的 API 等效费用。币种也可选 CNY 或 MYR。今日、本周、本月速览按侧栏当前平台和所选时区计算。总览默认最近 14 天。较上期采用紧邻的等长日历区间，今天尚未结束时请留意对比口径。
4. 「模型分析」按厂商、服务商、客户端、项目、设备或账户筛选。点击表格行或活动记录可看计数、原币价格、费用拆分和版本。项目的初始名称是匿名摘要，点「归类」为项目或会话设置相同名称即可合并。清空名称可撤销归类。
5. 「订阅与账单」添加已有付款。例如方案名填 Pro，平台选 Claude Code，金额填真实付款，开始日填实际付款日，续费日填下期开始日。若平台为 Claude，可指定 Claude Code 客户端。用量计入开始日，不含下期开始日。没有续费日时截到当月底。仅实际录入的付款进入实付总额，续费不会自动扣款或生成账单。
6. 若 $20 的付款对应 $450 的等效费用，卡片显示 22.5×。它表示两种定价方式的比值。不要据此推断实际节省、供应商成本或剩余额度。多订阅共享客户端时请限定账户，避免比较窗口重叠。缺少账户标识时无法自动归属。
7. 「实时监控」显示最近用量。最近一分钟有记录的会话不代表仍在运行。客户端何时落盘决定采集延迟。右上角铃铛显示达到阈值、1 小时内重置、3 天内续费的应用内提醒。重置后等待新快照，不按 Token 推算额度。
8. 点击 Mac 顶部三条斜线图标，查看日、周、月的 Token 和等效费用。简写按万、亿和万亿显示，例如 12,000,000,000 显示为 120 亿。鼠标停在「已记录 Token」数字上可看完整计数。两张账号卡片固定显示当前额度，每张优先列出两个有效窗口。点卡片标题管理账号，点用量行看该平台的模型明细。底部「模型明细」汇总全部平台，显示各模型的记录次数、Token 占比和 API 等效费用。找不到图标时，在主窗口点「定位菜单栏图标」或按 ⇧⌘M。
9. 菜单栏偏好可以固定显示今日等效费用、今日 Token、本月等效费用、Claude 5 小时或每周额度、Codex 首个窗口额度，也能切换到仅图标。在弹窗右上角或主窗口「账号额度 → 额度显示」切换「已用 / 剩余」。账号数字、进度条和菜单栏固定的额度百分比会一起更新，选择保存在本机。菜单栏偏好中还能切换重置倒计时或日期。默认勾选「启动时仅显示菜单栏」，可在菜单栏偏好里关闭。关闭主窗口后应用常驻菜单栏，会释放网页界面。表单仍在编辑或导入窗口尚未关闭时保留页面。再次打开主窗口可能需要短暂加载。⌘Q 完全退出。

## 连接账号

在「账号额度」中，已登录的用户可直接点「连接并核实」。登录按钮通过本机官方客户端登录。Mac 返回应用后自动核实，Windows 完成后点「连接并核实」或「刷新额度」。在命令行 Web 模式下可自行运行 `claude auth login --claudeai` 或 `codex login`。桌面版与命令行可能登录不同账号，请使用同一个订阅账号。断开仅停止 AI Meter 的账号查询，保留官方登录和本机历史。

- **Claude Code** 通过官方 [`/usage`](https://code.claude.com/docs/en/commands) 提供的文字报告获取窗口、百分比和重置日期。本机验证版本为 2.1.358。旧版本或未来格式变化可能无法解析，可在 [Claude 用量页](https://claude.ai/settings/usage) 核对。Cloud 会话影响同一账号的额度，单独的历史 Token 仍需导入含 usage 的日志。只查询额度无需接回云端会话或切换分支。点顶栏 Claude Code 卡片标题，选「复制云端导出指令」，把[指令](docs/Claude云端用量导出.txt)发给原会话。若其有权读取逐请求记录，可用「导入 Claude JSONL」或「粘贴 JSONL」预览，再确认导入。没有原始记录时不填估算值。
- **Codex** 通过官方客户端的 `account/rateLimits/read` 返回账号额度，只展示有明确重置时间的窗口。
- 默认每 5 分钟核实已连接的账号，可改为 15 分钟、30 分钟或仅手动。自动模式会在窗口到期后重新查询。刷新按钮可随时重查。失败时旧值只留在账号面板的上次快照中。进度条默认表示已用量，低余额提醒沿用设置里的已用阈值。
- 1.3 首次启动会保留之前已连接的账号及导入记录，停用原有 Orca 扫描并重新核实 Claude。可在「本地日志」重新启用历史补录。无需安装或运行 CodexBar 和 Orca。

## 费用规则

- 输入含缓存读取与写入。输出含已报告的推理部分。总数优先采用来源声明的总量。没有可靠拆分时保留总量并跳过计价。缺失字段为可选值，界面用横线或「未知」表示。用量记录、会话与真实网络请求并非总是一一对应。
- 每百万 Token 的标准价格分别乘以未缓存输入、缓存读取、短期写入、长期写入和输出，再除以一百万。未缓存输入 = 输入 − 读取 − 写入。思考 Token 已在输出内时不重复加。没有缓存分项但有完整输入时，按未缓存输入近似。写入期限不明按短期近似。未知模型不会套用相邻型号价格。
- 内置参考价核对日期为 2026-12-24。按 UTC 日期和精确模型 ID 匹配最近的生效版本，早于首份报价时仅可用明确标记的内置参考价回算。用户自定义版本不会向过去外推。参考快照日期并非厂家首次定价日。内置价格和匹配代码见 [pricing.ts](shared/pricing.ts)。
- [OpenAI 标准价格](https://developers.openai.com/api/docs/pricing?latest-pricing=standard&latest-pricing-expanded=true) 中有长短上下文档位的已收录 GPT-6 型号，以含缓存输入超过 272,000 为长上下文，整次请求的输入与输出分别按长档计价。[Anthropic 价格](https://platform.claude.com/docs/en/about-claude/pricing) 分别计短写、长写和缓存读取。GLM 采用 [Z.AI 国际标准价格](https://docs.z.ai/guides/overview/pricing) 作为等效参照，国内实际账单需自行录入。DeepSeek Flash 按[官方价格](https://api-docs.deepseek.com/quick_start/pricing/)的工作日 UTC 高峰近似，未校正中国法定节假日，免费中转型号仅对明确映射计算参考值。
- 「设置 → 模型价格」可手动添加价格版本，或点「获取官网价格」联网解析 OpenAI、Anthropic、Z.AI 的公开价目表。仅追加能识别的型号和列，页面变动会导致部分或全部更新跳过。价格表不会自动联网更新。未建模的工具调用、图像、音频、批量折扣、加速、地区费、税和定制套餐不计入。
- 实际支出包括订阅付款、API 消费、额度购买、用量记录中声明的实际费用，减去抵扣。充值和赠送独立显示。平台估算与网关返回的参考费用不自动成为付款。官方 API 快照独立对账，未自动加入本地统计。请勿将一笔支出同时作为用量实际费用和账单重复导入。
- 原始金额和币种保留。[Frankfurter 历史汇率](https://api.frankfurter.dev/v1/2026-01-01..2026-12-24?base=USD&symbols=CNY,MYR)按 1 USD 对应的 CNY、MYR 保存。费用按原币日期选取当日或此前最近一条，新增未来报价不会重写过去。用量按 UTC 日期选汇率，手动账单按录入日期。缺少此前汇率的外币金额不参与汇总。补录历史汇率和修改价格会重新计算相应时段。汇总只覆盖可定价或可换算部分。

## 导入、导出与备份

「平台管理 → 导入文件」支持 UTF-8 JSON 数组、JSONL 和含表头的 CSV。一次最多 32 MB、10 万条，先预览新增、更新、重复和无效记录，再确认。可以下载两份仅含表头的模板。平台格式和授权范围见[接入矩阵](docs/PLATFORMS.md)。

- 重新导入时，已知请求的 Token 分项一致就会跳过。总量或输入、输出、缓存、推理等分项有变化，确认后会更新同一条记录并按原请求日期重算 API 等效费用，不修改实付账单。以最后确认的导入为准，同一文件内取最后一条有效记录。导入较旧的文件也可能把更正过的用量改回去，请核对更新预览。没有稳定请求标识时，变更后的记录可能被当成新请求。
- 用量最少提供 timestamp、platform 和 total_tokens，或输入输出两项。时间推荐带时区的 ISO 8601。提供 client、provider、model、request_id 便于归因和去重。input_tokens 已含缓存，uncached_input_tokens 则单列缓存。actual_cost 与 estimated_cost 必须附 currency。导入不接受任意 Prompt 作为日志。
- 账单至少提供 date、platform、kind、amount、currency。kind 可选订阅、API 消费、额度购买、充值、赠送、抵扣，amount 均填非负数。推荐填写 bill_id，避免相同日期、平台、金额的两笔合法付款被当成重复。币种限 USD、CNY、MYR。
- 「报告中心」按日、周、月、平台、模型、项目、会话汇总。跨设备请选「用量明细」或「账单明细」导出 JSON 或 CSV，在另一设备导入。明细主键可防止重复合并。汇总报告不能还原单次请求。没有启用自动云端同步。
- 「设置 → 备份与恢复」导出 JSON，包括本机用量、价格、汇率、账单、额度、对账结果、项目名、月预算和偏好，其他设备的缓存与同步路径不参与备份。备份未加密。恢复采用事务合并，本机同 ID 优先，额度取新快照，偏好按备份恢复。授权目录、密钥和扫描游标不在备份内。单次恢复上限 38 MB，较大历史建议按期导出明细。
- 数据在 macOS 的 `~/Library/Application Support/AI Meter/usage.sqlite`，Windows 在 `%LOCALAPPDATA%\AI Meter\usage.sqlite`，其他平台默认 `~/.ai-meter/usage.sqlite`。要保留完整物理副本，先退出所有 AI Meter 实例，再复制整个数据目录。不要只复制运行中的 SQLite 主文件。可在平台管理中断开保留历史，或确认移除本地副本。源日志不会被删除。

## 隐私边界

应用只监听 127.0.0.1 的随机端口。每次启动生成随机访问令牌，浏览器模式包含令牌的本机链接仅供自己使用。接口校验 Host、Origin 和 Bearer，静态资源仅限前端文件。应用不读取 Cookie、登录缓存或 API 密钥文件。解析会话可能在内存中接触整行文本，仅保存白名单元数据和匿名项目、账户、会话及请求标识。匿名摘要可关联，不提供不可逆匿名保证。数据库依赖操作系统权限，未另行加密。项目别名、手动录入字段、模型 ID、来源路径可能透露信息。

官方查询需用户主动提供一次密钥。网关默认关闭，只在当前进程中转发显式发给它的请求，原请求正文和 Bearer 会传送至用户所选服务。前端默认无远端字体、分析 SDK 或模型调用。详细接口和风险见[接入矩阵](docs/PLATFORMS.md)。

## 开发与验证

推荐 Node.js 24.24 或兼容的较新版本。两款桌面应用自带运行时。源码模式在项目目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

打开终端打印的本机链接。也可用 `npm run dev` 一次构建后启动。源码模式通过 `AI_METER_HOME` 指定独立数据目录。不要同时用两个实例写同一库。停止终端服务用 Ctrl+C。

```sh
npm run check
npm test
npm run test:ui
npm run mac
```

UI 测试使用本机 Chrome 和临时数据库。打包脚本只更新项目发布目录。若工作目录由网盘管理，建议使用 ZIP 或 DMG 中的副本，以避免文件同步附加的元数据影响签名检查。

`node scripts/smoke.mjs` 在有本机账本时复制一份临时数据库，撤销临时副本的扫描配置，启动隐藏 WebKit 窗口验证应用，无需打开其他用户应用。仅在已同意读取本机账本时运行。详见[架构与测试](docs/ARCHITECTURE.md)和[第三方许可](docs/THIRD_PARTY.md)。

界面层级、快捷键和辅助功能检查见[桌面设计约定](docs/DESIGN.md)。

## 开源许可

[MIT](LICENSE) · Copyright © 2026 ws0325。第三方组件和品牌标识遵循各自的许可。
