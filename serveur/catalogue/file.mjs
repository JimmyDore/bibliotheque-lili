// File d'attente polie pour une source : un espacement minimal entre deux
// appels et, au besoin, un plafond d'appels sur une minute glissante.

/**
 * @param {object} o
 * @param {number} [o.espacementMs] délai minimal entre deux appels
 * @param {number} [o.parMinute] plafond sur 60 s glissantes
 * @param {() => Date} o.maintenant horloge
 * @param {(ms: number) => Promise<void>} o.attendre
 */
export function creerFile({ espacementMs = 0, parMinute = Infinity, maintenant, attendre }) {
  const passes = []; // instants des derniers appels
  let suite = Promise.resolve();

  const delai = () => {
    const t = maintenant().getTime();
    while (passes.length && passes[0] <= t - 60_000) passes.shift();
    let d = 0;
    if (passes.length) d = Math.max(d, passes.at(-1) + espacementMs - t);
    if (passes.length >= parMinute) d = Math.max(d, passes[passes.length - parMinute] + 60_000 - t);
    return d;
  };

  /** Lance `tache` à son tour. */
  return function passer(tache) {
    const tour = suite.then(async () => {
      for (let d = delai(); d > 0; d = delai()) await attendre(d);
      passes.push(maintenant().getTime());
    });
    suite = tour.catch(() => {});
    return tour.then(tache);
  };
}
