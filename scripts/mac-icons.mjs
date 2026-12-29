// Build only. Normalize the SVG path syntax before handing the original
// provider marks to Apple's CoreSVG. Compact arc flags can hide whole paths.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import svgpath from 'svgpath'

const dir = process.argv[2]
const stage = mkdtempSync(join(tmpdir(), 'argus-icons-'))
try {
  execFileSync('sips', ['-s', 'format', 'png', '-z', '64', '64', 'design/brand/mark-small.svg', '--out', join(dir, 'brand-mark.png')])
  // Keep the official monochrome artwork vector-sharp at every backing scale.
  copyFileSync('src/assets/openai-blossom.svg', join(dir, 'openai-blossom.svg'))
  const marks =
    'claude kimi qwen gemini opencode deepseek zhipu openrouter minimax doubao grok siliconcloud cursor mistral'
  for (const name of marks.split(' ')) {
    const path = 'node_modules/@lobehub/icons-static-svg/icons/' + name
    const original = readFileSync(path + (existsSync(path + '-color.svg') ? '-color.svg' : '.svg'), 'utf8')
    const svg = original
      .replaceAll('="1em"', '="96"')
      .replace(' style="flex:none;line-height:1"', '')
      .replace(/ d="([^"]+)"/g, (_, path) => {
        const shape = svgpath(path).abs().unshort().unarc().round(6)
        if (shape.err || !shape.segments.length) throw Error('Invalid path for ' + name)
        return ' d="' + shape.segments.map((c) => c.join(' ')).join(' ') + '"'
      })
    const source = join(stage, name + '.svg')
    writeFileSync(source, svg)
    execFileSync('sips', ['-s', 'format', 'png', '-z', '96', '96', source, '--out', join(dir, name + '.png')])
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
}
