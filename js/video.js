import { FLOORS, unitFor } from './config.js';

/* ------------------------------------------------------------------ *
 *  AURORA · Find your floor — video version
 *  Every camera move is a pre-rendered (Blender Cycles) video; this file
 *  only decides which one to play. Floor shapes and hotspot positions
 *  come from media/layout.json, made with the frames.
 *  Clips: fly (tower → balcony), enter (→ living room), bath, bed,
 *  and the same four reversed (*_rev) for going back.
 * ------------------------------------------------------------------ */

const $ = id => document.getElementById(id);
const vid = $('vid'), still = $('still'), svg = $('floors'), g = $('floors-g');
const CLIPS = ['fly', 'enter', 'bath', 'bed'];
const END = { fly: 'media/fly_end.jpg', enter: 'media/enter_end.jpg', bath: 'media/bath_end.jpg', bed: 'media/bed_end.jpg',
  fly_rev: 'media/tower.jpg', enter_rev: 'media/fly_end.jpg', bath_rev: 'media/enter_end.jpg', bed_rev: 'media/enter_end.jpg' };

let L = null;                       // layout: { width, height, activeFloor, floors: {n: {poly, label}}, spots: {id: [x, y]} }
let state = 'loading', busy = false, current = 15, hovered = null, touchMode = false;
const urls = {};                    // clip name → object URL (videos are downloaded up front so they play instantly)

// ---- fit: frames are drawn "cover" with a focal point, the overlay follows the same mapping ----
let fit = { s: 1, ox: 0, oy: 0 };
function layout() {
  if (!L) return;
  const W = innerWidth, H = innerHeight, portrait = W / H < .9;
  // on a tall phone screen keep the tower (left of centre in the frame) in view
  const fx = portrait ? .39 : .5;
  document.documentElement.style.setProperty('--fx', fx * 100 + '%');
  const s = Math.max(W / L.width, H / L.height);
  fit = { s, ox: (W - L.width * s) * fx, oy: (H - L.height * s) * .5 };
  g.setAttribute('transform', `translate(${fit.ox} ${fit.oy}) scale(${s})`);
  placeSpots(); placeTag();
}
const toScreen = ([x, y]) => [fit.ox + x * fit.s, fit.oy + y * fit.s];
addEventListener('resize', layout);

// ---- floors overlay ----
function buildFloors() {
  for (let n = 1; n <= FLOORS; n++) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    p.setAttribute('points', L.floors[n].poly.map(q => q.join(',')).join(' '));
    p.dataset.n = n; g.appendChild(p);
  }
  g.addEventListener('pointerover', e => { if (e.target.dataset.n && !touchMode) hover(+e.target.dataset.n); });
  g.addEventListener('pointerleave', () => { if (!touchMode) hover(null); });
  g.addEventListener('pointerdown', e => { touchMode = e.pointerType === 'touch'; if (e.target.dataset.n) { hover(+e.target.dataset.n); pick(+e.target.dataset.n); } });
  g.addEventListener('click', e => { if (e.target.dataset.n && !touchMode) { pick(+e.target.dataset.n); fly(); } });
}
function hover(n) {
  if (state !== 'tower') return;
  hovered = n;
  g.querySelectorAll('polygon').forEach(p => p.classList.toggle('on', +p.dataset.n === n));
  if (n) pick(n);
  placeTag();
}
function placeTag() {
  const tag = $('ftag');
  if (!hovered || state !== 'tower') { tag.classList.remove('on'); return; }
  const [x, y] = toScreen(L.floors[hovered].label);
  tag.style.transform = `translate(${x}px, ${y - 14}px)`; $('ftag-n').textContent = hovered; tag.classList.add('on');
}
addEventListener('keydown', e => {
  if (state !== 'tower') return;
  if (e.key === 'ArrowUp')   { hover(Math.min(FLOORS, current + 1)); e.preventDefault(); }
  if (e.key === 'ArrowDown') { hover(Math.max(1, current - 1)); e.preventDefault(); }
  if (e.key === 'Enter') fly();
});

