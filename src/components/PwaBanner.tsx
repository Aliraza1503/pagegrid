import { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { isNativeApp } from '../lib/nativeBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Dual-theme PWA status toast providing:
 * 1. Clean reload prompt when a new service worker activates.
 * 2. Optional standalone install prompt when supported by the browser.
 */
export function PwaBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (event: Event): void => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  if (isNativeApp()) {
    return null;
  }

  if (needRefresh) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pg-surface-raised fixed bottom-20 right-4 z-50 flex max-w-sm items-center gap-3 rounded-card-lg p-3.5 text-pg-text shadow-modal"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <span className="pg-alert-led h-2 w-2 rounded-full" aria-hidden="true" />
            <span>Update available</span>
          </div>
          <p className="mt-0.5 text-[11px] text-pg-text-muted">
            A newer version of PageGrid is ready for offline use.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void updateServiceWorker(true);
          }}
          className="pg-focus-ring pg-pill-primary inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reload</span>
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Dismiss update notification"
          className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (installEvent && !installDismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pg-surface-raised fixed bottom-20 right-4 z-40 flex max-w-xs items-center gap-3 rounded-card-lg p-3.5 text-pg-text shadow-modal"
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold">Install PageGrid</div>
          <p className="mt-0.5 text-[11px] text-pg-text-muted">
            Add to your desktop for fast offline reading.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void installEvent.prompt().then(() => {
              setInstallEvent(null);
            });
          }}
          className="pg-focus-ring pg-pill-primary inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Install</span>
        </button>
        <button
          type="button"
          onClick={() => setInstallDismissed(true)}
          aria-label="Dismiss install banner"
          className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return null;
}
