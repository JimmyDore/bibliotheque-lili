// Nouveautés : les livres à paraître et sortis depuis un an des auteurs suivis,
// la pastille de l'onglet, et « Suivre cet auteur » sur la fiche d'un livre.
import { api } from './etat.js';
import { carte } from './chercher.js';
import { direDoucement } from './hors-ligne.js';
import { ajouter } from './liste.js';
import { bouton } from './rendu.js';

const panneau = document.querySelector('[data-panneau="nouveautes"]');
const groupes = panneau.querySelector('[data-nouveautes-groupes]');
const etat = panneau.querySelector('[data-nouveautes-etat]');
const suivis = panneau.querySelector('[data-suivis]');
const pastille = document.querySelector('[data-pastille]');
const zoneSuivre = document.querySelector('[data-fiche-suivre]');
const ERREUR = 'Ça n’a pas marché. Vérifie la connexion et réessaie.';

const montree = () => location.hash === '#nouveautes';

function direPastille(n) {
  pastille.hidden = !n;
  pastille.textContent = n > 9 ? '9+' : n;
  pastille.setAttribute('aria-label', `${n} à voir`);
}

function direDate({ date, precise }, aVenir) {
  if (!precise) return aVenir ? `Prévu en ${date.slice(0, 4)}` : `Paru en ${date.slice(0, 4)}`;
  const annee = date.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' };
  const jour = new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...annee }).replace(/^1 /, '1er ');
  return `${aVenir ? 'Sortie le' : 'Sorti le'} ${jour}`;
}

function ligne(livre, aVenir, marquer) {
  const li = carte(livre);
  li.classList.add('envie');
  // La date de sortie remplace l'année seule.
  const date = document.createElement('span');
  date.className = 'nouveaute-date';
  if (livre.aVoir && marquer) {
    const marque = document.createElement('b');
    marque.textContent = 'Nouveau';
    date.append(marque);
  }
  date.append(direDate(livre.parution, aVenir));
  const annee = li.querySelector('.resultat-annee');
  if (annee) annee.replaceWith(date);
  else li.querySelector('[data-etat-livre]').before(date);
  const boutons = document.createElement('div');
  boutons.className = 'envie-boutons';
  poserBoutons(boutons, livre);
  li.append(boutons);
  return li;
}

function poserBoutons(zone, livre) {
  const libre = !livre.etat.liste && !livre.etat.lu;
  zone.replaceChildren(...(libre ? [bouton('Dans ma liste', 'envie-statut', () => ajouter(livre), { icone: 'plus' })] : []));
}

let affiches = new Map();

function groupe(titre, livres, aVenir, marquer) {
  if (!livres.length) return [];
  const section = document.createElement('section');
  section.className = 'groupe-nouveautes';
  const h2 = document.createElement('h2');
  h2.textContent = titre;
  const ul = document.createElement('ul');
  ul.className = 'resultats';
  ul.append(...livres.map((l) => ligne(l, aVenir, marquer)));
  section.append(h2, ul);
  return [section];
}

function dessinerSuivis(auteurs) {
  suivis.hidden = !auteurs.length;
  suivis.querySelector('[data-suivis-nombre]').textContent = auteurs.length;
  suivis.querySelector('[data-suivis-liste]').replaceChildren(
    ...auteurs.map((auteur) => {
      const li = document.createElement('li');
      const nom = document.createElement('span');
      nom.textContent = auteur;
      li.append(
        nom,
        bouton('Ne plus suivre', 'action-discrete', async () => {
          try {
            await api('/api/suivis', { method: 'DELETE', corps: { auteur } });
            await charger();
          } catch {
            etat.textContent = ERREUR;
          }
        }),
      );
      return li;
    }),
  );
}

async function charger() {
  let r;
  try {
    r = await api('/api/nouveautes');
  } catch {
    etat.textContent = 'Impossible d’afficher les nouveautés pour l’instant.';
    return;
  }
  affiches = new Map([...r.aParaitre, ...r.sortis].map((l) => [l.id, l]));
  if (affiches.size) etat.textContent = '';
  else etat.textContent = r.auteurs.length ? 'Rien de neuf chez tes auteurs pour l’instant.' : 'Suis un auteur depuis la fiche d’un de ses livres : ses nouveautés arriveront ici.';
  // À la première visite, tout serait « Nouveau » : l'étiquette ne dirait rien.
  const marquer = [...affiches.values()].some((l) => !l.aVoir);
  groupes.replaceChildren(...groupe('À paraître', r.aParaitre, true, marquer), ...groupe('Déjà sortis', r.sortis, false, marquer));
  dessinerSuivis(r.auteurs);
  if (montree() && [...affiches.values()].some((l) => l.aVoir)) {
    api('/api/nouveautes/vues', { method: 'POST' }).then(() => direPastille(0), () => {});
  }
}

// Fiche d'un livre : suivre son auteur.
function poserSuivre(livre) {
  if (!livre.auteur) {
    zoneSuivre.replaceChildren();
    return;
  }
  const suivi = livre.auteurSuivi;
  const b = bouton(suivi ? 'Auteur suivi' : 'Suivre cet auteur', suivi ? 'action-discrete' : 'action-secondaire', async () => {
    try {
      await api('/api/suivis', { method: suivi ? 'DELETE' : 'PUT', corps: { auteur: livre.auteur } });
    } catch {
      direDoucement(ERREUR);
      return;
    }
    livre.auteurSuivi = !suivi;
    poserSuivre(livre);
    direDoucement(suivi ? `Tu ne suis plus ${livre.auteur}.` : `Les nouveautés de ${livre.auteur} arriveront dans l’onglet Nouveautés.`);
    if (montree()) charger();
    // Relit la fiche, pour que sa copie hors connexion soit à jour.
    api(`/api/livres/${livre.id}`).catch(() => {});
  }, { icone: suivi ? 'coche' : 'plus' });
  b.setAttribute('aria-pressed', String(Boolean(suivi)));
  zoneSuivre.replaceChildren(b);
}
document.addEventListener('fiche-ouverte', ({ detail }) => poserSuivre(detail));

document.addEventListener('etat-livre', ({ detail: { id, etat: nouvel } }) => {
  const livre = affiches.get(id);
  const zone = groupes.querySelector(`[data-livre-id="${id}"] .envie-boutons`);
  if (!livre || !zone) return;
  livre.etat = nouvel;
  poserBoutons(zone, livre);
});
window.addEventListener('hashchange', () => {
  if (montree()) charger();
});
document.addEventListener('reseau', ({ detail }) => {
  if (detail.enLigne && montree()) charger();
});
async function relirePastille() {
  try {
    direPastille((await api('/api/nouveautes/a-voir')).aVoir);
  } catch {
    // Hors connexion et rien en cache : pas de pastille.
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !montree()) relirePastille();
});
if (montree()) charger();
else relirePastille();
