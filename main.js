'use strict';
// Processus principal : fenêtres (régie + sortie), menus, fichiers, écrans.
const { app, BrowserWindow, ipcMain, dialog, screen, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const updater = require('./updater');

let controlWin = null;
let outputWin = null;
let dirty = false;
let outputTarget = 'auto'; // 'auto' | 'window' | <display id>

const isMac = process.platform === 'darwin';

const webPrefs = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: false,
  backgroundThrottling: false, // le moteur de cues doit tourner même fenêtre en arrière-plan
};

// ---------- Fenêtre de régie ----------
function createControl() {
  controlWin = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1050, minHeight: 650,
    backgroundColor: '#111317', title: 'CueDeck',
    webPreferences: webPrefs,
  });
  controlWin.loadFile(path.join(__dirname, 'src/control/index.html'));
  controlWin.webContents.on('did-finish-load', checkMirror);

  controlWin.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(controlWin, {
      type: 'warning',
      buttons: ['Quitter sans enregistrer', 'Annuler'],
      defaultId: 1, cancelId: 1,
      message: 'Le projet contient des modifications non enregistrées.',
    });
    if (r === 1) e.preventDefault();
  });
  controlWin.on('closed', () => {
    controlWin = null;
    if (outputWin) outputWin.destroy();
    app.quit();
  });
}

// ---------- Fenêtre de sortie (projecteur) ----------
function pickDisplay() {
  if (outputTarget === 'window') return null;
  const displays = screen.getAllDisplays();
  if (outputTarget !== 'auto') {
    const d = displays.find((x) => String(x.id) === String(outputTarget));
    if (d) return d;
  }
  const primary = screen.getPrimaryDisplay();
  return displays.find((x) => x.id !== primary.id) || null;
}

let outputDisplayId = null; // écran sur lequel la sortie est en plein écran (null = mode fenêtre)

function createOutput() {
  if (outputWin) { outputWin.destroy(); outputWin = null; }
  const d = pickDisplay();
  const common = { backgroundColor: '#000000', show: false, webPreferences: webPrefs };
  outputDisplayId = d ? d.id : null;

  if (d) {
    // Plein écran "sans bordure" sur l'écran choisi (évite l'animation d'espace macOS)
    outputWin = new BrowserWindow({
      ...common,
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, resizable: false, movable: false, hasShadow: false, thickFrame: false,
      roundedCorners: false, // macOS : sinon les coins arrondis laissent voir le bureau
      enableLargerThanScreen: true, skipTaskbar: true, title: 'CueDeck — Sortie',
    });
    outputWin.setAlwaysOnTop(true, 'screen-saver');
    outputWin.setBounds(d.bounds);
  } else {
    outputWin = new BrowserWindow({
      ...common, width: 960, height: 540, title: 'CueDeck — Sortie (fenêtre)',
    });
    outputWin.setAspectRatio(16 / 9);
  }
  const win = outputWin;
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'src/output/output.html'));
  win.once('ready-to-show', () => {
    win.showInactive();
    fitOutput();
    if (controlWin) controlWin.focus();
  });
  win.on('closed', () => {
    if (outputWin !== win) return; // ancienne fenêtre remplacée
    outputWin = null;
    outputDisplayId = null;
    if (controlWin) controlWin.webContents.send('output-event', { type: 'reset' });
  });
  if (previewOn) startPreview();
  if (controlWin) controlWin.webContents.send('output-event', { type: 'reset' });
}

// Recale la sortie pour qu'elle couvre exactement tout l'écran : aucune bande du bureau ne doit
// rester visible (changement de résolution du projecteur, écrans de résolutions/échelles différentes…).
function fitOutput() {
  if (!outputWin || outputDisplayId == null) return;
  const d = screen.getAllDisplays().find((x) => x.id === outputDisplayId);
  if (!d) return;
  if (process.platform === 'win32') {
    // Sous Windows, le vrai plein écran gère seul les échelles d'affichage mixtes.
    if (!outputWin.isFullScreen()) {
      outputWin.setBounds(d.bounds);
      outputWin.setFullScreen(true);
    }
    return;
  }
  const b = outputWin.getBounds();
  const t = d.bounds;
  if (b.x !== t.x || b.y !== t.y || b.width !== t.width || b.height !== t.height) {
    outputWin.setBounds(t);
    outputWin.setBounds(t); // deuxième passe : nécessaire quand l'échelle change d'un écran à l'autre
  }
}

