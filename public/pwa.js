// PWA Service Worker registration, install prompt, and offline status
(function () {
  let deferredPrompt = null;
  const pwaState = {
    isInstallable: false,
    isInstalled:
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true,
    isIOS: /iphone|ipad|ipod/i.test(window.navigator.userAgent || ''),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true
  };

  function emit() {
    window.dispatchEvent(new CustomEvent('gp-pwa-change', { detail: { ...pwaState } }));
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    pwaState.isInstallable = true;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    pwaState.isInstallable = false;
    pwaState.isInstalled = true;
    emit();
  });

  window.addEventListener('online', () => {
    pwaState.isOnline = true;
    emit();
  });

  window.addEventListener('offline', () => {
    pwaState.isOnline = false;
    emit();
  });

  async function install() {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      deferredPrompt = null;
      pwaState.isInstallable = false;
      pwaState.isInstalled = true;
      emit();
      return true;
    }
    return false;
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  window.GPPWA = {
    getState: () => ({ ...pwaState }),
    install
  };
})();
