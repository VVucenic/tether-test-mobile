const { getDefaultConfig } = require('expo/metro-config'); // or 'metro-config' for bare RN

const config = getDefaultConfig(__dirname);

config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  'sodium-native': require.resolve('sodium-javascript'),
};

module.exports = config;
