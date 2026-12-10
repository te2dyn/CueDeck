'use strict';
/* =====================================================================
   CueDeck — fenêtre de régie
   - Modèle : projet { name, settings, cues[] }
   - Moteur : instances en cours (Map iid -> instance)
   - Interface : liste de cues, inspecteur, panneau show, cues en cours
   ===================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const now = () => performance.now();
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => 'c' + Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------------
// Types de cues
// ---------------------------------------------------------------------
const TYPES = {
  audio: { label: 'Audio', icon: '♪', color: '#4fa3ff' },
  video: { label: 'Vidéo', icon: '▶', color: '#b07cff' },
  image: { label: 'Image', icon: '▣', color: '#3fcf8e' },
  text: { label: 'Texte', icon: 'T', color: '#ffb547' },
  fade: { label: 'Fondu', icon: '◢', color: '#ff7ab6' },
  stop: { label: 'Stop', icon: '■', color: '#ff5c5c' },
  black: { label: 'Écran noir', icon: '●', color: '#8a8f98' },
  memo: { label: 'Mémo', icon: '✎', color: '#c9c9c9' },
};
const MEDIA_TYPES = ['audio', 'video', 'image', 'text'];
const EXT = {
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'],
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'],
};
const typeForPath = (p) => Object.keys(EXT).find((t) => EXT[t].includes(api.extname(p)));

const DEFAULTS = {
  audio: { file: '', volume: 100, start: 0, end: 0, fadeIn: 0, fadeOut: 0, loop: false },
  video: { file: '', volume: 100, start: 0, end: 0, fadeIn: 0.5, fadeOut: 0.5, loop: false, fit: 'contain', replace: true },
  image: { file: '', duration: 0, fadeIn: 0.5, fadeOut: 0.5, fit: 'contain', replace: true },
  text: { text: 'Votre texte', fontSize: 72, color: '#ffffff', bgColor: '#000000', bgOpacity: 0, position: 'bottom', align: 'center', duration: 0, fadeIn: 0.5, fadeOut: 0.5, replace: false },
  fade: { target: '', fadeWhat: 'both', targetLevel: 0, fadeDuration: 3, stopAfter: true },
  stop: { target: '', fadeDuration: 1 },
  black: { fadeDuration: 1 },
  memo: {},
};

// ---------------------------------------------------------------------
// État
// ---------------------------------------------------------------------
const state = {
  project: newProject(),
  filePath: null,
  dirty: false,
  mode: 'edit',
  selectedId: null, // cue affichée dans l'inspecteur
  playheadId: null, // prochaine cue du déroulé (GO)
  showStart: null,
  lastGo: 0,
  lastPanic: 0,
  missing: new Set(),
  undo: [],
  redo: [],
};
const running = new Map(); // iid -> instance
let iidCounter = 0;

function newProject() {
  return { app: 'CueDeck', version: 1, name: 'Sans titre', settings: { audioDevice: '' }, cues: [] };
}
const cues = () => state.project.cues;
const cueById = (id) => cues().find((c) => c.id === id);
const indexOf = (id) => cues().findIndex((c) => c.id === id);
const selected = () => cueById(state.selectedId);
const playhead = () => cueById(state.playheadId);
// Déroulé du show = toutes les cues sauf les médias prioritaires
const seq = () => cues().filter((c) => !c.priority);
const priorityCues = () => cues().filter((c) => c.priority);

// Sélection : l'inspecteur suit toujours, le curseur du show seulement pour les cues du déroulé
function setSelection(id) {
  state.selectedId = id;
  const c = cueById(id);
  if (!c || !c.priority) state.playheadId = id;
  if (state.playheadId && !cueById(state.playheadId)) state.playheadId = seq()[0]?.id ?? null;
}

function nextNumber() {
  const nums = cues().map((c) => parseFloat(c.number)).filter((n) => !isNaN(n));
  return String(nums.length ? Math.floor(Math.max(...nums)) + 1 : 1);
}

function makeCue(type, extra = {}) {
  return {
    id: uid(), number: nextNumber(), type, name: TYPES[type].label, notes: '',
    preWait: 0, continueMode: 'none', priority: false, hotkey: '',
    ...structuredClone(DEFAULTS[type]),
    ...extra,
  };
}

// ---------------------------------------------------------------------
// Modifications, annuler / rétablir
// ---------------------------------------------------------------------
function snapshot() { return JSON.stringify(cues()); }
function pushUndo() {
  state.undo.push(snapshot());
  if (state.undo.length > 100) state.undo.shift();
  state.redo = [];
}
function restore(json) {
  state.project.cues = JSON.parse(json);
  setSelection(cueById(state.selectedId) ? state.selectedId : cues()[0]?.id ?? null);
  markDirty();
  renderAll();
}
function undo() { if (state.undo.length) { state.redo.push(snapshot()); restore(state.undo.pop()); } }
function redo() { if (state.redo.length) { state.undo.push(snapshot()); restore(state.redo.pop()); } }

function markDirty(value = true) {
  state.dirty = value;
  api.setDirty(value, state.project.name);
  $('#project-name').textContent = state.project.name + (value ? ' •' : '');
}

function insertCues(newCues) {
  if (!newCues.length) return;
  pushUndo();
  // Numérotation séquentielle des nouvelles cues (sinon un lot reçoit le même numéro)
  let n = parseInt(nextNumber(), 10);
  for (const c of newCues) c.number = String(n++);
  const at = state.selectedId ? indexOf(state.selectedId) + 1 : cues().length;
  cues().splice(at, 0, ...newCues);
  setSelection(newCues[0].id);
  newCues.forEach(probeMedia);
  markDirty();
  renderAll();
}

async function addCue(type) {
  if (state.mode !== 'edit') return;
  if (['audio', 'video', 'image'].includes(type)) {
    const paths = await api.pickMedia(type, true);
    if (!paths.length) return;
    insertCues(paths.map((p) => makeCue(type, { file: p, name: api.basename(p) })));
    return;
  }
  const cue = makeCue(type);
  if (type === 'fade' || type === 'stop') {
    // Cible par défaut : la cue média la plus proche au-dessus
    const at = state.selectedId ? indexOf(state.selectedId) : cues().length - 1;
    for (let i = at; i >= 0; i--) if (MEDIA_TYPES.includes(cues()[i].type)) { cue.target = cues()[i].id; break; }
    if (cue.target) cue.name = `${TYPES[type].label} « ${cueById(cue.target).name} »`;
  }
  insertCues([cue]);
}

function addFiles(paths) {
  const list = [];
  const ignored = [];
  for (const p of paths) {
    const type = typeForPath(p);
    if (type) list.push(makeCue(type, { file: p, name: api.basename(p) }));
    else ignored.push(api.basename(p) + '.' + api.extname(p));
  }
  insertCues(list);
  if (ignored.length) toast(`Format non pris en charge : ${ignored.join(', ')}`, 'warn');
}

function deleteSelected() {
  const cue = selected();
  if (!cue || state.mode !== 'edit') return;
  pushUndo();
  const i = indexOf(cue.id);
  cues().splice(i, 1);
  setSelection((cues()[i] || cues()[i - 1])?.id ?? null);
  markDirty();
  renderAll();
}

function duplicateSelected() {
  const cue = selected();
  if (!cue || state.mode !== 'edit') return;
  insertCues([{ ...structuredClone(cue), id: uid(), number: nextNumber(), name: cue.name + ' (copie)' }]);
}

function moveCue(id, toIndex) {
  const from = indexOf(id);
  if (from < 0) return;
  pushUndo();
  const [c] = cues().splice(from, 1);
  cues().splice(toIndex > from ? toIndex - 1 : toIndex, 0, c);
  markDirty();
  renderList();
}

function select(id) {
  setSelection(id);
  // Mise à jour légère (pas de reconstruction de la liste : garde le glisser-déposer fonctionnel)
  for (const row of $$('#cue-body tr.cue')) {
    row.classList.toggle('selected', row.dataset.id === state.selectedId);
    row.querySelector('.c-ph').textContent = row.dataset.id === state.playheadId ? '▶' : '';
  }
  for (const t of $$('#hot-list .hot-tile')) t.classList.toggle('selected', t.dataset.id === state.selectedId);
  renderInspector();
  renderNext();
  const row = $(`tr.cue[data-id="${id}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
}

function moveSelection(delta) {
  const list = seq();
  if (!list.length) return;
  let i = list.findIndex((c) => c.id === state.playheadId);
  i = i < 0 ? (delta > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + delta));
  select(list[i].id);
}

// Durée du média (pour l'affichage) + détection de format illisible
function probeMedia(cue) {
  if (!['audio', 'video'].includes(cue.type) || !cue.file) return;
  const el = document.createElement(cue.type === 'video' ? 'video' : 'audio');
  el.preload = 'metadata';
  el.onloadedmetadata = () => { cue.mediaDuration = el.duration; cue.unsupported = false; renderList(); el.removeAttribute('src'); };
  el.onerror = () => { cue.unsupported = !state.missing.has(cue.file); renderList(); };
  el.src = api.fileUrl(cue.file);
}

// ---------------------------------------------------------------------
// Moteur de lecture
// ---------------------------------------------------------------------
const instancesOf = (cueId) => [...running.values()].filter((i) => i.cue.id === cueId);
const isRunning = (cueId) => instancesOf(cueId).length > 0;
function nextCueOf(cue) {
  const s = seq();
  return s[s.findIndex((c) => c.id === cue.id) + 1] || null;
}

function go() {
  const t = now();
  if (t - state.lastGo < 300) return; // anti double-appui
  state.lastGo = t;
  const cue = playhead();
  if (!cue || cue.priority) return;
  if (!state.showStart) state.showStart = Date.now();
  const btn = $('#go-btn');
  btn.classList.add('flash');
  setTimeout(() => btn.classList.remove('flash'), 120);

  fire(cue);

  // Le curseur saute après la chaîne d'enchaînements automatiques
  const s = seq();
  let i = s.findIndex((c) => c.id === cue.id);
  while (i < s.length - 1 && s[i].continueMode !== 'none') i++;
  state.playheadId = null;
  select(s[i + 1]?.id ?? null);
}

function fire(cue) {
  // Relancer une cue déjà en cours : on coupe l'ancienne instance
  for (const inst of instancesOf(cue.id)) finalize(inst.iid, false, true);

  if (cue.preWait > 0) {
    const inst = addInstance(cue, 'prewait', { duration: cue.preWait });
    inst.timer = setTimeout(() => { finalize(inst.iid, false, true); start(cue); }, cue.preWait * 1000);
  } else {
    start(cue);
  }
}

function start(cue) {
  const missing = cue.file && state.missing.has(cue.file);
  if (missing) toast(`Fichier introuvable pour la cue ${cue.number} « ${cue.name} »`, 'error');
  else {
    try { ACTIONS[cue.type](cue); } catch (err) { toast(`Erreur sur la cue ${cue.number} : ${err.message}`, 'error'); }
  }
  if (cue.continueMode === 'auto-continue' && !cue.priority) {
    const nx = nextCueOf(cue);
    if (nx) fire(nx);
  }
  // Cues instantanées (mémo, fichier manquant…) : elles se terminent tout de suite
  if (!isRunning(cue.id)) onCueFinished(cue, true);
  renderActive();
}

function onCueFinished(cue, natural) {
  if (natural && cue.continueMode === 'auto-follow' && !cue.priority) {
    const nx = nextCueOf(cue);
    if (nx) fire(nx);
  }
}

function addInstance(cue, kind, extra = {}) {
  const inst = { iid: `${cue.id}:${++iidCounter}`, cue, kind, t0: now(), duration: 0, pos: 0, ...extra };
  running.set(inst.iid, inst);
  renderActive();
  renderList();
  return inst;
}

// Fin d'une instance. natural = terminée d'elle-même (déclenche l'auto-follow)
function finalize(iid, natural, silent = false) {
  const inst = running.get(iid);
  if (!inst) return;
  clearTimeout(inst.timer);
  if (inst.el) { inst.el.pause(); inst.el.removeAttribute('src'); inst.el.load(); }
  if (inst.kind === 'visual' && !inst.ended) api.toOutput({ cmd: 'stop', iid, fade: 0 });
  running.delete(iid);
  if (!silent) onCueFinished(inst.cue, natural);
  renderActive();
  renderList();
}

function stopInstance(iid, fade) {
  const inst = running.get(iid);
  if (!inst) return;
  inst.stopping = true;
  if (inst.kind === 'audio' && fade > 0) {
    inst.ramp = { from: inst.vol, to: 0, t0: now(), dur: fade * 1000, then: () => finalize(iid, false) };
  } else if (inst.kind === 'visual') {
    inst.stopping = true;
    api.toOutput({ cmd: 'stop', iid, fade });
    clearTimeout(inst.timer);
    // Sécurité si la fenêtre de sortie ne répond pas
    inst.timer = setTimeout(() => finalize(iid, false), fade * 1000 + 1500);
  } else {
    finalize(iid, false);
  }
}

function mediaUrl(cue) { return api.fileUrl(cue.file); }

const ACTIONS = {
  audio(cue) {
    const el = new Audio();
    const vol = cue.volume / 100;
    el.preload = 'auto';
    el.src = mediaUrl(cue) + (cue.start > 0 ? `#t=${cue.start}` : '');
    const inst = addInstance(cue, 'audio', { el, vol: cue.fadeIn > 0 ? 0 : vol });
    el.volume = inst.vol;
    const dev = state.project.settings.audioDevice;
    if (dev && el.setSinkId) el.setSinkId(dev).catch(() => toast('Sortie audio indisponible, sortie par défaut utilisée', 'warn'));
    el.addEventListener('ended', () => onAudioEnd(inst));
    el.addEventListener('error', () => { toast(`Lecture audio impossible : « ${cue.name} »`, 'error'); finalize(inst.iid, false); });
    el.play().catch((err) => { if (running.has(inst.iid)) { toast(`Lecture audio impossible : ${err.message}`, 'error'); finalize(inst.iid, false); } });
    if (cue.fadeIn > 0) inst.ramp = { from: 0, to: vol, t0: now(), dur: cue.fadeIn * 1000 };
  },

  video(cue) { startVisual(cue, { src: mediaUrl(cue), volume: cue.volume / 100, start: cue.start, end: cue.end, loop: cue.loop, fit: cue.fit }); },
  image(cue) { startVisual(cue, { src: mediaUrl(cue), fit: cue.fit }); },
  text(cue) {
    startVisual(cue, {
      text: cue.text, fontSize: cue.fontSize, color: cue.color, bgColor: cue.bgColor,
      bgOpacity: cue.bgOpacity, position: cue.position, align: cue.align,
    });
  },

  fade(cue) {
    const level = cue.targetLevel / 100;
    const targets = cue.target ? instancesOf(cue.target).filter((i) => i.kind !== 'prewait') : [];
    if (cue.target && !targets.length) toast(`Fondu ${cue.number} : la cue cible n'est pas en cours`, 'warn');
    for (const t of targets) {
      if (t.kind === 'audio') {
        if (cue.fadeWhat === 'opacity') continue;
        t.ramp = { from: t.vol, to: level, t0: now(), dur: Math.max(1, cue.fadeDuration * 1000), then: cue.stopAfter ? () => finalize(t.iid, false) : null };
      } else if (t.kind === 'visual') {
        api.toOutput({
          cmd: 'fade', iid: t.iid, duration: cue.fadeDuration, stopAfter: cue.stopAfter,
          opacity: cue.fadeWhat === 'volume' ? null : level,
          volume: cue.fadeWhat === 'opacity' ? null : level,
        });
        if (cue.stopAfter) t.stopping = true;
      }
    }
    timerInstance(cue, cue.fadeDuration);
  },

  stop(cue) {
    const targets = cue.target ? instancesOf(cue.target) : [...running.values()];
    for (const t of targets) stopInstance(t.iid, cue.fadeDuration);
    timerInstance(cue, cue.fadeDuration);
  },

  black(cue) {
    api.toOutput({ cmd: 'clear', fade: cue.fadeDuration });
    for (const t of running.values()) if (t.kind === 'visual') stopInstance(t.iid, cue.fadeDuration);
    timerInstance(cue, cue.fadeDuration);
  },

  memo() {},
};

function timerInstance(cue, seconds) {
  if (!(seconds > 0)) return;
  const inst = addInstance(cue, 'timer', { duration: seconds });
  inst.timer = setTimeout(() => finalize(inst.iid, true), seconds * 1000);
}

function startVisual(cue, opts) {
  const inst = addInstance(cue, 'visual', { duration: cue.type === 'video' ? 0 : cue.duration || 0 });
  // Les cues « remplacer » font disparaître les visuels précédents : on les marque comme sortants
  if (cue.replace && !cue.priority) {
    for (const t of running.values()) if (t.kind === 'visual' && t !== inst && !t.cue.priority) t.stopping = true;
  }
  api.toOutput({
    cmd: 'play', iid: inst.iid, kind: cue.type, name: cue.name, priority: !!cue.priority,
    fadeIn: cue.fadeIn || 0, fadeOut: cue.fadeOut || 0, replace: !!cue.replace, ...opts,
  });
  if (cue.type !== 'video' && cue.duration > 0) {
    inst.timer = setTimeout(() => {
      inst.expiring = true;
      api.toOutput({ cmd: 'stop', iid: inst.iid, fade: cue.fadeOut || 0, natural: true });
    }, cue.duration * 1000);
  }
}

function onAudioEnd(inst) {
  if (!running.has(inst.iid)) return;
  if (inst.cue.loop) {
    inst.el.currentTime = inst.cue.start || 0;
    inst.el.play().catch(() => {});
  } else {
    finalize(inst.iid, true);
  }
}

function panic() {
  const t = now();
  const hard = t - state.lastPanic < 2000; // deuxième appui rapide = coupure sèche
  state.lastPanic = t;
  for (const inst of [...running.values()]) {
    if (hard) finalize(inst.iid, false, true);
    else stopInstance(inst.iid, 1.5);
  }
  api.toOutput({ cmd: 'clear', fade: hard ? 0 : 1.5 });
  toast(hard ? 'Coupure immédiate' : 'Tout s’arrête en fondu (Échap à nouveau = coupure sèche)', 'warn');
}

// Média prioritaire : un appui lance, un second appui arrête (fondu), sans toucher au déroulé
function togglePriority(cue) {
  const active = instancesOf(cue.id).filter((i) => !i.stopping);
  if (active.length) for (const i of active) stopInstance(i.iid, cue.fadeOut > 0 ? cue.fadeOut : 0.3);
  else fire(cue);
}

const RESERVED_KEYS = [' ', 'escape', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'b', 'delete', 'backspace', 'enter', 'tab'];
const keyLabel = (k) => (!k ? '' : k === ' ' ? 'Espace' : k.length === 1 ? k.toUpperCase() : k.toUpperCase());

function assignHotkey(cue, e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') { e.target.blur(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    pushUndo(); cue.hotkey = ''; markDirty(); renderInspector(); renderHot(); return;
  }
  const k = e.key.toLowerCase();
  const isF = /^f([1-9]|1[0-2])$/.test(k);
  if (e.metaKey || e.ctrlKey || e.altKey || (k.length !== 1 && !isF)) return;
  if (RESERVED_KEYS.includes(k)) { toast(`La touche ${keyLabel(k)} est réservée au show`, 'warn'); return; }
  pushUndo();
  for (const other of cues()) {
    if (other !== cue && other.hotkey === k) {
      other.hotkey = '';
      toast(`Touche ${keyLabel(k)} retirée de « ${other.name} »`, 'warn');
    }
  }
  cue.hotkey = k;
  markDirty();
  renderInspector();
  renderHot();
}

function blackScreen() {
  for (const t of running.values()) if (t.kind === 'visual') stopInstance(t.iid, 1);
  api.toOutput({ cmd: 'clear', fade: 1 });
}

// Messages de la fenêtre de sortie
api.onOutputEvent((m) => {
  if (m.type === 'reset') {
    for (const inst of [...running.values()]) if (inst.kind === 'visual') { inst.ended = true; finalize(inst.iid, false, true); }
    sendSink();
    return;
  }
  if (m.type === 'ready') { sendSink(); return; }
  const inst = running.get(m.iid);
  if (!inst) return;
  if (m.type === 'status') { inst.pos = m.pos; inst.duration = m.dur; }
  if (m.type === 'ended') { inst.ended = true; finalize(m.iid, m.natural || inst.expiring); }
  if (m.type === 'error') toast(m.message, 'error');
});

// Boucle moteur (setInterval : continue même si la fenêtre est en arrière-plan)
setInterval(() => {
  const t = now();
  for (const inst of [...running.values()]) {
    if (inst.kind !== 'audio') continue;
    const { el, cue } = inst;
    if (inst.ramp) {
      const p = Math.min(1, (t - inst.ramp.t0) / inst.ramp.dur);
      inst.vol = inst.ramp.from + (inst.ramp.to - inst.ramp.from) * ease(p);
      el.volume = Math.max(0, Math.min(1, inst.vol));
      if (p >= 1) { const then = inst.ramp.then; inst.ramp = null; if (then) { then(); continue; } }
    }
    const endT = cue.end > 0 ? Math.min(cue.end, el.duration || Infinity) : el.duration;
    inst.pos = Math.max(0, el.currentTime - (cue.start || 0));
    inst.duration = isFinite(endT) ? endT - (cue.start || 0) : 0;
    if (cue.end > 0 && el.currentTime >= cue.end) { onAudioEnd(inst); continue; }
    // Fondu de sortie automatique avant la fin
    if (!cue.loop && cue.fadeOut > 0 && !inst.autoOut && isFinite(endT) && endT - el.currentTime <= cue.fadeOut) {
      inst.autoOut = true;
      inst.ramp = { from: inst.vol, to: 0, t0: t, dur: Math.max(50, (endT - el.currentTime) * 1000), then: () => finalize(inst.iid, true) };
    }
  }
  updateProgress();
}, 25);

// ---------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------
function fmtTime(s, withTenths = false) {
  if (s == null || !isFinite(s)) return '—';
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return withTenths ? `${m}:${sec.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.floor(sec)).padStart(2, '0')}`;
}

function cueDuration(cue) {
  switch (cue.type) {
    case 'audio':
    case 'video': {
      if (!cue.mediaDuration) return null;
      const end = cue.end > 0 ? Math.min(cue.end, cue.mediaDuration) : cue.mediaDuration;
      return Math.max(0, end - (cue.start || 0));
    }
    case 'image':
    case 'text': return cue.duration > 0 ? cue.duration : Infinity;
    case 'fade':
    case 'stop':
    case 'black': return cue.fadeDuration;
    default: return 0;
  }
}

function describeTarget(cue) {
  if (cue.type !== 'fade' && cue.type !== 'stop') return '';
  const t = cueById(cue.target);
  if (!t) return cue.type === 'stop' ? 'tout' : '⚠ aucune cible';
  return `→ ${t.number} ${t.name}`;
}

function renderList() {
  const body = $('#cue-body');
  const list = seq();
  $('#list-pane').classList.toggle('empty', list.length === 0);
  let prevChained = false;
  body.innerHTML = list.map((cue) => {
    const T = TYPES[cue.type];
    const dur = cueDuration(cue);
    const missing = cue.file && state.missing.has(cue.file);
    const cls = ['cue', `type-${cue.type}`];
    if (cue.id === state.selectedId) cls.push('selected');
    if (isRunning(cue.id)) cls.push('running');
    if (prevChained) cls.push('chained');
    prevChained = cue.continueMode !== 'none';
    const cont = cue.continueMode === 'auto-continue' ? '<span title="Enchaîne immédiatement la suivante">↓</span>'
      : cue.continueMode === 'auto-follow' ? '<span title="Enchaîne la suivante à la fin">⤓</span>' : '';
    const warn = missing ? '<span class="warn-icon" title="Fichier introuvable">⚠ introuvable</span>'
      : cue.unsupported ? '<span class="warn-icon" title="Format non lisible">⚠ format</span>' : '';
    return `<tr class="${cls.join(' ')}" data-id="${cue.id}" draggable="${state.mode === 'edit'}">
      <td class="c-ph">${cue.id === state.playheadId ? '▶' : ''}</td>
      <td class="c-num">${esc(cue.number)}</td>
      <td class="c-type"><span class="badge" style="--c:${T.color}" title="${T.label}">${T.icon}</span></td>
      <td class="c-name">${esc(cue.name)}${warn}<span class="sub">${esc(describeTarget(cue))}</span></td>
      <td class="c-pre">${cue.preWait > 0 ? fmtTime(cue.preWait, true) : ''}</td>
      <td class="c-dur">${dur === Infinity ? '∞' : dur ? fmtTime(dur, true) : ''}</td>
      <td class="c-cont">${cont}</td>
      <td class="c-status"><div class="bar"><div class="fill"></div></div><span class="time"></span></td>
    </tr>`;
  }).join('');
  renderHot();
}

// Panneau des médias prioritaires
function renderHot() {
  const list = priorityCues();
  document.body.classList.toggle('has-hot', list.length > 0);
  const box = $('#hot-list');
  box.innerHTML = list.length ? list.map((cue) => {
    const T = TYPES[cue.type];
    const cls = ['hot-tile'];
    if (isRunning(cue.id)) cls.push('running');
    if (cue.id === state.selectedId) cls.push('selected');
    const missing = cue.file && state.missing.has(cue.file);
    return `<div class="${cls.join(' ')}" data-id="${cue.id}" title="${cue.hotkey ? 'Touche ' + esc(keyLabel(cue.hotkey)) + ' : ' : ''}lancer / arrêter">
      <span class="keycap${cue.hotkey ? '' : ' none'}">${cue.hotkey ? esc(keyLabel(cue.hotkey)) : '?'}</span>
      <div class="hot-body">
        <div class="hot-name"><span class="badge" style="--c:${T.color}">${T.icon}</span>${esc(cue.name)}${missing ? '<span class="warn-icon">⚠</span>' : ''}</div>
        <div class="hot-prog"><div class="bar"><div class="fill"></div></div><span class="time"></span></div>
      </div>
      <button class="hot-toggle" data-toggle="${cue.id}" title="Lancer / arrêter">${isRunning(cue.id) ? '■' : '▶'}</button>
    </div>`;
  }).join('') : '<div class="hot-empty">Aucun média prioritaire. Ajoutez un son, une image ou un texte à déclencher par une touche, à tout moment, sans toucher au déroulé.</div>';
  updateProgress();
}

function instProgress(inst) {
  const elapsed = inst.kind === 'audio' || (inst.kind === 'visual' && inst.cue.type === 'video') ? inst.pos : (now() - inst.t0) / 1000;
  const dur = inst.duration;
  return { elapsed, dur, ratio: dur > 0 ? Math.min(1, elapsed / dur) : 0 };
}

function updateProgress() {
  // Lignes de la liste et tuiles prioritaires
  for (const row of $$('#cue-body tr.cue, #hot-list .hot-tile')) {
    const insts = instancesOf(row.dataset.id);
    const fill = row.querySelector('.fill');
    const time = row.querySelector('.time');
    const bar = row.querySelector('.bar');
    if (!insts.length) { fill.style.width = '0'; time.textContent = ''; bar.classList.remove('pre'); continue; }
    const inst = insts[insts.length - 1];
    const p = instProgress(inst);
    bar.classList.toggle('pre', inst.kind === 'prewait');
    fill.style.width = `${(p.dur > 0 ? p.ratio : 1) * 100}%`;
    time.textContent = inst.kind === 'prewait' ? `attente ${fmtTime(p.dur - p.elapsed, true)}`
      : p.dur > 0 ? `-${fmtTime(p.dur - p.elapsed, true)}` : fmtTime(p.elapsed);
  }
  // Panneau « en cours »
  for (const row of $$('#active-list .ap-row')) {
    const inst = running.get(row.dataset.iid);
    if (!inst) continue;
    const p = instProgress(inst);
    row.querySelector('.fill').style.width = `${(p.dur > 0 ? p.ratio : 1) * 100}%`;
    row.querySelector('.times').innerHTML = p.dur > 0
      ? `<b>${fmtTime(p.elapsed, true)}</b> / -${fmtTime(p.dur - p.elapsed, true)}`
      : `<b>${fmtTime(p.elapsed)}</b> / ∞`;
  }
}

function renderActive() {
  const insts = [...running.values()];
  $('#active-count').textContent = insts.length ? `(${insts.length})` : '';
  const box = $('#active-list');
  if (!insts.length) { box.innerHTML = '<div class="ap-empty">Aucune cue en cours</div>'; return; }
  box.innerHTML = insts.map((inst) => {
    const T = TYPES[inst.cue.type];
    const label = inst.kind === 'prewait' ? ' <span class="sub">pré-attente</span>' : inst.stopping ? ' <span class="sub">sortie…</span>' : '';
    return `<div class="ap-row" data-iid="${inst.iid}">
      <span class="badge" style="--c:${T.color}">${T.icon}</span>
      <b>${esc(inst.cue.number)}</b>
      <span class="name">${esc(inst.cue.name)}${label}</span>
      <div class="bar${inst.kind === 'prewait' ? ' pre' : ''}"><div class="fill"></div></div>
      <span class="times"></span>
      <button data-stop="${inst.iid}" title="Arrêter (fondu 1 s)">■</button>
    </div>`;
  }).join('');
  updateProgress();
}

function renderNext() {
  const cue = playhead();
  const label = cue ? `${cue.number} · ${cue.name}` : 'Fin de la liste';
  $('#next-name').textContent = label;
  $('#go-btn').disabled = !cue;
  $('#sp-next').textContent = label;
  const notes = $('#sp-notes');
  notes.textContent = cue?.notes || 'Pas de note pour cette cue';
  notes.classList.toggle('empty', !cue?.notes);
  const after = cue ? nextCueOf(cue) : null;
  $('#sp-after').textContent = after ? `${after.number} · ${after.name}` : '—';
}

// ---------------------------------------------------------------------
// Inspecteur
// ---------------------------------------------------------------------
const FIELDS = {
  number: { label: 'N°', type: 'text' },
  name: { label: 'Nom', type: 'text' },
  file: { label: 'Fichier', type: 'file', wide: true },
  volume: { label: 'Volume', type: 'range', min: 0, max: 100, unit: '%', wide: true },
  start: { label: 'Début (s)', type: 'number', min: 0, step: 0.1 },
  end: { label: 'Fin (s) — 0 = fin du média', type: 'number', min: 0, step: 0.1 },
  fadeIn: { label: 'Fondu d’entrée (s)', type: 'number', min: 0, step: 0.1 },
  fadeOut: { label: 'Fondu de sortie (s)', type: 'number', min: 0, step: 0.1 },
  loop: { label: 'Lecture en boucle', type: 'check', wide: true },
  fit: { label: 'Cadrage', type: 'select', options: [['contain', 'Ajuster (bandes noires)'], ['cover', 'Remplir (rogner)'], ['fill', 'Étirer']] },
  replace: { label: 'Remplace les visuels à l’écran (fondu enchaîné)', type: 'check', wide: true },
  duration: { label: 'Durée d’affichage (s) — 0 = jusqu’à un stop', type: 'number', min: 0, step: 0.5, wide: true },
  text: { label: 'Texte', type: 'textarea', wide: true },
  fontSize: { label: 'Taille (px en 1080p)', type: 'number', min: 8, step: 2 },
  position: { label: 'Position', type: 'select', options: [['top', 'Haut'], ['center', 'Centre'], ['bottom', 'Bas']] },
  align: { label: 'Alignement', type: 'select', options: [['left', 'Gauche'], ['center', 'Centré'], ['right', 'Droite']] },
  color: { label: 'Couleur du texte', type: 'color' },
  bgColor: { label: 'Couleur du fond', type: 'color' },
  bgOpacity: { label: 'Opacité du fond', type: 'range', min: 0, max: 100, unit: '%', wide: true },
  target: { label: 'Cue cible', type: 'target', wide: true },
  fadeWhat: { label: 'Agit sur', type: 'select', options: [['both', 'Son + image'], ['volume', 'Son uniquement'], ['opacity', 'Image uniquement']] },
  targetLevel: { label: 'Niveau final', type: 'range', min: 0, max: 100, unit: '%', wide: true },
  fadeDuration: { label: 'Durée du fondu (s)', type: 'number', min: 0, step: 0.1 },
  stopAfter: { label: 'Arrêter la cible à la fin du fondu', type: 'check', wide: true },
  preWait: { label: 'Pré-attente (s)', type: 'number', min: 0, step: 0.1 },
  continueMode: { label: 'Ensuite', type: 'select', options: [['none', 'Attendre le GO'], ['auto-continue', 'Lancer la suivante aussitôt'], ['auto-follow', 'Lancer la suivante à la fin']] },
  notes: { label: 'Notes de régie (visibles en mode Show)', type: 'textarea', wide: true },
  priority: { label: 'Média prioritaire (hors déroulé, déclenché par une touche)', type: 'check', wide: true },
  hotkey: { label: 'Touche — cliquez puis appuyez sur la touche (Suppr pour effacer)', type: 'hotkey', wide: true },
};

const LAYOUT = {
  audio: [['Média', ['file', 'volume', 'start', 'end', 'fadeIn', 'fadeOut', 'loop']]],
  video: [['Média', ['file', 'volume', 'start', 'end', 'fadeIn', 'fadeOut', 'fit', 'loop', 'replace']]],
  image: [['Média', ['file', 'duration', 'fadeIn', 'fadeOut', 'fit', 'replace']]],
  text: [['Texte', ['text', 'fontSize', 'position', 'align', 'color', 'bgColor', 'bgOpacity', 'duration', 'fadeIn', 'fadeOut', 'replace']]],
  fade: [['Fondu', ['target', 'fadeWhat', 'fadeDuration', 'targetLevel', 'stopAfter']]],
  stop: [['Stop', ['target', 'fadeDuration']]],
  black: [['Écran noir', ['fadeDuration']]],
  memo: [],
};

function fieldHtml(key, cue) {
  const f = FIELDS[key];
  const v = cue[key];
  const wide = f.wide ? ' wide' : '';
  switch (f.type) {
    case 'check':
      return `<label class="field check${wide}"><input type="checkbox" data-k="${key}" ${v ? 'checked' : ''}><span>${f.label}</span></label>`;
    case 'select':
      return `<label class="field${wide}"><span>${f.label}</span><select data-k="${key}">${f.options.map(([val, lab]) => `<option value="${val}" ${val === v ? 'selected' : ''}>${lab}</option>`).join('')}</select></label>`;
    case 'target': {
      const opts = cues().filter((c) => MEDIA_TYPES.includes(c.type));
      const none = cue.type === 'stop' ? 'Toutes les cues en cours' : '— choisir —';
      return `<label class="field${wide}"><span>${f.label}</span><select data-k="${key}"><option value="">${none}</option>${opts.map((c) => `<option value="${c.id}" ${c.id === v ? 'selected' : ''}>${esc(c.number)} · ${esc(c.name)}</option>`).join('')}</select></label>`;
    }
    case 'hotkey':
      return `<label class="field${wide}"><span>${f.label}</span><input class="hotkey-input" data-hotkey readonly value="${esc(keyLabel(v))}" placeholder="Aucune touche"></label>`;
    case 'range':
      return `<label class="field${wide}"><span>${f.label}</span><div class="range-row"><input type="range" data-k="${key}" min="${f.min}" max="${f.max}" value="${v}"><output>${v}${f.unit}</output></div></label>`;
    case 'textarea':
      return `<label class="field${wide}"><span>${f.label}</span><textarea data-k="${key}" rows="3">${esc(v)}</textarea></label>`;
    case 'file': {
      const missing = v && state.missing.has(v);
      return `<div class="field${wide}"><span>${f.label}${missing ? ' — introuvable' : ''}</span><div class="file-row"><div class="path${missing ? ' missing' : ''}" title="${esc(v)}">${esc(v || 'Aucun fichier')}</div><button data-action="pick-file">Choisir…</button></div><div class="preview" id="preview"></div><div class="preview-tools" id="preview-tools"></div></div>`;
    }
    default:
      return `<label class="field${wide}"><span>${f.label}</span><input type="${f.type}" data-k="${key}" value="${esc(v)}" ${f.min != null ? `min="${f.min}"` : ''} ${f.step ? `step="${f.step}"` : ''}></label>`;
  }
}

function renderInspector() {
  const box = $('#inspector');
  const cue = selected();
  if (!cue) { box.innerHTML = '<div class="none">Aucune cue sélectionnée</div>'; return; }
  const T = TYPES[cue.type];
  const media = MEDIA_TYPES.includes(cue.type);
  const sections = [
    ['Cue', ['number', 'name']],
    ...(media ? [['Média prioritaire', cue.priority ? ['priority', 'hotkey'] : ['priority']]] : []),
    ...LAYOUT[cue.type],
    cue.priority ? ['Déclenchement', ['preWait']] : ['Enchaînement', ['preWait', 'continueMode']],
    ['Notes', ['notes']],
  ];
  box.innerHTML = `<div class="insp-head"><span class="badge" style="--c:${T.color}">${T.icon}</span><h2>Cue ${T.label}</h2></div>` +
    sections.map(([title, keys]) => `<div class="insp-sec"><h3>${title}</h3><div class="grid">${keys.map((k) => fieldHtml(k, cue)).join('')}</div></div>`).join('');
  renderPreview(cue);
}

function renderPreview(cue) {
  const box = $('#preview');
  const tools = $('#preview-tools');
  if (!box || !cue.file || state.missing.has(cue.file)) return;
  const url = mediaUrl(cue);
  if (cue.type === 'image') { box.innerHTML = `<img src="${esc(url)}" alt="">`; return; }
  const tag = cue.type === 'video' ? 'video' : 'audio';
  box.innerHTML = `<${tag} src="${esc(url)}" controls preload="metadata"></${tag}>`;
  const media = box.querySelector(tag);
  const dev = state.project.settings.audioDevice;
  if (dev && media.setSinkId) media.setSinkId(dev).catch(() => {}); // pré-écoute sur la sortie choisie
  tools.innerHTML = '<button data-action="set-start">⇤ Début = position</button><button data-action="set-end">⇥ Fin = position</button>';
}

let editSnapshotPending = false;

function onInspectorInput(e) {
  const el = e.target;
  const key = el.dataset.k;
  const cue = selected();
  if (!key || !cue) return;
  if (editSnapshotPending) { pushUndo(); editSnapshotPending = false; }
  const f = FIELDS[key];
  let value;
  if (f.type === 'check') value = el.checked;
  else if (f.type === 'number' || f.type === 'range') value = parseFloat(el.value) || 0;
  else value = el.value;
  cue[key] = value;
  if (f.type === 'range') el.nextElementSibling.textContent = value + f.unit;
  if (key === 'priority') {
    // Un visuel prioritaire se superpose au show au lieu de le remplacer
    if (value) { cue.replace = false; cue.continueMode = 'none'; }
    setSelection(cue.id);
    if (value && !cue.hotkey) toast('Choisissez maintenant la touche de déclenchement dans l’inspecteur');
    markDirty();
    renderAll();
    return;
  }
  markDirty();
  renderList();
  renderNext();
}

async function onInspectorClick(e) {
  const action = e.target.closest('[data-action]')?.dataset.action;
  const cue = selected();
  if (!action || !cue) return;
  if (action === 'pick-file') {
    const [p] = await api.pickMedia(cue.type, false);
    if (!p) return;
    pushUndo();
    const oldBase = cue.file ? api.basename(cue.file) : null;
    cue.file = p;
    if (!cue.name || cue.name === TYPES[cue.type].label || cue.name === oldBase) cue.name = api.basename(p);
    state.missing.delete(p);
    probeMedia(cue);
    markDirty();
    renderAll();
  }
  if (action === 'set-start' || action === 'set-end') {
    const media = $('#preview video, #preview audio');
    if (!media) return;
    pushUndo();
    cue[action === 'set-start' ? 'start' : 'end'] = Math.round(media.currentTime * 10) / 10;
    markDirty();
    renderInspector();
    renderList();
  }
}

// ---------------------------------------------------------------------
// Modes, sorties, projet
// ---------------------------------------------------------------------
function setMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('mode-show', mode === 'show');
  document.body.classList.toggle('mode-edit', mode === 'edit');
  for (const b of $$('.mode-switch button')) b.classList.toggle('active', b.dataset.mode === mode);
  if (document.activeElement) document.activeElement.blur();
  renderAll();
}

async function refreshDisplays(list) {
  const displays = list || await api.displays();
  const sel = $('#display-select');
  const saved = localStorage.getItem('outputTarget') || 'auto';
  sel.innerHTML = `<option value="auto">Automatique (2ᵉ écran sinon fenêtre)</option><option value="window">Fenêtre</option>` +
    displays.map((d) => `<option value="${d.id}">${esc(d.label)}</option>`).join('');
  sel.value = [...sel.options].some((o) => o.value === saved) ? saved : 'auto';
}

async function refreshAudioDevices() {
  const sel = $('#audio-select');
  let devices = [];
  try { devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput'); } catch { /* ignore */ }
  const current = state.project.settings.audioDevice || '';
  const list = devices.filter((d) => d.deviceId !== 'default');
  const found = !current || list.some((d) => d.deviceId === current);
  sel.innerHTML = '<option value="">Sortie système par défaut</option>' +
    list.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Sortie audio ' + (i + 1))}</option>`).join('') +
    (found ? '' : `<option value="${esc(current)}">⚠ Sortie choisie débranchée</option>`);
  sel.value = current;
  sel.classList.toggle('missing', !found);

  // On garde le choix : si la sortie revient, le son y retourne automatiquement
  const wasMissing = state.audioMissing;
  state.audioMissing = !found;
  setAlert('audio', found ? null
    : '⚠ <b>La sortie audio choisie n’est plus disponible</b> : le son part sur la sortie par défaut du système (souvent l’HDMI). Rebranchez-la ou choisissez une autre sortie en bas de l’écran.');
  if (!found && !wasMissing) toast('Sortie audio choisie introuvable : le son part sur la sortie par défaut', 'error');
  if (found && wasMissing) { toast('Sortie audio reconnectée'); applySink(); }
}

