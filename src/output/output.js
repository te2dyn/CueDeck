'use strict';
// Fenêtre de sortie : affiche les couches visuelles (vidéo, image, texte) reçues de la régie.
// Chaque couche est identifiée par un "iid" (identifiant d'instance) choisi par la régie.

const stage = document.getElementById('stage');
const layers = new Map();
let zCounter = 1;
let sinkId = '';

const now = () => performance.now();
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const tell = (msg) => api.toControl(msg);

function setOpacity(L, value, seconds) {
  L.wrap.style.transition = seconds > 0 ? `opacity ${seconds}s ease-in-out` : 'none';
  L.wrap.style.opacity = String(value);
}

function rampVolume(L, to, seconds, then) {
  if (!L.video) { if (then) then(); return; }
  if (!(seconds > 0)) { L.vol = to; L.video.volume = to; L.ramp = null; if (then) then(); return; }
  L.ramp = { from: L.vol, to, t0: now(), dur: seconds * 1000, then };
}

function hexToRgba(hex, alpha) {
  const h = (hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function removeLayer(iid) {
  const L = layers.get(iid);
  if (!L) return;
  clearTimeout(L.kill);
  if (L.video) { L.video.pause(); L.video.removeAttribute('src'); L.video.load(); }
  L.wrap.remove();
  layers.delete(iid);
  tell({ type: 'ended', iid, natural: L.natural });
}

function stopLayer(iid, fade, natural) {
  const L = layers.get(iid);
  if (!L) return;
  if (L.stopping && !(fade === 0)) return;
  L.stopping = true;
  L.natural = !!natural;
  clearTimeout(L.kill);
  if (fade > 0) {
    setOpacity(L, 0, fade);
    rampVolume(L, 0, fade);
    L.kill = setTimeout(() => removeLayer(iid), fade * 1000 + 40);
  } else {
    removeLayer(iid);
  }
}

function fail(L, message) {
  tell({ type: 'error', iid: L.iid, message });
  L.natural = false;
  removeLayer(L.iid);
}

function revealLayer(L) {
  if (L.revealed) return;
  L.revealed = true;
  void L.wrap.offsetWidth; // force l'application de l'opacité 0 avant la transition
  setOpacity(L, 1, L.m.fadeIn);
  if (L.video) rampVolume(L, L.m.volume, L.m.fadeIn);
}

const handlers = {
  play(m) {
    if (layers.has(m.iid)) { layers.get(m.iid).natural = false; removeLayer(m.iid); }
    if (m.replace && !m.priority) {
      for (const [id, other] of layers) if (!other.stopping && !other.m.priority) stopLayer(id, Math.max(m.fadeIn || 0, 0.05), false);
    }

    const wrap = document.createElement('div');
    wrap.className = 'layer';
    wrap.style.zIndex = String(++zCounter + (m.priority ? 1000000 : 0));
    const L = { iid: m.iid, m, wrap, video: null, vol: 0, ramp: null, stopping: false, natural: false, lastStatus: 0, revealed: false };

    if (m.kind === 'video') {
      const v = document.createElement('video');
      v.src = m.src + (m.start > 0 ? `#t=${m.start}` : '');
      v.style.objectFit = m.fit || 'contain';
      v.playsInline = true;
      v.preload = 'auto';
      L.vol = m.fadeIn > 0 ? 0 : m.volume;
      v.volume = L.vol;
      if (sinkId && v.setSinkId) v.setSinkId(sinkId).catch(() => {});
      v.addEventListener('playing', () => revealLayer(L), { once: true });
      v.addEventListener('ended', () => onMediaEnd(L));
      v.addEventListener('error', () => fail(L, `Lecture vidéo impossible : « ${m.name} » (format ou codec non pris en charge ?)`));
      wrap.appendChild(v);
      L.video = v;
      v.play().catch((err) => { if (layers.has(L.iid)) fail(L, `Lecture vidéo impossible : ${err.message}`); });
    } else if (m.kind === 'image') {
      const img = document.createElement('img');
      img.style.objectFit = m.fit || 'contain';
      img.src = m.src;
      img.decode().then(() => revealLayer(L)).catch(() => fail(L, `Image illisible : « ${m.name} »`));
      wrap.appendChild(img);
    } else if (m.kind === 'text') {
      const w = document.createElement('div');
      w.className = `text-wrap pos-${m.position || 'bottom'} align-${m.align || 'center'}`;
      const box = document.createElement('div');
      box.className = 'text-box';
      box.textContent = m.text || '';
      box.style.fontSize = `${(m.fontSize || 72) / 10.8}vh`; // taille exprimée pour un écran 1080p
      box.style.color = m.color || '#ffffff';
      box.style.background = hexToRgba(m.bgColor, (m.bgOpacity || 0) / 100);
      w.appendChild(box);
      wrap.appendChild(w);
      requestAnimationFrame(() => revealLayer(L));
    }

    stage.appendChild(wrap);
    layers.set(m.iid, L);
  },

  fade(m) {
    const L = layers.get(m.iid);
    if (!L) return;
    if (m.opacity != null) setOpacity(L, m.opacity, m.duration);
    if (m.volume != null) rampVolume(L, m.volume, m.duration);
    if (m.stopAfter) {
      L.stopping = true;
      clearTimeout(L.kill);
      L.kill = setTimeout(() => removeLayer(m.iid), m.duration * 1000 + 40);
    }
  },

  stop(m) { stopLayer(m.iid, m.fade || 0, !!m.natural); },

  clear(m) { for (const id of [...layers.keys()]) stopLayer(id, m.fade || 0, false); },

  sink(m) {
    sinkId = m.sinkId || '';
    for (const L of layers.values()) if (L.video && L.video.setSinkId) L.video.setSinkId(sinkId).catch(() => {});
  },
};

function onMediaEnd(L) {
  if (L.stopping) return;
  if (L.m.loop) {
    L.video.currentTime = L.m.start || 0;
    L.video.play().catch(() => {});
  } else {
    stopLayer(L.iid, 0, true);
  }
}

// Boucle : rampes de volume, points de fin, fondu de sortie automatique, statut vers la régie.
setInterval(() => {
  const t = now();
  for (const L of layers.values()) {
    if (L.ramp) {
      const p = Math.min(1, (t - L.ramp.t0) / L.ramp.dur);
      L.vol = L.ramp.from + (L.ramp.to - L.ramp.from) * ease(p);
      L.video.volume = Math.max(0, Math.min(1, L.vol));
      if (p >= 1) { const then = L.ramp.then; L.ramp = null; if (then) then(); }
    }
    if (!L.video) continue;
    const v = L.video;
    const start = L.m.start || 0;
    const endT = L.m.end > 0 ? Math.min(L.m.end, v.duration || Infinity) : v.duration;

    if (!L.stopping && L.m.end > 0 && v.currentTime >= L.m.end) onMediaEnd(L);
    if (!L.stopping && !L.m.loop && L.m.fadeOut > 0 && isFinite(endT) && endT - v.currentTime <= L.m.fadeOut) {
      stopLayer(L.iid, Math.max(0.05, endT - v.currentTime), true);
    }
    if (t - L.lastStatus > 100 && isFinite(endT)) {
      L.lastStatus = t;
      tell({ type: 'status', iid: L.iid, pos: Math.max(0, v.currentTime - start), dur: Math.max(0, endT - start) });
    }
  }
}, 20);

api.onCmd((m) => { const h = handlers[m.cmd]; if (h) h(m); });
tell({ type: 'ready' });
