// *.bin, *.wav and *.ttf files: their bytes, as a base64 string (decode with src/shared/base64.ts).
import { readFileSync } from 'node:fs'
import type { BundlerPluginFactory } from 'nitro-ui-bundler'

const plugin: BundlerPluginFactory = () => ({
  name: 'bin-files',
  load(id) {
    if (!/\.(bin|wav|ttf)$/.test(id)) return null
    this.addWatchFile(id)
    return { code: `export default ${JSON.stringify(readFileSync(id).toString('base64'))}`, moduleType: 'js' }
  },
})
export default plugin
