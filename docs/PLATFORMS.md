# 数据接入矩阵

Claude Code 和 Codex 额度于 2026-12-25 在本机验证，Gemini 额度于 2026-12-27 在 Mac 验证，其他接入能力核对时间为 2026-12-24 UTC。下表描述此版本能做的工作。「手动」支持标准化文件和手动账单。「样本验证」采用已核对结构的测试文件，尚无这台设备的真实记录。「接口测试」使用模拟响应和传输测试，没有登录用户的真实平台账户。未确认权限或导出结构时，不宣称平台提供通用历史查询。

## 个人订阅额度

| 账号 | 数据源 | 验证范围 |
| --- | --- | --- |
| Claude Code | 官方 CLI 登录和内置 /usage | 在 Pro 账号实测 5 小时与每周用量及重置时间。[Cloud 会话](https://code.claude.com/docs/en/claude-code-on-the-web) 计入订阅额度，无法从百分比恢复逐次 Token。 |
| Codex | 官方 app-server | account/rateLimits/read，只保留服务提供的有效窗口。 |
| Gemini | Google 官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) | 读取 `agy usage --json` 返回的 5 小时、每周窗口及重置时间。需先登录 Google。未返回的窗口不推算。 |

上表的实测范围限单账号。Mac 开发版的[多账号](GUIDE.zh-CN.md#在-mac-添加账号)每个平台最多 3 个，含原有系统账号。额外登录使用单独目录，只有账号页列出备注。其他入口按工具读取默认账号。Gemini 需要 Antigravity CLI 能隔离登录，无法隔离时可手动记录。多账号使用模拟客户端检查，尚未用真实额外账号登录。

## 本地适配器

桌面版首次新建账本会自动检查下列用量目录。Windows 的 `~` 表示用户主目录，Claude 桌面索引位于 `%APPDATA%\Claude\claude-code-sessions`，Mac 位于 `~/Library/Application Support/Claude/claude-code-sessions`。索引仅用于核对覆盖情况。WSL 和非默认目录需另行连接。

| 工具 | 默认授权范围 | 验证与限制 |
| --- | --- | --- |
| Codex | ~/.codex/sessions 和 ~/.codex/archived_sessions 的 JSONL | 两个目录均实测。读取 session_meta、turn_context 与 token_count。总量快照相同的重复事件不累加，仍更新额度。优先取 last_token_usage，只有累计值时取差分并标为推算。分叉起点有本次用量时不会把祖先累计值再算一次。按账户、限制项和窗口分钟数保留最新额度。 |
| Claude Code | ~/.claude/projects 的 JSONL，含子代理 | 实测。按消息与请求标识去重，跳过 synthetic。合并独立缓存输入，按 cache_creation 拆分 5 分钟与 1 小时写入。未从网页推断订阅计划或额度。 |
| ZCode | ~/.zcode/cli/db/db.sqlite 和 rollout/model-io-*.jsonl | 实测。先读 model_usage 的完成记录，再补充有 usage 的日志。以会话、模型、trace、输入和输出消除数据库与日志重复；缺 trace 的旧版以时间替代，无法保证跨格式消重。仅保留调用元数据，错误且无 usage 的记录跳过。 |
| OpenCode | ~/.local/share/opencode/opencode.db | 实测。只读 message、session 的指定字段，读取已完成助手用量，按 time_updated 增量并回看 60 秒。记录 providerID，模型厂商由型号推断。成本字段不当实付。 |
| Antigravity | `~/.gemini/` 下 `antigravity`、`antigravity-cli` 和 `antigravity-ide` 的 `conversations/*.db` | 公开样本验证。只读 SQLite 计数、模型与时间，用回复标识摘要去重。跳过符号链接和加密的旧 .pb，不计算生成速度。按 [Google 标准文本价格](https://aistudio.google.com/docs/pricing) 匹配，有缺项显示未计价。 |
| Gemini CLI | ~/.gemini/tmp 下的 `chats/*.json`、`chats/*.jsonl` 和下一层子代理日志 | 样本验证。支持 messages 数组和逐行 gemini/model 事件，识别 tokens 与常用别名。整份 JSON 被重写时重读该文件，单文件上限 256 MiB。未覆盖纯遥测汇总或无消息明细的旧版。 |
| Qwen Code | ~/.qwen/projects 下的 chats/*.jsonl 和 chats/archive/*.jsonl | 样本验证。读取 assistant 的 usageMetadata，缓存包含在 promptTokenCount 中，能核对时将 thoughts 纳入输出。 |
| Kimi Code / CLI | ~/.kimi/sessions 下的 wire.jsonl | 样本验证。处理 StatusUpdate.token_usage 和 usageScope=turn 的 usage.record，忽略 session 累计行。日志没有模型名时保留未知，不读取账号配置。 |

旧版历史补录默认停用，不参与首次自动扫描。该适配器兼容 v7 请求列，按消息和请求摘要去重，对照每日汇总核实用量。导入的历史快照仅供回看。

应用和命令检测只检查常见安装路径。程序检测与目录检测彼此独立，工具卸载后仍可导入残留日志。用户授权针对指定目录，默认不遍历别处。修改路径后会保留之前的导入结果。目录移除会清除该来源下的本地元数据及扫描游标，再核对其他已授权来源，源文件不变。

### 参考实现与遥测

核对 [ccusage 使用说明](https://ccusage.com/guide/)、[仓库与适配器](https://github.com/ccusage/ccusage/tree/main/rust/adapters)及 [MIT 许可](https://github.com/ccusage/ccusage/blob/main/LICENSE)。开发时 npm 记录 ccusage 20.1.4 和 @ccusage/codex 19.0.0。统一 CLI 的来源名可作为子命令，例如 `ccusage codex daily --json`。独立同名包的存在与支持范围不可类推。项目参考了日志字段及测试思路，运行时没有调用 ccusage，未复制其价格库。

[Codex 可选 OpenTelemetry](https://developers.openai.com/codex/config-advanced)、[Claude Code 监控](https://code.claude.com/docs/en/monitoring-usage)与 [Gemini CLI 遥测配置](https://geminicli.com/docs/reference/configuration/)可用于后续主动上报。当前未启用 OTLP 收集器，不改写第三方配置。若引入遥测，需要先限制事件字段并解决日志与遥测的同请求去重。

## 官方授权查询

入口为「平台管理 → 官方 API」。在本地为账户取名，密钥仅用于该次请求，查询结果以平台和别名更新。组织明细与本地用量可能重叠，独立留在对账快照，避免重复计费。没有密钥时界面不显示虚构余额。以下均完成接口测试，真实权限和供应商动态变化需连接后验证。

| 平台 | 方式 | 输出 |
| --- | --- | --- |
| OpenAI API | [Admin API](https://developers.openai.com/api/docs/guides/admin-apis) 的 [completions usage](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/completions) 与 /v1/organization/costs | 最多 31 天 UTC，按日、型号和项目汇总文本调用。组织费用可能含其他产品，不能推算 ChatGPT Plus、Pro 或 Codex 包月扣费。 |
| Anthropic API | [Console 组织 Usage & Cost](https://platform.claude.com/docs/en/manage-claude/usage-cost-api) 的 messages 与 cost_report，Admin Key | 最多 31 天 UTC，按日、型号和工作区分组，费用按美分换算美元。采用仍支持的 legacy 组织接口，未接新 beta 或个人订阅。 |
| DeepSeek | [GET /user/balance](https://api-docs.deepseek.com/api/get-user-balance/) | 账户原币总余额。历史用量来自已记录的客户端、明细导入或用户主动配置的网关。 |
| OpenRouter | [GET /api/v1/credits](https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits) | 总购入积分减累计使用，不能代表每种赠送额度的可用值；部分组织需要管理权限。 |

## 订阅和工具的对应关系

| 订阅平台 | 计入账期的本地工具 |
| --- | --- |
| ChatGPT | Codex |
| Claude | Claude Code |
| Google AI | Antigravity、Gemini CLI |
| GLM Coding Plan | ZCode |
| Kimi | Kimi Code |
| 阿里云百炼 | Qwen Code |
| OpenCode | OpenCode |
| Cursor、GitHub Copilot | 默认只记付款 |

名称和套餐建议见[共用表](../shared/officialNames.json)。旧账单和导入记录只在能识别出唯一厂商时自动对应。API、云服务与多厂商混合名称不推断订阅。手动指定的其他客户端优先。套餐名可自由填写，不影响对应关系。显示名变为 Antigravity，额度和灵动岛合并行显示 Gemini。账本、导出与设备同步保留原始标识。新增的本机型号标签仅随本地备份保存。

## 价格与汇率的公开请求

启动、打开主窗口和每日 9 点检查价格时效。超过 24 小时重新获取[八家公开报价](../shared/pricing.ts)，包括 OpenAI、Anthropic、Google、智谱、DeepSeek、小米、阿里云和 OpenCode。发现新的缺价型号会额外检查，每小时最多一次，当天检查过的同一批缺价型号不重复触发。

仍有缺价时下载统一的 [models.dev 公开价格库](https://models.dev/api.json)。只读取厂商自己的正价报价，缓存校验使用 ETag。不发送本机型号、用量、设备或账号标识。价格在本机按 UTC 日期匹配。汇率从 Frankfurter 获取，必要时从 ExchangeRate-API 补查最新值。

## 其他服务与客户端

| 范围 | 可用路径与边界 |
| --- | --- |
| ChatGPT、Claude、Gemini 网页、Google AI Studio | 网页订阅只做手动账单和快照。无浏览器 Cookie 读取。Gemini CLI 本地记录不覆盖网页历史。Gemini API 可按[官方计数说明](https://ai.google.dev/gemini-api/docs/tokens)整理用量。 |
| Grok / xAI、Mistral | [Grok 方案](https://docs.x.ai/x-subscription/pricing)和 [Mistral 用量管理](https://docs.mistral.ai/admin/billing-usage/usage-limits)与当前账单接口独立。手动。 |
| 智谱 GLM、Z.AI | ZCode 已验证，其他渠道根据服务商导入。[型号参考](https://docs.bigmodel.cn/cn/guide/start/model-overview)。未接官方订阅余额。 |
| Qwen、阿里云百炼 | Qwen Code 本地解析和兼容模式网关。百炼的[工作空间用量查询](https://help.aliyun.com/zh/model-studio/usage-summary)未接入。 |
| 月之暗面 Kimi | 本地 wire、指定上游网关或导入。未验证历史账单接口。 |
| MiniMax、豆包 / 火山方舟 | 手动。方舟的[套餐用量详情](https://docs.volcengine.com/docs/ark/get-usage-details-api?lang=en)针对特定服务，未接入通用账户。 |
| MiMo、腾讯混元、百度千帆、StepFun、讯飞星火 | 手动。本轮没有验证这五家可通用于个人账户的历史授权链路。通过 OpenCode 等工具可从其记录识别部分型号，不能由此推断实际收费。 |
| SiliconFlow | 手动或指定上游网关，未接余额历史。 |
| LiteLLM、New API / One API、其他中转 | 参考 [LiteLLM 消费跟踪](https://docs.litellm.ai/docs/proxy/cost_tracking)和 [New API 日志](https://docs.newapi.pro/en/docs/guide/feature-guide/user/log)，将管理员允许导出的明细映射至模板。自托管实例地址、权限和字段不同，未接任意远端管理接口。 |
| Cursor | 支持带 Date、Model、Input Tokens (w/ Cache Write)、Cache Read、Output Tokens、Total Tokens 等列的 CSV。Included 不作为实付，Cost 只作来源估算。样本验证，无自动抓取。 |
| Cline、Copilot | [Cline 任务](https://docs.cline.bot/core-workflows/task-management)、[Copilot 指标](https://docs.github.com/en/copilot/reference/copilot-usage-metrics/metrics-api-fields)可见范围和计量单位各异。逐次 Token 需手动导入。未扫描这些应用目录。 |

OpenAI 费用 CSV 的格式适配要求 start_time_iso 或 start_time、amount_value、amount_currency，可带 project_id、line_item。负金额转为抵扣。仅在列匹配时生效；其他文件请按模板转换。无法直接接受 PDF 发票。

## 本机网关

在「设置 → 本地网关」选择 OpenAI、DeepSeek、OpenRouter、SiliconFlow、百炼或 Kimi 的固定 HTTPS 上游，阅读转发范围并勾选确认。本次启动会得到随机本机 Base URL，末尾已经含 /v1。将它仅配置给希望计量的客户端，并在该客户端提供对应上游的 Bearer 密钥。关闭前恢复客户端原地址，否则后续请求会失败。

仅允许 POST /chat/completions 与 /responses，非浏览器客户端，单次请求上限 16 MiB，长请求 10 分钟超时。流式响应按 SSE data 行检查 usage；缺失、截断、超大或没有回传 usage 的响应可能没有用量。开启 include_usage 可改善部分上游。只转发指定服务，拒绝跨站 Origin 和跳转。无法找回历史请求。没有会话标识时无需推断项目。不同客户端与网关之间无法保证跨渠道去重，请为同一批调用选择一个采集路径。已测试本地回环转发、拒绝非授权路径和模拟上游的普通及流式返回，没有发出真实付费调用。
