<p align="center"><strong>简体中文</strong> &nbsp;·&nbsp; <a href="README.en.md">English</a> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a> &nbsp;·&nbsp; <a href="README.ko.md">한국어</a></p>

<h1 align="center">
  <img src="public/mark.svg" width="84" height="84" alt=""><br>
  QuotaWink
</h1>

<p align="center"><strong>AI 额度，一眼看清</strong></p>

<p align="center">在 Mac 刘海看 Claude Code、Codex 和 Gemini 的任务进度、剩余额度和重置时间。</p>

<p align="center"><a href="https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg"><img src="docs/images/get-mac-zh-CN.svg" width="164" height="44" alt="下载 Mac 版"></a></p>

<p align="center"><sub>macOS 14+ · Apple silicon</sub><br>
  <a href="https://github.com/ws0325/quotawink/releases/tag/v2.0.2">2.0.2 更新说明</a> &nbsp;·&nbsp; <a href="docs/GUIDE.zh-CN.md">使用指南</a></p>

<p align="center"><img src="docs/images/quotawink-quota-zh-CN.png" width="640" alt="三款工具的已用额度、五小时窗口与每周重置时间"></p>

<p align="center"><sub>Mac 版实际界面，使用示例数据。</sub></p>

## 三个任务同时跑，哪个在等你？

把重构交给 Claude Code，让 Codex 补测试，再让 Gemini 审一遍改动。切回编辑器，刘海两侧只留工具图标和当前状态。看到「待确认」，就知道该接手了。

<p align="center"><img src="docs/images/quotawink-island-zh-CN.png" width="337" alt="Codex 正在思考，Claude Code 正在生成"></p>

**悬停看进度，点开看这一轮。** 每个会话用了多少 Token、跑了多久，都在同一张列表里。工具还在工作、有输出记录时，才会显示本轮平均速度。点一下图钉，切回编辑器也能接着看。

<p align="center"><img src="docs/images/quotawink-sessions-zh-CN.png" width="640" alt="两项任务运行中，一项已完成。已完成的会话不再显示速度"></p>

**没有刘海的 Mac** 也能用。把面板放在屏幕顶部中央，或点菜单栏里的小眼睛打开。用「仅运行时」模式，空闲时就把空间还给菜单栏。

## One Reset · 不用再蹲 Tibo 的消息

还剩一截周额度，够不够今晚再跑一轮测试？按 **⌘2** 打开 One Reset，关注 Codex。Tibo 一旦给出明确的重置期限，你就能按本地时间看到倒计时。

<p align="center"><img src="docs/images/quotawink-reset-zh-CN.jpg" width="100%" alt="One Reset 同时显示上次公开重置和下一轮预告的截止时间"></p>

**「明早 8 点前」说的是最晚时间。** 到点还没收到确认，界面会显示待确认。公开重置落地后，QuotaWink 会向已连接的账号核实。只有查到你的额度确实恢复，才会显示个人用量的前后变化。

按需开启，默认关闭。查询公开公告时不会附带你的账号或用量。

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## 这份订阅，值不值？

比如你花 **20 美元** 订了一个月，同一账期的用量按 API 价格折合 **60 美元**，订阅价值就是 **3×**。实际支出仍记 20 美元。单独付的 API 账单另算，不会抬高这个倍数。

<p align="center"><img src="docs/images/quotawink-dashboard-zh-CN.jpg" width="100%" alt="总览将 API 等效费用与实际支出分开，按天显示不同工具的用量"></p>

看到用量突然升高，点一下那天的柱子，再点图例里的工具名，就能看出哪个工具用得最多。按模型、项目或日期展开明细。缺报价的模型会单独标出，方便补价后重算。

<details>
<summary>查看 53 周使用记录和模型明细</summary>

<p align="center"><img src="docs/images/quotawink-history-zh-CN.jpg" width="100%" alt="按模型拆分的费用和使用记录热力图"></p>

</details>

## 工作账号和个人账号，各看各的

- **分开看额度。** 按 **⌘5** 进入「账号」。支持独立登录的客户端，每个平台最多管理 3 个账号，含系统账号。灵动岛只显示所选默认账号。
- **合起来看用量。** Mac 和 Windows 选同一个私人同步文件夹，或连接同一个 GitHub 私有仓库。两台电脑都开过的同一条记录只算一次。
- **记录默认留在本机。** 不登录也能统计本机留下的用量。QuotaWink 不保存对话正文和代码。设备同步默认关闭，开启后只交换用量元数据，不传账单或登录凭证。同步文件未额外加密，请只用私人位置。

## 安装与更新

**[QuotaWink 2.0.2 · Mac ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

拖到「应用程序」，打开后点菜单栏里的小眼睛。已有旧版可右键点图标，选「检查更新…」。

**从 Argus AI Usage 升级**　继续使用原来的账本、偏好和同步目录。升级后，访达可能保留旧文件名。[查看改名步骤](docs/GUIDE.zh-CN.md#从-argus-ai-usage-升级)。

**[QuotaWink 2.0.2 · Windows x64 ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/Argus-AI-Usage-2.0.2-Windows-x64.exe)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

Windows 版现在也叫 QuotaWink。为兼容旧版自动更新，安装包文件名和安装目录保留原名。升级后可以继续使用原来的账本和设置。

<sub>应用内更新会验证签名。Mac 安装包内的应用使用本地签名，尚未经 Apple 公证。Windows 安装程序没有 Authenticode 签名。</sub>

---

[使用指南](docs/GUIDE.zh-CN.md) · [支持的工具](docs/PLATFORMS.md) · [迭代记录](CHANGELOG.md) · [历史性能实测](docs/PERFORMANCE.md) · [构建与测试](docs/ARCHITECTURE.md) · [反馈](https://github.com/ws0325/quotawink/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) · [Codex Island](mac/CodexIsland-MIT.txt) · [第三方声明](docs/THIRD_PARTY.md)
