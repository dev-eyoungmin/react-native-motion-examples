// raw textures and baked data (*.bin) are bundled as assets
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('bin');
// nitro-ui/ is a separate NitroUI app, with its own packages and multi-gigabyte builds
const nitroUI = path.join(__dirname, 'nitro-ui').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
config.resolver.blockList = [].concat(config.resolver.blockList ?? [], new RegExp(`^${nitroUI}/.*`));
module.exports = config;