// Applique la sortie audio choisie partout : cues audio en cours, vidéos (fenêtre de sortie), pré-écoute
function applySink() {
  const dev = state.project.settings.audioDevice || '';
  sendSink();
  for (const inst of running.values()) if (inst.el && inst.el.setSinkId) inst.el.setSinkId(dev).catch(() => {});
  const prev = $('#preview audio, #preview video');
  if (prev && prev.setSinkId) prev.setSinkId(dev).catch(() => {});
}

// Bandeau d'alertes (recopie vidéo, sortie audio débranchée…)
const alerts = {};
function setAlert(key, html) {
  if (html) alerts[key] = html; else delete alerts[key];
  const bar = $('#alert-bar');
  const items = Object.values(alerts);
  bar.hidden = !items.length;
  bar.innerHTML = items.map((h) => `<div class="alert">${h}</div>`).join('');
}

function sendSink() { api.toOutput({ cmd: 'sink', sinkId: state.project.settings.audioDevice || '' }); }

async function checkMissing() {
  const files = [...new Set(cues().map((c) => c.file).filter(Boolean))];
  const exists = await api.filesExist(files);
  state.missing = new Set(files.filter((_, i) => !exists[i]));
  if (state.missing.size) toast(`${state.missing.size} fichier(s) média introuvable(s) — voir les cues marquées ⚠`, 'warn');
  renderAll();
}

