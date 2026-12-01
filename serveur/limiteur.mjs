// Limiteur d'échecs en mémoire, par clé (l'adresse IP), sur une fenêtre fixe.
// Seuls les échecs comptent ; au-delà de `max`, la clé est bloquée jusqu'à la
// fin de la fenêtre, même pour un bon code. Un seul processus : pas d'état partagé.
export function creerLimiteurEchecs({ max, fenetreMs, horloge = () => Date.now() }) {
  const echecs = new Map(); // clé -> { debut, n }

  const entree = (cle) => {
    const t = horloge();
    const e = echecs.get(cle);
    if (e && t - e.debut < fenetreMs) return e;
    echecs.delete(cle);
    return null;
  };

  return {
    bloque: (cle) => (entree(cle)?.n ?? 0) >= max,
    noterEchec(cle) {
      const t = horloge();
      if (echecs.size > 10_000) for (const [k, { debut }] of echecs) if (t - debut >= fenetreMs) echecs.delete(k);
      const e = entree(cle) ?? { debut: t, n: 0 };
      e.n += 1;
      echecs.set(cle, e);
    },
  };
}
