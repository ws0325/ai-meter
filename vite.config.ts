import { defineConfig } from 'vite'
export default defineConfig({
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
