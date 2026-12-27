import type { ExpoConfig } from 'expo/config'

const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON
const config: ExpoConfig = {
  name: 'Vibesboard',
  slug: 'vibesboard',
  platforms: ['ios', 'android'],
  scheme: 'vibesboard',
  version: '1.0.0',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'com.vibesboard.mobile',
    supportsTablet: true,
    infoPlist: {
      NSSpeechRecognitionUsageDescription:
        'Transcribe speech on this device for dictation and hands-free agent chats.'
    }
  },
  android: {
    package: 'com.vibesboard.mobile',
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      foregroundImage: './assets/icon.png',
      backgroundColor: '#FFFFFF'
    },
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.SYSTEM_ALERT_WINDOW'
    ]
  },
  plugins: [
    ['expo-secure-store', { faceIDPermission: false }],
    [
      'expo-notifications',
      {
        defaultChannel: 'activity',
        mode:
          process.env.EAS_BUILD_PROFILE === 'production' ||
          process.env.EAS_BUILD_PROFILE === 'preview'
            ? 'production'
            : 'development'
      }
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'Select a picture to add to your agent’s knowledge base.',
        cameraPermission:
          'Photograph a document for your agent’s knowledge base.',
        microphonePermission:
          'Use your microphone when you choose Dictate or Hands-free in an agent chat.'
      }
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/icon.png',
        imageWidth: 184,
        backgroundColor: '#F4F7F5'
      }
    ]
  ],
  extra: projectId ? { eas: { projectId } } : {}
}
export default config
