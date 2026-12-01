// Gestion des comptes, en ligne de commande :
//
//   npm run compte -- creer <Prénom>
//   npm run compte -- regenerer <id>
//   npm run compte -- liste
//   npm run compte -- amorce <id> "Auteur" ["Auteur"…]
//
// En production : ssh hetzner docker exec bibliotheque-lili-web npm run compte -- …
// L'URL de connexion (qui contient le code) n'est qu'affichée : elle n'est
// écrite nulle part ailleurs, et la base n'en garde que le sha256.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ouvrirBase, FICHIER_BASE } from './base.mjs';
import { creerCompte, regenererCode, listerComptes, compteParId } from './comptes.mjs';
import { reglerAmorce } from './profil.mjs';

const USAGE = `Usage :
  npm run compte -- creer <Prénom>
  npm run compte -- regenerer <id>
  npm run compte -- liste
  npm run compte -- amorce <id> "Auteur" ["Auteur"…]   (suggestions d'un compte sans lectures)`;

/** @returns {number} code de sortie : 0 OK, 1 échec, 2 mauvais usage */
export function executer(args, { db, urlBase, sortie = console.log, erreur = console.error, maintenant = () => new Date() }) {
  const [commande, ...reste] = args;
  const url = (code) => `${urlBase.replace(/\/+$/, '')}/c/${code}`;
  const mauvaisUsage = () => {
    erreur(USAGE);
    return 2;
  };
  try {
    switch (commande) {
      case 'creer': {
        if (reste.length !== 1) return mauvaisUsage();
        const { id, code } = creerCompte(db, { prenom: reste[0], maintenant });
        sortie(`Compte ${id} créé (${reste[0]}). URL de connexion, à garder pour le QR code :`);
        sortie(url(code));
        return 0;
      }
      case 'regenerer': {
        if (reste.length !== 1 || !/^\d+$/.test(reste[0])) return mauvaisUsage();
        const { code, version } = regenererCode(db, Number(reste[0]));
        sortie(`Compte ${reste[0]} : nouveau code (version ${version}), l'ancien lien et les anciens cookies ne marchent plus. URL de connexion :`);
        sortie(url(code));
        return 0;
      }
      case 'liste': {
        if (reste.length) return mauvaisUsage();
        const comptes = listerComptes(db);
        if (!comptes.length) sortie('Aucun compte.');
        for (const c of comptes) sortie(`${c.id}\t${c.prenom}\tversion ${c.version}\tcréé le ${c.cree_le}`);
        return 0;
      }
      case 'amorce': {
        if (reste.length < 2 || !/^\d+$/.test(reste[0])) return mauvaisUsage();
        const id = Number(reste[0]);
        if (!compteParId(db, id)) throw new Error(`Aucun compte ${id}.`);
        reglerAmorce(db, id, reste.slice(1));
        sortie(`Compte ${id} : amorce réglée (${reste.slice(1).join(', ')}). Elle sert tant que le compte n'a aucune lecture.`);
        return 0;
      }
      default:
        return mauvaisUsage();
    }
  } catch (e) {
    erreur(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dossier = process.env.DATA_DIR?.trim() || './donnees';
  mkdirSync(dossier, { recursive: true });
  const db = ouvrirBase(join(dossier, FICHIER_BASE));
  const urlBase = process.env.APP_URL?.trim() || 'https://library.jimmydore.fr';
  process.exitCode = executer(process.argv.slice(2), { db, urlBase });
  db.close();
}
