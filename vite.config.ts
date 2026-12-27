import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { compileLayout } from './scripts/dashboardLayout.ts'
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
      output: {
        codeSplitting: {
          groups: [
            { name: 'translations', test: /i18n[\\/]catalog\.json$/ },
            { name: 'ui-runtime', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.id?.includes('lucide-react')) return
        warn(warning)
      },
    },
  },
})
