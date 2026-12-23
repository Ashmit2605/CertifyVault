// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    files: ['app/**/*.tsx', 'components/**/*.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: 'react-native',
          importNames: ['Pressable'],
          message: "NativeWind drops function styles on React Native's Pressable. Import it from '@/components/ui/pressable'.",
        }],
      }],
    },
  },
  {
    ignores: ['dist/*'],
  },
]);