function confirmDiscard() {
  return !state.dirty || window.confirm('Le projet contient des modifications non enregistrées. Continuer quand même ?');
}

function resetEngine() {
  for (const inst of [...running.values()]) finalize(inst.iid, false, true);
  api.toOutput({ cmd: 'clear', fade: 0 });
  state.showStart = null;
}

function newProjectAction() {
  if (!confirmDiscard()) return;
  resetEngine();
  state.project = newProject();
  state.filePath = null;
  state.selectedId = null;
  state.playheadId = null;
  state.undo = []; state.redo = [];
  state.missing = new Set();
  markDirty(false);
  refreshAudioDevices();
  renderAll();
}

async function openProjectAction() {
  if (!confirmDiscard()) return;
  let res;
  try { res = await api.openProject(); } catch (err) { toast(`Impossible d’ouvrir le projet : ${err.message}`, 'error'); return; }
  if (!res) return;
  resetEngine();
  const data = res.data;
  state.project = { ...newProject(), ...data, settings: { ...newProject().settings, ...(data.settings || {}) } };
  state.project.cues = (data.cues || []).map((c) => ({ ...structuredClone(DEFAULTS[c.type] || {}), ...c }));
  state.filePath = res.path;
  setSelection(seq()[0]?.id ?? null);
  state.undo = []; state.redo = [];
  markDirty(false);
  await checkMissing();
  cues().forEach(probeMedia);
  refreshAudioDevices();
  sendSink();
  toast(`Projet « ${state.project.name} » ouvert`);
}

