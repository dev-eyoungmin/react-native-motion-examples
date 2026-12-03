// TypeGPU: functions marked 'use gpu' are compiled to WGSL by its unplugin, here as a Rolldown plugin.
import typegpu from 'unplugin-typegpu/rolldown'
import type { BundlerPluginFactory } from 'nitro-ui-bundler'

const plugin: BundlerPluginFactory = () => typegpu({}) as ReturnType<BundlerPluginFactory>
export default plugin
