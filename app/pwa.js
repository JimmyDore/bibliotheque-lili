// Enregistre le service worker (sw.js). Une app restée ouverte en
// arrière-plan vérifie s'il y a du neuf quand elle revient au premier plan.
if ('serviceWorker' in navigator) {
  try {
    const enregistrement = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') enregistrement.update().catch(() => {});
    });
  } catch {
    // Pas de service worker (navigation privée…) : l'app marche quand même en ligne.
  }
}