async function saveProjectAction(saveAs = false) {
  const data = { ...state.project, cues: cues().map(({ mediaDuration, unsupported, ...c }) => c) };
  let path;
  try { path = await api.saveProject({ filePath: state.filePath, data, saveAs }); } catch (err) { toast(`Échec de l’enregistrement : ${err.message}`, 'error'); return; }
  if (!path) return;
  state.filePath = path;
  const base = api.basename(path);
  if (state.project.name === 'Sans titre' || saveAs) state.project.name = base;
  markDirty(false);
  toast('Projet enregistré');
}

function toast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3500);
}

function renderAll() {
  renderList();
  renderInspector();
  renderNext();
  renderActive();
}

// ---------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------
function bind() {
  $('#go-btn').addEventListener('click', go);
  $('#panic-btn').addEventListener('click', panic);
  $('#black-btn').addEventListener('click', blackScreen);
  $('#dup-btn').addEventListener('click', duplicateSelected);
  $('#del-btn').addEventListener('click', deleteSelected);
  $('#show-timer').addEventListener('click', () => { state.showStart = null; });
  for (const b of $$('.mode-switch button')) b.addEventListener('click', () => setMode(b.dataset.mode));
  for (const b of $$('[data-add]')) b.addEventListener('click', () => addCue(b.dataset.add));

  // Évite qu'Espace ne « reclique » le dernier bouton cliqué
  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.blur(); });

  // Liste : sélection, stop individuel
  $('#cue-body').addEventListener('mousedown', (e) => {
    const row = e.target.closest('tr.cue');
    if (row) select(row.dataset.id);
  });
  $('#active-list').addEventListener('click', (e) => {
    const iid = e.target.closest('[data-stop]')?.dataset.stop;
    if (iid) stopInstance(iid, 1);
  });

  // Glisser-déposer : réorganisation + fichiers externes
  const pane = $('#list-pane');
  let dragId = null;
  pane.addEventListener('dragstart', (e) => {
    const row = e.target.closest('tr.cue');
    if (!row || state.mode !== 'edit') { e.preventDefault(); return; }
    dragId = row.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-cue', dragId);
  });
  pane.addEventListener('dragover', (e) => {
    if (state.mode !== 'edit') return;
    e.preventDefault();
    const external = e.dataTransfer.types.includes('Files');
    pane.classList.toggle('dropping', external);
    $$('.drag-over-top, .drag-over-bottom').forEach((r) => r.classList.remove('drag-over-top', 'drag-over-bottom'));
    if (!external) {
      const row = e.target.closest('tr.cue');
      if (row) {
        const r = row.getBoundingClientRect();
        row.classList.add(e.clientY < r.top + r.height / 2 ? 'drag-over-top' : 'drag-over-bottom');
      }
    }
  });
  pane.addEventListener('dragleave', (e) => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('dropping'); });
  pane.addEventListener('drop', (e) => {
    e.preventDefault();
    pane.classList.remove('dropping');
    $$('.drag-over-top, .drag-over-bottom').forEach((r) => r.classList.remove('drag-over-top', 'drag-over-bottom'));
    if (state.mode !== 'edit') return;
    if (e.dataTransfer.files.length) {
      addFiles([...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean));
      return;
    }
    const row = e.target.closest('tr.cue');
    if (!dragId) return;
    let to = cues().length;
    if (row) {
      const r = row.getBoundingClientRect();
      to = indexOf(row.dataset.id) + (e.clientY < r.top + r.height / 2 ? 0 : 1);
    }
    moveCue(dragId, to);
    dragId = null;
  });
  // Empêche Electron d'ouvrir un fichier lâché à côté de la liste
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  // Inspecteur
  const insp = $('#inspector');
  insp.addEventListener('input', onInspectorInput);
  insp.addEventListener('change', onInspectorInput);
  insp.addEventListener('focusin', () => { editSnapshotPending = true; });
  insp.addEventListener('click', onInspectorClick);
  insp.addEventListener('keydown', (e) => { if (e.target.matches('[data-hotkey]') && selected()) assignHotkey(selected(), e); });

  // Médias prioritaires
  $('#hot-add').addEventListener('click', async () => {
    if (state.mode !== 'edit') return;
    const paths = await api.pickMedia('any', true);
    const list = [];
    for (const p of paths) {
      const type = typeForPath(p);
      if (type) list.push(makeCue(type, { file: p, name: api.basename(p), priority: true, replace: false }));
    }
    insertCues(list);
    if (list.length) toast('Choisissez la touche de déclenchement dans l’inspecteur');
  });
  $('#hot-list').addEventListener('click', (e) => {
    const tile = e.target.closest('.hot-tile');
    if (!tile) return;
    const cue = cueById(tile.dataset.id);
    if (e.target.closest('[data-toggle]') || state.mode === 'show') togglePriority(cue);
    else select(cue.id);
  });

  // Sorties
  $('#display-select').addEventListener('change', (e) => {
    localStorage.setItem('outputTarget', e.target.value);
    api.setOutput(e.target.value);
    e.target.blur();
  });
  $('#audio-select').addEventListener('change', (e) => {
    state.project.settings.audioDevice = e.target.value;
    e.target.blur();
    markDirty();
    applySink();
    refreshAudioDevices();
  });
  api.onDisplaysChanged((list) => { refreshDisplays(list); toast('Configuration des écrans modifiée'); });
  let mirrorWarned = false;
  api.onMirrorStatus((mirrored) => {
    setAlert('mirror', mirrored
      ? '⚠ <b>Recopie vidéo activée</b> : le projecteur affiche la même chose que cet écran, le public verra la régie. <button data-action="display-settings">Ouvrir les réglages Moniteurs</button> puis « Utiliser comme : Moniteur étendu ».'
      : null);
    if (mirrored && !mirrorWarned) toast('Recopie vidéo activée : le public verra la régie', 'error');
    mirrorWarned = mirrored;
  });
  $('#alert-bar').addEventListener('click', (e) => {
    if (e.target.closest('[data-action="display-settings"]')) api.openDisplaySettings();
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshAudioDevices);

  // Menus
  api.onMenu((action) => {
    const inField = document.activeElement?.matches('input, textarea');
    ({
      new: newProjectAction,
      open: openProjectAction,
      save: () => saveProjectAction(false),
      saveAs: () => saveProjectAction(true),
      import: async () => { if (state.mode === 'edit') addFiles(await api.pickMedia('any', true)); },
      undo: () => (inField ? document.execCommand('undo') : state.mode === 'edit' && undo()),
      redo: () => (inField ? document.execCommand('redo') : state.mode === 'edit' && redo()),
      duplicate: duplicateSelected,
      toggleMode: () => setMode(state.mode === 'edit' ? 'show' : 'edit'),
      black: blackScreen,
      panic,
    })[action]?.();
  });

  // Clavier
  document.addEventListener('keydown', (e) => {
    const inField = e.target.matches('input, textarea, select');
    if (e.key === 'Escape') { e.preventDefault(); if (inField) e.target.blur(); panic(); return; }
    if (inField || e.metaKey || e.ctrlKey || e.altKey) return;
    const hot = !e.repeat && priorityCues().find((c) => c.hotkey && c.hotkey === e.key.toLowerCase());
    if (hot) { e.preventDefault(); togglePriority(hot); return; }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) go(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
    else if (e.key === 'b' || e.key === 'B') blackScreen();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.mode === 'edit') { e.preventDefault(); deleteSelected(); }
  });

  // Horloges
  setInterval(() => {
    const d = new Date();
    $('#clock').textContent = d.toLocaleTimeString('fr-FR');
    const s = state.showStart ? Math.floor((Date.now() - state.showStart) / 1000) : 0;
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    $('#show-timer').textContent = `Show ${hh}:${mm}:${ss}`;
  }, 250);
}

