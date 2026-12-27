import { Capacitor } from '@capacitor/core';
import type { ReadingTheme } from '../types/pdf';

/**
 * Returns true when running inside the packaged Capacitor Android/iOS native shell.
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const STATUS_BAR_BY_THEME: Record<ReadingTheme, { color: string; isDarkText: boolean }> = {
  light: { color: '#CBEBF3', isDarkText: true },
  dark: { color: '#15171A', isDarkText: false },
  sepia: { color: '#E5D4B7', isDarkText: true },
};

/**
 * Synchronizes the native Android/iOS status bar with the active PageGrid reading theme.
 * Safely no-ops on desktop web browsers and during tests.
 */
export async function syncNativeStatusBar(theme: ReadingTheme): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    const cfg = STATUS_BAR_BY_THEME[theme];
    await StatusBar.setBackgroundColor({ color: cfg.color });
    // Note: Capacitor Style.Light = dark text on light bar; Style.Dark = light text on dark bar.
    await StatusBar.setStyle({ style: cfg.isDarkText ? Style.Light : Style.Dark });
  } catch {
    // Ignore on unsupported platforms or early bootstrap.
  }
}

/**
 * Registers the Android hardware back button handler with a custom action stack callback.
 * Returning `true` consumes the back event; returning `false` exits the app.
 */
export async function registerNativeBackButton(
  onBack: () => boolean,
): Promise<() => void> {
  if (!isNativeApp()) {
    return () => {};
  }

  try {
    const { App } = await import('@capacitor/app');
    const listener = await App.addListener('backButton', () => {
      const handled = onBack();
      if (!handled) {
        void App.exitApp();
      }
    });
    return () => {
      void listener.remove();
    };
  } catch {
    return () => {};
  }
}