// ---- panel ----
function pick(n) {
  if (n === current) return;
  current = n;
  gsap.fromTo('#num', { yPercent: 30, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .35, ease: 'power2.out' });
  fillPanel(n);
}
function fillPanel(n) {
  const u = unitFor(n), show = L ? L.activeFloor : 15;
  $('num').textContent = n; $('unit').textContent = u.unit; $('meta').textContent = u.meta;
  $('enter').textContent = n === show ? `Enter level ${n}` : `Tour the show home · level ${show}`;
}

// ---- playback ----
function play(name, rate = 1) {
  return new Promise(resolve => {
    vid.classList.remove('on');
    vid.src = urls[name] || `media/${name}.mp4`;
    vid.playbackRate = rate;
    const shown = () => { vid.classList.add('on'); };
    vid.addEventListener('playing', () => (vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(shown) : shown()), { once: true });
    vid.addEventListener('ended', () => { still.src = END[name]; resolve(); }, { once: true });
    vid.play().catch(() => { still.src = END[name]; resolve(); });     // autoplay refused: jump to the end frame
  }).then(() => new Promise(r => {
    // keep the video's last frame on screen until the still under it has decoded, then drop the video
    (still.decode ? still.decode() : Promise.resolve()).catch(() => {}).then(() => { vid.classList.remove('on'); r(); });
  }));
}
async function sequence(list, rate) { for (const n of list) await play(n, rate); }

// ---- hotspots and captions ----
let spotIds = [];
function captions(id) {
  document.querySelectorAll('.caption, .spot').forEach(c => c.classList.remove('on'));
  spotIds = [];
  if (id) $(id).classList.add('on');
}
function spots(...ids) { spotIds = ids; ids.forEach(id => $(id).classList.add('on')); placeSpots(); }
function placeSpots() {
  if (!L) return;
  for (const id of spotIds) { const [x, y] = toScreen(L.spots[id]); const el = $(id); el.style.left = x + 'px'; el.style.top = y + 'px'; }
}
const toLiving = on => $('to-living').classList.toggle('on', on);

// ---- the flow ----
async function fly() {
  if (busy || state !== 'tower') return;
  busy = true; hover(null);
  if (!urls.fly) {
    const btn = $('enter'), label = btn.textContent; btn.textContent = 'Loading…'; btn.disabled = true;
    await flyReady; btn.textContent = label; btn.disabled = false;
  }
  state = 'flying';
  document.body.classList.add('touring');
  svg.classList.add('off');
  gsap.to('#panel', { opacity: 0, duration: .4, onComplete: () => { $('panel').style.pointerEvents = 'none'; } });
  $('back').classList.add('on');
  await play('fly');
  state = 'esterno'; busy = false; captions('cap-esterno'); spots('spot-in');
}
$('enter').addEventListener('click', () => fly());

const go = (from, clip, to, cap, after) => async () => {
  if (busy || state !== from) return;
  busy = true; captions(); toLiving(false); state = 'moving';
  await play(clip);
  state = to; busy = false; captions(cap); after();
};
$('spot-in').addEventListener('click', go('esterno', 'enter', 'interno', 'cap-interno', () => spots('spot-bagno', 'spot-letto')));
$('spot-bagno').addEventListener('click', go('interno', 'bath', 'bagno', 'cap-bagno', () => toLiving(true)));
$('spot-letto').addEventListener('click', go('interno', 'bed', 'letto', 'cap-letto', () => toLiving(true)));
$('to-living').addEventListener('click', () => {
  if (state === 'bagno') go('bagno', 'bath_rev', 'interno', 'cap-interno', () => spots('spot-bagno', 'spot-letto'))();
  if (state === 'letto') go('letto', 'bed_rev', 'interno', 'cap-interno', () => spots('spot-bagno', 'spot-letto'))();
});

