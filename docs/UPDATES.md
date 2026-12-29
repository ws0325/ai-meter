# 发布桌面更新

[安装与设置](GUIDE.zh-CN.md#获取桌面更新) · [GitHub Releases](https://github.com/ws0325/quotawink/releases) · [Sparkle 配置](https://sparkle-project.org/documentation/customization/)

1.5.1 是首个内置更新器的版本。1.5.0 和更早的安装需要手动升级一次。两端都从本仓库的 Latest 正式版读取签名文件。仅推送 Git 提交或标记预发布不会让客户端安装新包。

## QuotaWink 改名后的更新

Mac 安装包名为 `QuotaWink-<version>-macOS-arm64.dmg`，卷名为 QuotaWink，主程序为 `QuotaWink.app/Contents/MacOS/QuotaWink`。保留 `local.aimeter.desktop`、原 Sparkle 公钥和钥匙串账户 `ws0325.argus-ai-usage.mac`。从 2.0.0 开始，`SUFeedURL` 使用 `https://github.com/ws0325/quotawink/releases/latest/download/appcast.xml`。旧客户端仍会请求 `ws0325/argus-ai-usage` 下的地址，需要保留 GitHub 的仓库重定向，避免占用该旧名称。每次改名后，用新旧地址分别下载两端的 Latest 清单，逐字节核对并验证安装包签名与摘要。

Windows 1.8.3 自行拼出 `Argus-AI-Usage-<version>-Windows-x64.exe`，清单产品必须为 `ws0325/argus-ai-usage/windows/v1`。不要改安装目录、程序文件名或 `/ARGUSUPDATE`、`/ARGUSRESTART`、`/ARGUSMOVE`。其他兼容标识见[架构说明](ARCHITECTURE.md#改名兼容)。

升级验证只用临时副本。校验 1.9.0 的发布摘要，复制新旧应用并隔离账本、用户目录和偏好。两份副本指定同一临时公钥和本地源，仅提高新副本的构建号。重新签名，给临时 DMG、更新源签名并验证。从旧版「检查更新…」安装并重新启动。核对实际进程、新旧文件名、偏好、模拟记录和 `codesign --verify --deep --strict`。旧文件名可能保留，按[使用指南](GUIDE.zh-CN.md#从-argus-ai-usage-升级)手动处理。不要让客户端自动移动自己。

## 发行范围

从 1.6.0 开始，同时更新两个平台时附加两个安装包和三份配套文件。以下以 1.6.0 为例。

| 文件 | 用途 |
| --- | --- |
| `Argus-AI-Usage-1.6.0-macOS-arm64.dmg` | 搭载 Apple 芯片的 Mac，macOS 14 或更高版本。手动安装和 Sparkle 更新共用此映像。 |
| `Argus-AI-Usage-1.6.0-Windows-x64.exe` | Intel 或 AMD x64 处理器上的 64 位 Windows |
| `appcast.xml` | Mac 签名更新源 |
| `windows.json` | Windows 签名更新清单，仅含 `x64` |
| `SHA256SUMS-1.6.0.txt` | 两个安装包的 SHA-256 校验值 |

保留 [1.5.6 历史发行版](https://github.com/ws0325/quotawink/releases/tag/v1.5.6) 中的旧架构安装包。Windows x64 电脑上装有旧通用版或 x86 版的用户需先[手动换装一次 x64 版](GUIDE.zh-CN.md#获取桌面更新)。

## 只更新 Mac 时

两个更新器都从 GitHub 的 Latest 读取清单。只更新 Mac 时，需要把上一正式版的签名文件 `windows.json` 原样附到新版本。Windows 客户端会按清单内的版本号从原标签下载安装包。

1. 记录线上 Latest 的标签和两份清单。确认旧 `windows.json` 中的版本、大小和 SHA-256 与原标签下的 x64 安装包一致。
2. 在干净的独立目录中检出待发布版本，使用 `npm ci`、`npm run build`、`ARGUS_ARCHIVES_ONLY=1 bash scripts/mac.sh` 生成 Apple 芯片 DMG。运行单元测试、界面测试、灵动岛测试及 `bash scripts/mac-smoke.sh`。
3. 用 `node scripts/sign-updates.mjs --mac-only` 签署 Mac 安装包与更新源。用 `shasum -a 256` 为 DMG 单独生成对应的校验清单。不要构建 Windows 安装包或重新签署 Windows 清单。
4. 草稿附四份文件：新 DMG、新 `appcast.xml`、Mac 校验清单与原版 `windows.json`。发布后重新下载两份 Latest 清单，逐字节对照，分别核对两个版本的下载链接、文件大小和 SHA-256。四语首页也要按平台分别标注版本。

## 双平台发布前

从采用 AGPL-3.0-only 的版本开始，核对发布标签与构建源码一致、用户能从发布页获取对应版本的完整源码和构建脚本。对照两端的 LICENSE.txt 与该标签的 LICENSE，并保留第三方组件各自的声明。旧标签和旧安装包按发布当时的许可保留。

1. 将 `package.json`、`package-lock.json`、`mac/Info.plist` 和账号客户端中的产品版本同步到新的三段式版本号，并严格递增 Mac 的 `CFBundleVersion`。Windows 比较三段数字，Mac 比较构建号。
2. 在同一个提交上运行 `npm ci`、`npm test`、`npm run test:ui`、`bash scripts/island-test.sh` 和 `cd windows && go test ./...`。确认两套桌面工作流通过安装验证。
3. 在发布机上用 `npm run windows` 和 `npm run mac` 生成安装包，或使用相同提交已验证的工作流产物。在 `release/` 中只选择新版本的 Windows x64 EXE 和 macOS arm64 DMG。
4. 执行以下命令。签名工具只通过 macOS 钥匙串使用发布密钥。私钥不要放进仓库、日志、打包目录或任何安装包。

```sh
node scripts/checksums.mjs
node scripts/sign-updates.mjs
(cd release && shasum -a 256 -c "SHA256SUMS-$(node -p "require('../package.json').version").txt")
```

[签名脚本](../scripts/sign-updates.mjs) 和 [Mac 构建](../scripts/mac.sh) 使用同一份固定版本、校验过 SHA-256 的 Sparkle 发行包。框架及其第三方许可随应用分发，位于 `Contents/Resources/Sparkle-LICENSE.txt`。

## 双平台发布与复核

1. 在 GitHub 新建对应 `v主版本.次版本.补丁` 标签的草稿，指向构建所用提交。附上两个安装包、校验清单、`appcast.xml` 和 `windows.json`。任何安装文件有变化，都要重新生成签名和校验清单。
2. 核对线上每个文件的长度与 SHA-256。可先用预发布验证带标签的地址。不要编辑已签名的 XML 和 JSON，也不要把缺少更新文件的版本标成 Latest。
3. 设为正式版并标成 Latest 后，检查 [Mac 更新源](https://github.com/ws0325/quotawink/releases/latest/download/appcast.xml) 和 [Windows 更新源](https://github.com/ws0325/quotawink/releases/latest/download/windows.json) 能否直接下载。核对更新源指向同一版本的 arm64 DMG 和 x64 EXE。用上一版的 Apple 芯片 Mac 客户端与 Windows x64 专用客户端检查能否发现新版，再用同版本检查是否跳过。
4. 如果发布出错，先将 Latest 指回上一个已验证且有完整更新文件的版本，修复后用更高版本号重新发布。客户端不会自动降级。

## 客户端如何校验

- **Mac** 随应用内置发布公钥。Sparkle 要求更新源包含正确的应用标识与签名，更新源将 `sparkle:hardwareRequirements` 设为 `arm64`，最低系统版本设为 macOS 14。Sparkle 下载并验证 DMG 后安装应用。系统需要额外权限时可能需要用户确认。
- **Windows** 使用 Go 标准库 Ed25519 验证签名的清单，检查产品标识、三段式版本和已安装的架构。下载地址由客户端从固定仓库、版本和架构生成。下载完成时校验大小和 SHA-256，退出时锁定安装文件并再次验证。安装器等待旧实例退出，拒绝同版和降级，先解包到同一卷再替换程序目录。
- **数据边界** 更新器不调用用量采集或设备同步接口。GitHub 会收到正常下载所需的网络请求。应用账本与安装目录分离。更新签名不等同于 Apple 公证或 Windows Authenticode 证书。
