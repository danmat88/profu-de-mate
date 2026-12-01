const { validateClientEnvironment } = require('./scripts/env/validate-client-env.cjs');

const PROFILE_ENVIRONMENT = {
  development: 'development',
  preview: 'preview',
  'production-apk': 'production-apk',
  production: 'production',
};

const PROFILE_APP_CHECK = {
  development: 'debug',
  preview: 'debug',
  // Preserve the explicit pre-Play APK channel; never embed a debug token.
  'production-apk': 'none',
  production: 'playIntegrity',
};

module.exports = ({ config }) => {
  const buildProfile = process.env.EAS_BUILD_PROFILE || (process.env.NODE_ENV === 'production' ? 'production' : undefined);
  if (buildProfile) {
    const environment = PROFILE_ENVIRONMENT[buildProfile];
    if (!environment) throw new Error(`Profil EAS necunoscut: ${buildProfile}`);
    validateClientEnvironment(environment, { expectedAppCheckProvider: PROFILE_APP_CHECK[buildProfile] });
  }

  return {
    ...config,
    android: {
      ...config.android,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
    },
    plugins: [
      ...config.plugins,
      [
        'expo-build-properties',
        {
          android: {
            compileSdkVersion: 36,
            targetSdkVersion: 36,
            buildToolsVersion: '36.0.0',
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            usesCleartextTraffic: false,
            networkInspector: false,
          },
        },
      ],
      [
        'expo-splash-screen',
        {
          backgroundColor: '#5218D2',
          // Matches the exact Royal-Violet curtain base of LaunchSplash for a zero-flash native handoff.
          image: './assets/brand/splash-transparent.png',
          imageWidth: 1,
          resizeMode: 'contain',
        },
      ],
      '@react-native-firebase/app',
      '@react-native-firebase/auth',
      '@react-native-firebase/app-check',
      '@react-native-firebase/crashlytics',
      'react-native-nitro-google-signin',
      'expo-secure-store',
    ],
  };
};
