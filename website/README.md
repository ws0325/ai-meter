# QuotaWink 网站

网站与桌面应用各自构建。所有演示使用本地示例数据，浏览器无需访问已安装的 QuotaWink、登录状态、用量记录或外站 API。下载与项目链接由访客主动点击后打开。

## 本地预览

在仓库的 `website` 目录下使用 Node.js 22 或更新版本。构建分享图片时优先使用 Playwright Chromium，也能用本机 Chrome。

```sh
npm ci
npx playwright install chromium
npm run build
npm run preview
```

打开 [本地站点](http://127.0.0.1:4188/)。可以用 `PORT=4190 npm run preview` 换端口。源码里的 index.html 是中文模板，验收与发布以完整的构建目录为准。网站预览只监听本机，不会公开网址。

## 发布前

1. 确认目标网址。发布到现有 Cloudflare Pages 项目 `quotawink` 前，先执行 `export SITE_URL=https://quotawink.pages.dev/`。未设置时按 `https://ws0325.github.io/quotawink/` 生成规范链接、四语分享卡地址和站点地图。换域名或路径时保留末尾斜杠。
2. 核对 [release.mjs](release.mjs) 里的两端正式版本和 Mac 安装包 SHA-256。按 DMG 的完整文件名取校验值，双平台清单的第一行可能是 Windows。Windows x64 下载链接须保留更新器使用的原文件名。不要把未发布的测试包放进网站。
3. 运行检查并生成压缩包。

```sh
npx playwright install webkit firefox
npm run test:all
npm run verify:links
npm run archive
```

`npm test` 执行同一套测试，布局和交互默认用 Chromium。动效与触控专项检查用 Chrome。本地测试使用模拟安装包与校验清单。确认正式版已设为 Latest 后，执行 `npm run verify:links`。它会从 GitHub 下载两端的公开安装包，在内存中按文件名和版本分别核对 SHA-256，并核对四语安装页上的 Mac 校验值。跨浏览器指定参数使用 POSIX shell。

把 `../.build/qw-site/QuotaWink-site.zip` 解压到静态站点根目录或配置的子目录，保持 index.html 位于顶层。也可以直接使用 `../.build/qw-site/dist/`。无数据库、密钥、服务器运行时或 CDN 依赖。部署时保留许可、第三方声明和对应源码的公开获取入口。不要上传整个工程、node_modules 或本机测试目录。

Netlify、Cloudflare Pages 等支持 `_headers` 的静态托管会应用随包提供的安全响应头。其他主机需在自己的服务配置里设置对应策略。内嵌演示需要允许同源 frame，脚本和媒体全部来自本站。不要给未带哈希的文件设置长期不可变缓存。启用 HTTPS，配置 404.html，保留 robots.txt 与 sitemap.xml。

## 日常维护

- 首页、安装指南、隐私和帮助页按浏览器语言偏好的顺序匹配简体中文、英语、日语或韩语。未匹配时显示简体中文。访客手选的语言只保存在浏览器本地，优先于自动匹配。带语言的链接优先级最高，例如 `/ja.html`、`/?lang=zh-CN`，打开链接不会改写已保存的选择。
- 中文页面的文件名也用作自动选择语言的入口。站内中文链接需保留 `?lang=zh-CN`。用 `node language-check.mjs` 在英文浏览器中分别禁用存储后手选中文、通过网址临时指定中文、保存韩文偏好后临时进入中文页。依次打开「安装指南」「隐私说明」「帮助与反馈」并返回首页，全程应显示中文。重新打开不带参数的首页时，仍应使用先前保存的偏好或浏览器语言。
- 在桌面版正式发布后先更新 [release.mjs](release.mjs)，复查安装要求、校验文件、下载地址和反馈入口。四语首页的内容来自 [copy.js](copy.js)，安装、隐私与帮助页来自 [help-copy.mjs](help-copy.mjs)。若导航、额度、状态或版本名称变化，一并更新演示与产品截图。
- 复测手机和桌面。鼠标划过顶部刘海，点开并钉住，再切换三个标签。拖动图标检查金属侧边和收回。页面向下滚时远景光轨、中景图标和近景光点应有明显速度差。开启减少动态效果后所有信息仍应可用。禁用 WebGL 时保留高清静帧。
- 在触屏宽度复测第一次点击嵌入面板、从面板向上滑动、竖划过重置滑轨、已经暂停的进度、工具栏靠近粘性导航后的说明卡。检查秒点整圈贴轨。确认实机图库可缩放、翻页、按 Esc 后返回原焦点，费用试算能还原。
- [走查测试](walkthrough-check.mjs) 覆盖四语下载说明、769px 导航、键盘与触屏的焦点区别、待确认期间暂停计数、首图慢加载和失败重试。图库切换图片后等加载完成再解码。Firefox 在新请求生效前调用 `decode()` 可能报错，即使随后图片正常到达。
- 每次换主机后检查四种语言的规范地址和分享图片、首页与安装页的 Mac 和 Windows x64 下载入口、对应的校验清单、帮助链接以及 404。网站不埋点，运营时可使用托管方提供的聚合请求和错误统计。如后续加分析服务，需同步更新隐私说明。
- 保留上一版压缩包及校验值。出现资源缺失或下载链接错误时，整包恢复上一版，再重新验证。不要把两版 JS、CSS 和图片混在一起。

## 代码位置

- [model.js](model.js) 用 Three.js 创建品牌模型。构建脚本按需生成 wink.js。立体模型、轨道和场景运动分别独立处理。
- [depth.js](depth.js) 控制视差、入场和减动，[journey.js](journey.js) 处理语言、截图与演示之间的切换。
- [peek.js](peek.js)、[reset-demo.js](reset-demo.js)、[ledger-demo.js](ledger-demo.js) 是隔离的演示模型。不要接入使用者本机服务或真实账本。
- [pages.mjs](pages.mjs) 和 [build.mjs](build.mjs) 生成四语网页、搜索元数据和静态文件。[verify.mjs](verify.mjs) 是整体验收入口。
