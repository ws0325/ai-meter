import fs from 'node:fs'
const parts = [
  '# QuotaWink · 第三方声明',
  'QuotaWink © 2026 ws0325。项目使用 GNU AGPL v3（AGPL-3.0-only），许可全文见随应用提供的 LICENSE.txt。第三方组件沿用各自的许可。',
  'Antigravity 计数字段参考 clocwork 与 tokscale。测试样本来自 [clocwork](https://github.com/nicktoumpelis/clocwork)，MIT License，Copyright (c) 2026 Nick Toumpelis。完整许可随样本保留在 tests/antigravity-samples/LICENSE。',
  'OpenAI Blossom 标志归 OpenAI 所有，仅用于识别 OpenAI、ChatGPT 与 Codex。白色矢量图来自 [OpenAI 官方品牌资源](https://openai.com/brand/)，不属于本项目的授权范围。',
  'macOS 应用内含 Node.js 24.24.0，随附许可位于 Contents/Resources/Node-LICENSE.txt。应用图标为本项目设计，服务标识仅用于识别对应软件和服务，商标归原权利人。',
]
// The model aliases and the optional maker catalogue have the same MIT terms.
const mit = fs.readFileSync('docs/licenses/ModelData-MIT.txt', 'utf8')
parts.push(
  '## 模型名称和价格数据',
  '模型内部名称与公开型号的对应关系参考 [junhoyeo/tokscale](https://github.com/junhoyeo/tokscale/blob/main/LICENSE)。缺价时下载的补充报价来自 [models.dev](https://github.com/anomalyco/models.dev/blob/dev/LICENSE)。',
  mit,
)
for (const name of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'zod',
  'papaparse',
  '@openuidev/lang-core',
  '@lobehub/icons-static-svg',
]) {
  const base = 'node_modules/' + name + '/'
  const p = JSON.parse(fs.readFileSync(base + 'package.json', 'utf8'))
  const license = name.startsWith('@lobehub/')
    ? fs.readFileSync('docs/licenses/LobeHub-MIT.txt', 'utf8')
    : fs.readFileSync(base + 'LICENSE', 'utf8')
  parts.push('## ' + name + ' ' + p.version, license)
}
fs.writeFileSync('docs/THIRD_PARTY.md', parts.join('\n\n'))
