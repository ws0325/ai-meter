import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { copyFile } from 'node:fs/promises'
const root=fileURLToPath(new URL('.',import.meta.url))
await build({
  absWorkingDir:root, entryPoints:['model.js'], outfile:'wink.js',
  bundle:true, format:'iife', minify:true, legalComments:'none', target:['safari16','es2022'],
  banner:{js:'/*! QuotaWink — Three.js under the MIT license, see assets/Three-LICENSE.txt */'}
})
await copyFile(root+'node_modules/three/LICENSE',root+'assets/Three-LICENSE.txt')
