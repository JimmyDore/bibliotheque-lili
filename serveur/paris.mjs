// L'heure de Paris, été comme hiver : le jour des suggestions, la pause du
// tri et l'heure de la collecte nocturne se comptent tous à Paris.

const FORMAT_PARIS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Le jour (AAAA-MM-JJ) et l'heure (HH:MM) à Paris. */
export function aParis(instant) {
  const p = {};
  for (const { type, value } of FORMAT_PARIS.formatToParts(instant)) p[type] = value;
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
}

/** Le jour (AAAA-MM-JJ) à Paris. */
export const jourDe = (instant) => aParis(instant).jour;

/** Le jour (AAAA-MM-JJ) décalé de `jours` jours. */
export function decaler(jour, jours) {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}
