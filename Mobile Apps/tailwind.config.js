/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // NativeWind's web runtime calls colorScheme.set() once the stylesheet loads,
  // which throws under the default 'media' mode. 'class' avoids the crash; the
  // app's light/dark theming comes from React Native's useColorScheme instead.
  darkMode: 'class',
  theme: {
    extend: {},
  },
  plugins: [],
};
