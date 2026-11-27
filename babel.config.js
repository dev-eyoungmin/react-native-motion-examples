// TypeGPU: functions marked 'use gpu' are compiled to WGSL by the unplugin. The GPU work is driven from the JS thread.
module.exports = (api) => {
  api.cache(true);
  return { presets: ['babel-preset-expo'], plugins: ['unplugin-typegpu/babel'] };
};