// ---------- Aperçu de la sortie dans la régie ----------
// Copie réelle de ce qu'affiche la fenêtre de sortie, réduite et envoyée ~10 fois par seconde.
let previewOn = false;
let previewPending = null;
let previewTimer = null;
let previewLast = 0;
const PREVIEW_INTERVAL = 100;
const PREVIEW_WIDTH = 640;

function flushPreview() {
  previewTimer = null;
  const img = previewPending;
  previewPending = null;
  if (!img || !controlWin || img.isEmpty()) return;
  previewLast = Date.now();
  const size = img.getSize();
  const small = size.width > PREVIEW_WIDTH ? img.resize({ width: PREVIEW_WIDTH, quality: 'good' }) : img;
  controlWin.webContents.send('output-preview', {
    url: 'data:image/jpeg;base64,' + small.toJPEG(80).toString('base64'),
    width: size.width, height: size.height,
  });
}

function startPreview() {
  if (!outputWin) return;
  const wc = outputWin.webContents;
  try { wc.endFrameSubscription(); } catch { /* pas encore abonné */ }
  wc.beginFrameSubscription(false, (image) => {
    previewPending = image;
    if (!previewTimer) previewTimer = setTimeout(flushPreview, Math.max(0, PREVIEW_INTERVAL - (Date.now() - previewLast)));
  });
  // Une image tout de suite, même si rien ne bouge à l'écran
  wc.capturePage().then((img) => { if (!previewPending) { previewPending = img; flushPreview(); } }).catch(() => {});
}

function stopPreview() {
  if (outputWin) { try { outputWin.webContents.endFrameSubscription(); } catch { /* ignore */ } }
  clearTimeout(previewTimer);
  previewTimer = null;
  previewPending = null;
}

function listDisplays() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: `${d.label || 'Écran ' + (i + 1)} — ${d.size.width}×${d.size.height}${d.id === primary.id ? ' (principal)' : ''}`,
    primary: d.id === primary.id,
  }));
}

function notifyDisplays() {
  checkMirror();
  if (controlWin) controlWin.webContents.send('displays-changed', listDisplays());
  const lost = outputTarget !== 'auto' && outputTarget !== 'window'
    && !screen.getAllDisplays().some((d) => String(d.id) === String(outputTarget));
  if (outputTarget === 'auto' || lost) createOutput();
  else setTimeout(fitOutput, 300);
}

// ---------- Détection de la recopie vidéo (macOS) ----------
// En recopie, macOS ne présente qu'un seul écran : le public verrait la régie.
let mirrorTimer = null;
function checkMirror() {
  if (!isMac) return;
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    execFile('/usr/sbin/system_profiler', ['SPDisplaysDataType', '-json'], { timeout: 15000 }, (err, out) => {
      if (err || !controlWin) return;
      try {
        const data = JSON.parse(out);
        const mirrored = (data.SPDisplaysDataType || []).some((gpu) =>
          (gpu.spdisplays_ndrvs || []).some((d) => d.spdisplays_mirror === 'spdisplays_on'));
        controlWin.webContents.send('mirror-status', mirrored);
      } catch { /* format inattendu : on ignore */ }
    });
  }, 800);
}

