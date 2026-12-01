// Invite douce à mettre l'app sur l'écran d'accueil (Android, Chrome), en
// haut de À découvrir.
//
// - L'app tourne déjà installée (standalone…), ou a été installée depuis ce
//   navigateur : rien ne s'affiche.
// - Chrome propose l'installation (beforeinstallprompt) : l'événement est
//   gardé, le bouton « Installer » l'ouvre.
// - Sinon : le bouton ouvre un guide illustré (menu ⋮, puis « Ajouter à
//   l'écran d'accueil » ou « Installer l'application »).
// « Plus tard » cache l'invite jusqu'au prochain lancement.
const MODES_INSTALLEE = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay']
  .map((mode) => `(display-mode: ${mode})`)
  .join(', ');
const CLE_PLUS_TARD = 'lili-installation-plus-tard';
const CLE_INSTALLEE = 'lili-installee';

const lire = (stockage, cle) => {
  try {
    return globalThis[stockage].getItem(cle) === 'oui';
  } catch {
    return false;
  }
};
const noter = (stockage, cle) => {
  try {
    globalThis[stockage].setItem(cle, 'oui');
  } catch {
    // Pas de stockage : l'invite reviendra au prochain lancement.
  }
};

const installee = matchMedia(MODES_INSTALLEE).matches || navigator.standalone === true || lire('localStorage', CLE_INSTALLEE);
let invite = null; // l'événement beforeinstallprompt, gardé pour le bouton

if (!installee) {
  addEventListener('beforeinstallprompt', (evenement) => {
    // Invite écartée (« Plus tard ») : Chrome propose l'installation à sa façon.
    if (!document.getElementById('installer')) return;
    evenement.preventDefault();
    invite = evenement;
  });
  addEventListener('appinstalled', () => montrerInstallee());
  if (!lire('sessionStorage', CLE_PLUS_TARD)) afficherInvite();
}

function afficherInvite() {
  const invitation = document.createElement('section');
  invitation.className = 'installer';
  invitation.id = 'installer';
  invitation.setAttribute('aria-labelledby', 'installer-titre');
  invitation.innerHTML = `
    <div class="installer-haut">
      <img src="/icones/icone-192.png" alt="" width="64" height="64">
      <div>
        <h2 id="installer-titre">Garde ta bibliothèque sur ton écran d’accueil</h2>
        <p>Tu l’ouvriras d’un geste, comme une vraie app, même sans réseau.</p>
      </div>
    </div>
    <div class="installer-actions">
      <button class="action-principale" type="button" data-installer>Installer</button>
      <button class="installer-plus-tard" type="button">Plus tard</button>
    </div>`;
  const panneau = document.querySelector('[data-panneau="decouvrir"]') ?? document.querySelector('main') ?? document.body;
  const titre = panneau.querySelector('h1');
  if (titre) titre.after(invitation);
  else panneau.prepend(invitation);

  invitation.querySelector('[data-installer]').addEventListener('click', installer);
  invitation.querySelector('.installer-plus-tard').addEventListener('click', () => {
    noter('sessionStorage', CLE_PLUS_TARD);
    invitation.remove();
  });
}

async function installer() {
  if (!invite) {
    ouvrirGuide();
    return;
  }
  const evenement = invite;
  invite = null; // Chrome ne la propose qu'une fois
  try {
    await evenement.prompt();
    const { outcome } = await evenement.userChoice;
    if (outcome === 'accepted') montrerInstallee();
  } catch {
    ouvrirGuide();
  }
}

function montrerInstallee() {
  noter('localStorage', CLE_INSTALLEE);
  document.getElementById('guide-installation')?.close();
  const invitation = document.getElementById('installer');
  if (!invitation) return;
  invitation.classList.add('fait');
  invitation.innerHTML = `
    <div class="installer-haut">
      <img src="/icones/icone-192.png" alt="" width="64" height="64">
      <div>
        <h2 id="installer-titre">C’est fait&nbsp;!</h2>
        <p>Le chat t’attend sur ton écran d’accueil. Ouvre ta bibliothèque depuis là.</p>
      </div>
    </div>`;
}

function ouvrirGuide() {
  let guide = document.getElementById('guide-installation');
  if (!guide) {
    guide = document.createElement('dialog');
    guide.id = 'guide-installation';
    guide.className = 'guide';
    guide.setAttribute('aria-labelledby', 'guide-titre');
    guide.innerHTML = `
      <h2 id="guide-titre" tabindex="-1" autofocus>L’ajouter en 3&nbsp;gestes</h2>
      <ol class="etapes">
        <li>
          <p><span class="numero">1</span>Touche les <strong>3 petits points ⋮</strong> en haut à droite de Chrome.</p>
          <div class="illu illu-barre" aria-hidden="true">
            <span class="illu-adresse"></span>
            <span class="illu-points">⋮</span>
          </div>
        </li>
        <li>
          <p><span class="numero">2</span>Touche <strong>«&nbsp;Ajouter à l’écran d’accueil&nbsp;»</strong>. Chez certains, c’est <strong>«&nbsp;Installer l’application&nbsp;»</strong>.</p>
          <div class="illu illu-menu" aria-hidden="true">
            <span>Nouvel onglet</span>
            <span>Historique</span>
            <span class="illu-choix">Ajouter à l’écran d’accueil</span>
            <span>Paramètres</span>
          </div>
        </li>
        <li>
          <p><span class="numero">3</span>Touche <strong>«&nbsp;Installer&nbsp;»</strong>. Le chat arrive sur ton écran d’accueil.</p>
          <div class="illu illu-fenetre" aria-hidden="true">
            <div class="illu-appli"><img src="/icones/icone-192.png" alt="" width="48" height="48"><span>Bibliothèque</span></div>
            <div class="illu-boutons"><span>Annuler</span><span class="illu-choix">Installer</span></div>
          </div>
        </li>
      </ol>
      <p class="guide-note">Le chat est déjà sur ton écran d’accueil&nbsp;? Ouvre ta bibliothèque depuis là.</p>
      <button class="action-principale" type="button" data-fermer>J’ai compris</button>`;
    guide.querySelector('.illu-adresse').textContent = location.host;
    guide.querySelector('[data-fermer]').addEventListener('click', () => guide.close());
    document.body.append(guide);
  }
  guide.showModal();
}
