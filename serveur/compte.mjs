// Gestion des comptes, en ligne de commande :
//
//   npm run compte -- creer <Prénom>
//   npm run compte -- regenerer <id>
//   npm run compte -- liste
//   npm run compte -- amorce <id> "Auteur" ["Auteur"…]
//   npm run compte -- reponses <id>
//   npm run compte -- importer-reponses <id> [--essai]
//
// En production : ssh hetzner docker exec library-web npm run compte -- …
// L'URL de connexion (qui contient le code) n'est qu'affichée : elle n'est
// écrite nulle part ailleurs, et la base n'en garde que le sha256.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lireConfig, ouvrirDonnees } from './config.mjs';
import { creerCompte, regenererCode, listerComptes, compteParId } from './comptes.mjs';
import { reglerAmorce } from './profil.mjs';
import { reponsesDuCompte } from './mes-auteurs.mjs';
import { importerReponses } from './import-reponses.mjs';

const USAGE = `Usage :
  npm run compte -- creer <Prénom>
  npm run compte -- regenerer <id>
  npm run compte -- liste
  npm run compte -- amorce <id> "Auteur" ["Auteur"…]   (suggestions d'un compte sans lectures)
  npm run compte -- reponses <id>   (page « Mes auteurs », en JSON)
  npm run compte -- importer-reponses <id> [--essai]   (les range dans sa bibliothèque ; --essai : bilan seul)`;

/** @returns {number} code de sortie : 0 OK, 1 échec, 2 mauvais usage */
export function executer(args, { db, urlBase, dossierMesAuteurs, sortie = console.log, erreur = console.error, maintenant = () => new Date() }) {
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
      case 'reponses': {
        if (reste.length !== 1 || !/^\d+$/.test(reste[0])) return mauvaisUsage();
        const id = Number(reste[0]);
        if (!compteParId(db, id)) throw new Error(`Aucun compte ${id}.`);
        sortie(JSON.stringify(reponsesDuCompte(db, id), null, 2));
        return 0;
      }
      case 'importer-reponses': {
        const essai = reste[1] === '--essai';
        if (!/^\d+$/.test(reste[0] ?? '') || reste.length > (essai ? 2 : 1)) return mauvaisUsage();
        const id = Number(reste[0]);
        if (!compteParId(db, id)) throw new Error(`Aucun compte ${id}.`);
        const lire = (nom) => JSON.parse(readFileSync(join(dossierMesAuteurs, String(id), nom), 'utf8'));
        const bilan = importerReponses(db, id, { auteurs: lire('livres.json'), correspondances: lire('import.json'), essai }, maintenant);
        sortie(`${essai ? 'Essai, rien n’est écrit. ' : ''}${JSON.stringify(bilan, null, 2)}`);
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
  const config = lireConfig();
  const db = ouvrirDonnees(config.dossierDonnees);
  process.exitCode = executer(process.argv.slice(2), { db, urlBase: config.urlApp, dossierMesAuteurs: join(config.dossierDonnees, 'mes-auteurs') });
  db.close();
}
