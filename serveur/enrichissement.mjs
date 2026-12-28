// Enrichissement des livres qui entrent dans le catalogue : un classement de
// secours tout de suite, puis Claude Haiku en tâche de fond (un appel par
// livre, l'un après l'autre). La recherche n'attend jamais Haiku.
//
//   const enrichisseur = creerEnrichisseur({ db, maintenant, claude });
//   enrichisseur.planifier(ids)    // après rangerLivres ; rend la main aussitôt
//   await enrichisseur.fini()      // attend la fin de la file (tests, commandes)
//
// Sans jeton Claude ou en cas d'erreur, le classement de secours reste, et
// la fiche montre le résumé d'origine nettoyé.
import { livreParId, editionsDuLivre } from './livres.mjs';
import { PROVENANCES } from './catalogue/index.mjs';
import { classementDuLivre, enregistrerClassement } from './classements.mjs';
import { classerSecours } from './classement-secours.mjs';
import { demanderHaiku, VERSION_CONSIGNE } from './haiku.mjs';

const uniques = (liste) => [...new Set(liste.filter(Boolean))];

/** Ce que Haiku reçoit d'un livre : métadonnées publiques et résumé source nettoyé. */
function ficheHaiku(livre, editions) {
  return {
    titre: livre.titre,
    auteur: livre.auteur,
    serie: livre.serie,
    tome: livre.tome,
    annee: livre.annee,
    editeurs: uniques(editions.map((e) => e.editeur)),
    collections: uniques(editions.map((e) => e.collection)),
    genres: uniques(editions.flatMap((e) => e.infos?.genres ?? [])),
    resume: livre.resume,
    provenance: PROVENANCES[livre.resume_source] ?? null,
  };
}

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {() => Date} o.maintenant
 * @param {((args: string[], entree: string) => Promise<object>) | null} [o.claude]
 *   lanceur de `claude -p` (claude-cli.mjs) ; sans lui, Haiku n'est jamais appelé
 * @param {number} [o.parallele] appels à Haiku menés de front
 * @param {(message: string) => void} [o.journal] où noter les échecs de Haiku
 */
export function creerEnrichisseur({ db, maintenant, claude = null, parallele = 1, journal = () => {} }) {
  const files = Array.from({ length: parallele }, () => Promise.resolve());
  let tour = 0;
  const prevus = new Set();

  async function enrichir(id) {
    const livre = livreParId(db, id);
    if (!livre) return;
    try {
      const c = await demanderHaiku({ claude, fiche: ficheHaiku(livre, editionsDuLivre(db, id)) });
      enregistrerClassement(db, id, { ...c, resumeLu: livre.resume, par: 'haiku', consigne: VERSION_CONSIGNE }, maintenant().toISOString());
    } catch (e) {
      journal(`Haiku n'a pas classé le livre ${id} : ${e.message}`);
    }
  }

  return {
    /** Classe tout de suite les livres sans classement Haiku, et met Haiku en file. */
    planifier(ids) {
      for (const id of ids) {
        const livre = livreParId(db, id);
        if (!livre) continue;
        const actuel = classementDuLivre(db, id);
        // Déjà classé par Haiku sur ce même résumé : rien à refaire. La seconde
        // consigne n'a rien changé aux polars.
        const aJour = actuel?.consigne >= VERSION_CONSIGNE || actuel?.genre === 'polar';
        if (actuel?.par === 'haiku' && actuel.resumeLu === livre.resume && aJour) continue;
        if (actuel?.par !== 'haiku') {
          const secours = classerSecours(livre, editionsDuLivre(db, id));
          enregistrerClassement(db, id, { ...secours, par: 'secours' }, maintenant().toISOString());
        }
        if (!claude || prevus.has(id)) continue;
        prevus.add(id);
        const n = tour++ % parallele;
        files[n] = files[n].then(() => enrichir(id)).finally(() => prevus.delete(id));
      }
    },

    /** Attend que la file soit vide, y compris les livres ajoutés entre-temps. */
    async fini() {
      let attendues;
      do {
        attendues = [...files];
        await Promise.all(attendues);
      } while (attendues.some((f, i) => f !== files[i]));
    },
  };
}
