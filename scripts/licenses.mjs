import fs from 'node:fs'
const parts = [
  '# Argus AI Usage · 第三方声明',
  'Argus AI Usage © 2026 ws0325。项目使用 GNU AGPL v3（AGPL-3.0-only），许可全文见随应用提供的 LICENSE.txt。第三方组件沿用各自的许可。',
  'OpenAI Blossom 标志归 OpenAI 所有，仅用于识别 OpenAI、ChatGPT 与 Codex。白色矢量图来自 [OpenAI 官方品牌资源](https://openai.com/brand/)，不属于本项目的授权范围。',
  'macOS 应用内含 Node.js 24.24.0，随附许可位于 Contents/Resources/Node-LICENSE.txt。应用图标为本项目设计，服务标识仅用于识别对应软件和服务，商标归原权利人。',
]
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
