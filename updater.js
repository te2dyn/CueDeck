'use strict';
// Mises à jour depuis les « Releases » GitHub du projet.
// - Au démarrage : vérification silencieuse, simple notification dans la régie (jamais de fenêtre en plein show).
// - Menu Aide > Rechercher les mises à jour : vérification + proposition d'installation.
// - Mac : téléchargement du .zip puis remplacement de l'app une fois CueDeck fermé, et relance.
// - Windows : téléchargement de l'installeur puis lancement de celui-ci.
const { app, dialog, net, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const pkg = require('./package.json');
const REPO = pkg.updateRepo; // "proprietaire/depot"
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'CueDeck-updater' };

let ctx = null; // { getWindow, isDirty, markClean }
let pending = null; // infos sur la version disponible
let busy = false;

function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

function pickAsset(release) {
  const assets = release.assets || [];
  if (process.platform === 'darwin') return assets.find((a) => a.name.endsWith(`-mac-${process.arch}.zip`));
  if (process.platform === 'win32') return assets.find((a) => /-win-.*\.exe$/i.test(a.name));
  return null;
}

async function fetchLatest() {
  const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: HEADERS });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`);
  return res.json();
}

function send(channel, payload) {
  const win = ctx.getWindow();
  if (win) win.webContents.send(channel, payload);
}

async function check(manual) {
  if (!REPO) return;
  if (!app.isPackaged && !manual) return; // pas de vérification auto en développement
  const win = ctx.getWindow();
  try {
    const rel = await fetchLatest();
    const latest = rel ? rel.tag_name.replace(/^v/, '') : null;
    if (!rel || compareVersions(latest, app.getVersion()) <= 0) {
      if (manual) dialog.showMessageBox(win, { type: 'info', message: 'CueDeck est à jour', detail: `Vous utilisez la dernière version (${app.getVersion()}).` });
      return;
    }
    pending = { version: latest, notes: rel.body || '', asset: pickAsset(rel), page: rel.html_url };
    if (manual) await prompt();
    else send('update-available', { version: latest });
  } catch (err) {
    if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Impossible de vérifier les mises à jour', detail: `${err.message}\n\nVérifiez la connexion Internet.` });
  }
}

async function prompt() {
  const win = ctx.getWindow();
  if (!pending) return check(true);
  const notes = pending.notes.trim().slice(0, 900);
  const r = await dialog.showMessageBox(win, {
    type: 'info',
    buttons: ['Installer maintenant', 'Plus tard'],
    defaultId: 0, cancelId: 1,
    message: `CueDeck ${pending.version} est disponible`,
    detail: `Vous utilisez la version ${app.getVersion()}.${notes ? `\n\nNouveautés :\n${notes}` : ''}\n\nCueDeck va se fermer, s’installer puis se relancer.`,
  });
  if (r.response !== 0) return;
  if (ctx.isDirty()) {
    dialog.showMessageBox(win, { type: 'warning', message: 'Enregistrez d’abord votre projet', detail: 'La mise à jour ferme CueDeck. Enregistrez (⌘S / Ctrl+S) puis relancez la mise à jour.' });
    return;
  }
  if (!pending.asset) { shell.openExternal(pending.page); return; }
  await install(pending.asset);
}

async function download(asset, dest) {
  const res = await net.fetch(asset.browser_download_url, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
  if (!res.ok) throw new Error(`Téléchargement impossible (${res.status})`);
  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  const out = fs.createWriteStream(dest);
  const reader = res.body.getReader();
  let got = 0;
  let lastSent = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
    const p = total ? got / total : 0;
    const win = ctx.getWindow();
    if (win) win.setProgressBar(p);
    if (p - lastSent > 0.02) { lastSent = p; send('update-progress', p); }
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  if (total && got !== total) throw new Error('Téléchargement incomplet');
}

// Windows : juste après le téléchargement, l'antivirus analyse souvent l'installeur et le
// verrouille quelques secondes (erreur EBUSY). On réessaie pendant ~30 s avant d'abandonner.
async function launchInstaller(file) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(1000);
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(file, [], { detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
      });
      return;
    } catch (err) {
      const locked = ['EBUSY', 'EACCES', 'EPERM'].includes(err.code);
      if (!locked || attempt >= 30) {
        if (locked) shell.showItemInFolder(file); // ouvre le dossier : double-clic sur l'installeur
        throw new Error(locked
          ? `L’installeur reste bloqué par Windows (antivirus ?). Le dossier qui le contient vient de s’ouvrir : double-cliquez sur ${path.basename(file)} pour installer la mise à jour.`
          : err.message);
      }
      send('update-progress', 1);
      await wait(1000);
    }
  }
}

async function install(asset) {
  if (busy) return;
  busy = true;
  const win = ctx.getWindow();
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuedeck-update-'));
    const file = path.join(dir, asset.name);
    send('update-progress', 0);
    await download(asset, file);
    if (win) win.setProgressBar(-1);

    if (process.platform === 'darwin') {
      // Chemin de l'app en cours : .../CueDeck.app/Contents/MacOS/CueDeck
      const appPath = path.resolve(process.execPath, '..', '..', '..');
      if (!appPath.endsWith('.app')) throw new Error(`Emplacement de l’application inattendu : ${appPath}`);
      const script = path.join(dir, 'install.sh');
      fs.writeFileSync(script, [
        '#!/bin/bash',
        `APP=${JSON.stringify(appPath)}`,
        `DIR=${JSON.stringify(dir)}`,
        `ZIP=${JSON.stringify(file)}`,
        // Attendre la fermeture de CueDeck
        `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done`,
        '/usr/bin/ditto -x -k "$ZIP" "$DIR/new" || { open "$APP"; exit 1; }',
        'NEW=$(ls -d "$DIR"/new/*.app | head -1)',
        '[ -d "$NEW" ] || { open "$APP"; exit 1; }',
        // Copie à côté puis échange : l'ancienne version n'est supprimée que si la copie a réussi
        'rm -rf "$APP.update" && /usr/bin/ditto "$NEW" "$APP.update" || { open "$APP"; exit 1; }',
        'rm -rf "$APP" && mv "$APP.update" "$APP"',
        '/usr/bin/xattr -cr "$APP" 2>/dev/null',
        'open "$APP"',
        'rm -rf "$DIR"',
      ].join('\n'));
      spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'win32') {
      await launchInstaller(file);
    } else {
      shell.showItemInFolder(file);
      busy = false;
      return;
    }
    ctx.markClean();
    app.quit();
  } catch (err) {
    busy = false;
    if (win) win.setProgressBar(-1);
    send('update-progress', -1);
    dialog.showMessageBox(win, { type: 'error', message: 'La mise à jour a échoué', detail: err.message });
  }
}

module.exports = {
  init(context) {
    ctx = context;
    setTimeout(() => check(false), 5000);
  },
  checkManually: () => (pending ? prompt() : check(true)),
  projectPage: () => (REPO ? `https://github.com/${REPO}` : null),
};