// ---------------------------------------------------------------------
// Aperçu de la sortie (copie réduite de ce que voit le public)
// ---------------------------------------------------------------------
function setupPreview() {
  const pane = $('#preview-pane');
  const img = $('#pv-img');
  let shown = localStorage.getItem('previewHidden') !== '1';
  const apply = () => {
    pane.classList.toggle('collapsed', !shown);
    $('#pv-toggle').textContent = shown ? 'Masquer' : 'Afficher';
    api.enablePreview(shown);
  };
  $('#pv-toggle').addEventListener('click', () => {
    shown = !shown;
    localStorage.setItem('previewHidden', shown ? '0' : '1');
    apply();
  });
  api.onOutputPreview((f) => {
    img.src = f.url;
    $('#pv-screen').style.aspectRatio = `${f.width} / ${f.height}`;
    $('#pv-info').textContent = `${f.width}×${f.height}`;
    pane.classList.add('live');
  });
  api.onOutputEvent((m) => {
    if (m.type === 'reset') { pane.classList.remove('live'); $('#pv-info').textContent = ''; }
  });
  apply();
}

// ---------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------
bind();
setupPreview();
refreshDisplays().then(() => {
  const saved = localStorage.getItem('outputTarget');
  if (saved && saved !== 'auto') api.setOutput(saved);
});
refreshAudioDevices();
markDirty(false);
renderAll();

// Mises à jour : simple bouton discret dans la barre du bas (jamais de fenêtre surgissante pendant un show)
api.appVersion().then((v) => { $('#app-version').textContent = `v${v}`; });
$('#update-btn').addEventListener('click', () => api.checkUpdates());
api.onUpdateAvailable(({ version }) => {
  const b = $('#update-btn');
  b.hidden = false;
  b.textContent = `⬆ Mise à jour ${version} disponible`;
  toast(`CueDeck ${version} est disponible — bouton en bas de l’écran pour l’installer`);
});
api.onUpdateProgress((p) => {
  const b = $('#update-btn');
  b.hidden = false;
  if (p < 0) b.textContent = '⬆ Mise à jour — réessayer';
  else b.textContent = `Téléchargement… ${Math.round(p * 100)} %`;
});