// ---------- Menus ----------
function send(action) { if (controlWin) controlWin.webContents.send('menu', action); }

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu', label: 'CueDeck' }] : []),
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau projet', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { type: 'separator' },
        { label: 'Ajouter des médias…', accelerator: 'CmdOrCtrl+I', click: () => send('import') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Quitter' }]),
      ],
    },
    {
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
        { label: 'Rétablir', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('redo') },
        { type: 'separator' },
        { role: 'cut', label: 'Couper' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' },
        { role: 'selectAll', label: 'Tout sélectionner' },
        { type: 'separator' },
        { label: 'Dupliquer la cue', accelerator: 'CmdOrCtrl+D', click: () => send('duplicate') },
      ],
    },
    {
      label: 'Show',
      submenu: [
        { label: 'Basculer Création / Show', accelerator: 'CmdOrCtrl+E', click: () => send('toggleMode') },
        { type: 'separator' },
        { label: 'Écran noir', accelerator: 'CmdOrCtrl+B', click: () => send('black') },
        { label: 'Tout arrêter (panique)', accelerator: 'CmdOrCtrl+.', click: () => send('panic') },
        { type: 'separator' },
        { label: 'Recréer la fenêtre de sortie', click: () => createOutput() },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { role: 'reload', label: 'Recharger' },
        { role: 'toggleDevTools', label: 'Outils de développement' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran (régie)' },
      ],
    },
    {
      label: 'Aide',
      submenu: [
        { label: 'Rechercher les mises à jour…', click: () => updater.checkManually() },
        { label: 'Page du projet sur GitHub', enabled: !!updater.projectPage(), click: () => shell.openExternal(updater.projectPage()) },
        { type: 'separator' },
        { label: `CueDeck version ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC ----------
ipcMain.on('to-output', (_e, msg) => { if (outputWin) outputWin.webContents.send('cmd', msg); });
ipcMain.on('to-control', (_e, msg) => { if (controlWin) controlWin.webContents.send('output-event', msg); });

ipcMain.handle('displays', () => listDisplays());
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.on('check-updates', () => updater.checkManually());
ipcMain.on('open-display-settings', () => {
  if (isMac) shell.openExternal('x-apple.systempreferences:com.apple.Displays-Settings.extension');
  else if (process.platform === 'win32') shell.openExternal('ms-settings:display');
});
ipcMain.on('preview-enable', (_e, on) => {
  previewOn = !!on;
  if (previewOn) startPreview(); else stopPreview();
});
ipcMain.handle('set-output', (_e, target) => { outputTarget = target || 'auto'; createOutput(); return true; });

ipcMain.on('set-dirty', (_e, value, title) => {
  dirty = !!value;
  if (!controlWin) return;
  if (isMac) controlWin.setDocumentEdited(dirty);
  controlWin.setTitle(`${title || 'Sans titre'}${dirty && !isMac ? ' •' : ''} — CueDeck`);
});

const MEDIA_FILTERS = {
  audio: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'] }],
  video: [{ name: 'Vidéo', extensions: ['mp4', 'm4v', 'mov', 'webm', 'mkv'] }],
  image: [{ name: 'Image', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'] }],
};
MEDIA_FILTERS.any = [{
  name: 'Médias',
  extensions: [...MEDIA_FILTERS.audio[0].extensions, ...MEDIA_FILTERS.video[0].extensions, ...MEDIA_FILTERS.image[0].extensions],
}];

ipcMain.handle('pick-media', async (_e, kind, multiple) => {
  const r = await dialog.showOpenDialog(controlWin, {
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: MEDIA_FILTERS[kind] || MEDIA_FILTERS.any,
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('files-exist', (_e, paths) => paths.map((p) => !!p && fs.existsSync(p)));

ipcMain.handle('open-project', async () => {
  const r = await dialog.showOpenDialog(controlWin, {
    properties: ['openFile'], filters: [{ name: 'Projet CueDeck', extensions: ['cuedeck', 'json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const dir = path.dirname(file);
  // Si un chemin absolu est introuvable, on tente le chemin relatif au projet (projet déplacé).
  for (const cue of data.cues || []) {
    if (cue.file && !fs.existsSync(cue.file) && cue.fileRel) {
      const alt = path.resolve(dir, cue.fileRel);
      if (fs.existsSync(alt)) cue.file = alt;
    }
    delete cue.fileRel;
  }
  return { path: file, data };
});

ipcMain.handle('save-project', async (_e, { filePath, data, saveAs }) => {
  let target = filePath;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(controlWin, {
      defaultPath: (data.name || 'Projet') + '.cuedeck',
      filters: [{ name: 'Projet CueDeck', extensions: ['cuedeck'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  const dir = path.dirname(target);
  const out = { ...data, cues: data.cues.map((c) => (c.file ? { ...c, fileRel: path.relative(dir, c.file) } : c)) };
  fs.writeFileSync(target, JSON.stringify(out, null, 2), 'utf8');
  return target;
});

// ---------- Démarrage ----------
app.whenReady().then(() => {
  buildMenu();
  createControl();
  createOutput();
  updater.init({ getWindow: () => controlWin, isDirty: () => dirty, markClean: () => { dirty = false; } });
  screen.on('display-added', notifyDisplays);
  screen.on('display-removed', notifyDisplays);
  screen.on('display-metrics-changed', () => { checkMirror(); setTimeout(fitOutput, 300); });
  setInterval(fitOutput, 2000); // filet de sécurité : la sortie doit toujours couvrir tout l'écran
});

app.on('window-all-closed', () => app.quit());
