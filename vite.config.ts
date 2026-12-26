import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { compileLayout } from './scripts/dashboardLayout'
export default defineConfig({
  plugins: [
    {
      name: 'argus-openui',
      enforce: 'pre',
      load(id) {
        if (!id.endsWith('.oui')) return null
        return 'export default ' + JSON.stringify(compileLayout(readFileSync(id, 'utf8')))
      },
    },
  ],
  build: {
    target: 'safari17',
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.id?.includes('lucide-react')) return
        warn(warning)
      },
    },
  },
})
