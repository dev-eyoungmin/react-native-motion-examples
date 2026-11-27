// raw textures and baked data (*.bin) are bundled as assets
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('bin');
module.exports = config;