const BACK = { esterno: ['fly_rev'], interno: ['enter_rev', 'fly_rev'], bagno: ['bath_rev', 'enter_rev', 'fly_rev'], letto: ['bed_rev', 'enter_rev', 'fly_rev'] };
$('back').addEventListener('click', async () => {
  if (busy || !BACK[state]) return;
  const list = BACK[state];
  busy = true; captions(); toLiving(false); state = 'moving';
  gsap.to('#brand', { opacity: 0, duration: .6 });
  // rooms first at a brisk pace, then the fly-out; the logo rises as the tower comes back
  if (list.length > 1) await sequence(list.slice(0, -1), 1.6);
  gsap.delayedCall(1.4, () => finale(2.2));
  await play('fly_rev', 1.15);
  state = 'end'; busy = false;
  $('back').classList.remove('on'); $('restart').classList.add('on');
});
function finale(dur) {
  gsap.timeline()
    .fromTo('#finale-logo', { opacity: 0, y: 30, scale: .94, filter: 'blur(14px)' }, { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: dur, ease: 'power2.out' })
    .fromTo('#finale-sub', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: dur * .6, ease: 'power2.out' }, dur * .4);
}
$('restart').addEventListener('click', () => {
  if (state !== 'end') return;
  $('restart').classList.remove('on');
  gsap.to(['#finale-logo', '#finale-sub'], { opacity: 0, duration: .5, ease: 'power2.in', onComplete: () => {
    state = 'tower'; document.body.classList.remove('touring'); svg.classList.remove('off');
    $('panel').style.pointerEvents = ''; fillPanel(current);
    gsap.to(['#panel', '#brand'], { opacity: 1, duration: .6 });
  } });
});
$('register').addEventListener('click', () => {
  $('toast').classList.add('on'); setTimeout(() => $('toast').classList.remove('on'), 2600);
});

// ---- loading: layout + tower picture first (that's the first screen), then all videos in the background ----
const pctEl = $('pct'); let shownPct = 0, targetPct = 0;
function pump() {
  shownPct += (targetPct - shownPct) * .15; pctEl.textContent = Math.round(shownPct);
  if (state === 'loading') requestAnimationFrame(pump);
}
requestAnimationFrame(pump);

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url); if (!res.ok) throw new Error(url + ' ' + res.status);
  const reader = res.body.getReader(), parts = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); onBytes(value.length); }
  return new Blob(parts, { type: 'video/mp4' });
}
const imageReady = src => new Promise(r => { const i = new Image(); i.onload = i.onerror = () => r(); i.src = src; });

let flyReady = Promise.resolve();
(async () => {
  L = await (await fetch('media/layout.json')).json();
  buildFloors(); layout(); fillPanel(current);
  targetPct = 30;
  await imageReady('media/tower.jpg'); if (still.decode) await still.decode().catch(() => {});
  targetPct = 100;
  setTimeout(() => {
    state = 'tower'; pctEl.textContent = 100;
    $('loader').classList.add('out'); $('veil').style.opacity = 0;
    document.body.classList.add('reveal'); document.body.classList.remove('loading');
    setTimeout(() => { document.body.classList.remove('reveal'); $('loader').remove(); $('veil').remove(); }, 1000);
  }, 450);
  // videos: fly first (it's needed first), the rest after; the end-frame stills are tiny
  const names = CLIPS.flatMap(c => [c, c + '_rev']);
  Object.values(END).forEach(src => imageReady(src));
  let chain = Promise.resolve();
  for (const n of names) {
    chain = chain.then(() => fetchWithProgress(`media/${n}.mp4`, () => {}))
      .then(b => { urls[n] = URL.createObjectURL(b); }, e => console.warn('video', n, e));
    if (n === 'fly') flyReady = chain;
  }
})();
