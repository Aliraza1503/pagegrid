import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pagegrid.app',
  appName: 'PageGrid',
  webDir: 'dist',
  server: {
    // HTTPS scheme guarantees full Web Worker, SubtleCrypto, and IndexedDB support inside WebView.
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#15171A',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      launchAutoHide: true,
      backgroundColor: '#163A40',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#163A40',
      style: 'DARK',
    },
  },
};

export default config;
