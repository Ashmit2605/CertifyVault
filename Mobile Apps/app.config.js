
const apiUrl =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api'

const isProductionBuild =
  process.env.NODE_ENV === 'production' ||
  process.env.EAS_BUILD_PROFILE === 'production'

let parsedApiUrl

try {
  parsedApiUrl = new URL(apiUrl)
} catch {
  throw new Error('EXPO_PUBLIC_API_URL must be a valid URL.')
}

if (isProductionBuild && parsedApiUrl.protocol !== 'https:') {
  throw new Error(
    'Production builds require EXPO_PUBLIC_API_URL to use HTTPS.'
  )
}

const allowCleartextTraffic =
  !isProductionBuild && parsedApiUrl.protocol === 'http:'

module.exports = ({ config }) => ({
  ...config,
  ios: {
    ...(config.ios ?? {}),
    infoPlist: {
      ...(config.ios?.infoPlist ?? {}),
      ...(allowCleartextTraffic
        ? {
            NSAppTransportSecurity: {
              ...(config.ios?.infoPlist?.NSAppTransportSecurity ?? {}),
              NSAllowsLocalNetworking: true,
            },
            NSLocalNetworkUsageDescription:
              'Connect to the CertifyVault development API on your local network.',
          }
        : {}),
    },
  },
  plugins: [
    ...(config.plugins ?? []),
    ['expo-build-properties', { android: { usesCleartextTraffic: allowCleartextTraffic } }],
    'expo-sharing',
  ],
})
