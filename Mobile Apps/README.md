# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

## Connecting to the local API from a phone

Set `EXPO_PUBLIC_API_URL` in `.env` to the computer's LAN address, for example
`http://192.168.1.20:5000/api`, and keep the phone and computer on the same
network. Restart Metro after changing `.env`. For a physical iPhone using a
development build, rebuild and reinstall after changing the native app
configuration; development builds allow local HTTP, while production builds
require an HTTPS API URL. Android emulators use `http://10.0.2.2:5000/api`
instead of the computer's LAN address.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

## Android development build and Google sign-in

Google sign-in uses Clerk's browser-based `useSSO()` flow. The app scheme is
`certifyvault`; in a native Android build the OAuth return URL is
`certifyvault://sso-callback`. Add that URL to the Clerk instance's allowed
redirect URLs so Clerk can include the OAuth callback nonce. The
`clerk://com.certifyvault.app.callback` native-app URL is a separate callback
and does not replace this URL.

Expo Go uses a changing `exp://.../--/sso-callback` URL instead of the app's
`certifyvault` scheme. For repeatable physical-device testing, use a
development build:

```bash
npm install
npx expo run:android --device
```

After the development build is installed, start Metro for it with:

```bash
npx expo start --dev-client
```

The Android package name and URL scheme are configured in `app.json`; rebuild
the native app after changing either. In Google Cloud, configure a Google OAuth
client for Clerk only if using custom Google credentials, and use the redirect
URI that Clerk displays for its Google social connection. This app does not use
the native Google Sign-In SDK or require an Android OAuth client/SHA fingerprint
for this browser-based flow.

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

### How the return from Google is handled

Android delivers `certifyvault://sso-callback` to both Clerk and Expo Router.
While the sign-in screen is waiting, `app/+native-intent.tsx` keeps the router
out so Clerk alone handles it. If Android closed the app in the meantime,
`app/(auth)/sso-callback.tsx` finishes the sign-in instead.

## UI rule: Pressable

Import `Pressable` from `@/components/ui/pressable`, not from `react-native`.
NativeWind discards function styles (`style={({ pressed }) => ...}`) on the
React Native one. ESLint enforces this.
