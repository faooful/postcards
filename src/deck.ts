import { renderArtwork } from './artwork';
import { postmark } from './postmark';
import { seedHash } from './doodle-theme';
import { inlineTokens } from '../scripts/postcard.mjs';

export type DeckCard = { artwork?: string; id: string; title: string; date: string; sender: string; reference: string; body: string };
type Card = DeckCard;
const palettes = [
  ['#e5ebdf', '#465b43'], ['#e3eaf0', '#40596e'], ['#f0e2df', '#79514f'],
  ['#f3edcf', '#6d6033'], ['#eae4ef', '#645471'], ['#f1eade', '#6c5943'],
];
const signoffs = ['Yours,', 'With fondness,', 'Until next time,', 'Warmly,', 'With a little wonder,', 'From somewhere quiet,', 'With good wishes,', 'Till we meet again,'];
const formatDate = (date: string) => new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));

function art(card: Card, withPostmark = true) {
  const el = document.createElement('div');
  el.className = 'card-art';
  const [paper, ink] = palettes[seedHash(card.id) % palettes.length];
  el.style.setProperty('--paper', paper);
  el.style.setProperty('--ink', ink);
  el.style.setProperty('--pm-angle', `${seedHash(card.id + ':postmark-angle') % 25 - 12}deg`);
  el.style.setProperty('--scene-duration', `${3 + seedHash(card.id) % 1501 / 1000}s`);
  const drawing = renderArtwork(card);
  drawing.setAttribute('aria-hidden', 'true');
  el.append(drawing);
  if (withPostmark) el.append(postmark(card.sender));
  return el;
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** The deck: every postcard on a turning arc, opened one at a time. */
export function mountDeck(cards: Card[], hooks: { onOpen(id: string): void; onClose(): void }) {
const N = cards.length;
let reduced = reducedMotion.matches;
reducedMotion.addEventListener('change', () => { reduced = reducedMotion.matches; });
let active = false;
/* ---------- Wheel ---------- */
const wheel = document.querySelector<HTMLElement>('#wheel')!;
const els = cards.map((card, i) => {
  const button = document.createElement('div');
  button.className = 'deck-card';
  button.id = `card-${i}`;
  button.setAttribute('role', 'option');
  button.setAttribute('aria-label', `${card.title}, from ${card.sender}`);
  button.append(art(card));
  button.addEventListener('pointerenter', () => { hovered = i; });
  button.addEventListener('pointerleave', () => { if (hovered === i) hovered = -1; });
  button.addEventListener('click', () => { if (!dragMoved) open(i); });
  wheel.append(button);
  return button;
});
const lifts = new Float32Array(N);
let hovered = -1;
let offset = 0, target = 0;
let dragging = false, dragMoved = false, lastX = 0, lastT = 0, velocity = 0;
let lastInteraction = -1e9;
let openIndex = -1;
let geometry = { R: 900, step: 8, cx: 0, cy: 0, cardW: 132, cardH: 186 };

function measure() {
  const vw = innerWidth, vh = innerHeight;
  const small = vw < 640;
  // Cards grow with the window, bounded by its shorter side, so a large
  // screen gets a deck that fills it rather than a thin strip of cards.
  const cardW = Math.round(small ? 112 : Math.min(Math.max(Math.min(vw * 0.145, vh * 0.21), 132), 270));
  const cardH = Math.round(cardW * 1.41);
  const R = Math.max(vw * (small ? 1.05 : 0.78), small ? 420 : cardW * 6.2);
  const step = (cardW * 1.24 / R) * 180 / Math.PI;
  geometry = { R, step, cx: vw / 2, cy: vh * (small ? 0.44 : 0.43) + R, cardW, cardH };
  document.documentElement.style.setProperty('--card-w', `${cardW}px`);
  document.documentElement.style.setProperty('--card-h', `${cardH}px`);
  const openW = Math.min(small ? vw * 0.82 : Math.min(Math.max(cardW * 2.4, 340), 480), (vh - 150) / 1.42);
  document.documentElement.style.setProperty('--u', `${openW / 340}px`);
  document.documentElement.style.setProperty('--open-w', `${openW}px`);
  document.documentElement.style.setProperty('--open-h', `${openW * 1.42}px`);
}
addEventListener('resize', () => { if (active) measure(); });

const wrap = (d: number) => ((d % N) + N + N / 2) % N - N / 2;
function place(i: number, off: number) {
  const { R, step, cx, cy } = geometry;
  const angle = wrap(i - off) * step;
  const rad = angle * Math.PI / 180;
  return { angle, x: cx + R * Math.sin(rad), y: cy - R * Math.cos(rad) };
}
const caption = { title: document.querySelector('#caption-title')!, meta: document.querySelector('#caption-meta')! };
let captioned = -1;
function frame(now: number) {
  const idle = now - lastInteraction > 5000;
  if (!dragging) {
    if (idle && !reduced && openIndex < 0 && hovered < 0) { target += 0.0028; offset = target; }
    else offset += (target - offset) * (reduced ? 1 : 0.14);
  }
  for (let i = 0; i < N; i++) {
    const { angle, x, y } = place(i, offset);
    const el = els[i];
    if (Math.abs(angle) > 78) { if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
    el.style.visibility = '';
    lifts[i] += ((hovered === i && openIndex < 0 ? geometry.cardW * 0.12 : 0) - lifts[i]) * 0.2;
    // Dealing in: each card rises into place, the centre first, then outwards.
    let deal = 0;
    if (dealStart >= 0) {
      const t = Math.min(1, Math.max(0, (now - dealStart - Math.abs(angle / geometry.step) * 45) / 620));
      deal = 1 - (1 - t) ** 3;
      el.style.opacity = t >= 1 ? '' : String(deal);
    }
    const rise = dealStart >= 0 ? (1 - deal) * geometry.cardH * 0.9 : 0;
    el.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg) translateY(${rise - lifts[i]}px)`;
    el.style.zIndex = String(1000 - Math.round(Math.abs(angle) * 10));
  }
  if (dealStart >= 0 && now - dealStart > 620 + 45 * 12 + 200) { dealStart = -1; els.forEach(el => { el.style.opacity = ''; }); }
  const centre = ((Math.round(offset) % N) + N) % N;
  if (centre !== captioned && openIndex < 0) {
    captioned = centre;
    caption.title.textContent = cards[centre].title;
    caption.meta.textContent = `${cards[centre].sender} · ${formatDate(cards[centre].date)}`;
    els.forEach((el, i) => el.setAttribute('aria-selected', String(i === centre)));
    wheel.setAttribute('aria-activedescendant', `card-${centre}`);
  }
  if (active) requestAnimationFrame(frame); else running = false;
}
let running = false;
let dealStart = -1;

const touch = () => { lastInteraction = performance.now(); };
let snapTimer = 0;
wheel.addEventListener('wheel', event => {
  event.preventDefault();
  if (openIndex >= 0) return;
  touch();
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  target += delta / (geometry.cardW * 1.6);
  clearTimeout(snapTimer);
  snapTimer = window.setTimeout(() => { target = Math.round(target); }, 140);
}, { passive: false });
wheel.addEventListener('pointerdown', event => {
  if (openIndex >= 0) return;
  dragging = true; dragMoved = false; lastX = event.clientX; lastT = performance.now(); velocity = 0;
  touch();
});
addEventListener('pointermove', event => {
  if (!dragging || !active) return;
  const dx = event.clientX - lastX;
  if (Math.abs(dx) > 0 || dragMoved) {
    if (!dragMoved && Math.abs(event.clientX - lastX) < 4) return;
    if (!dragMoved) { dragMoved = true; wheel.classList.add('dragging'); wheel.setPointerCapture?.(event.pointerId); }
    const now = performance.now();
    const d = -dx / (geometry.cardW * 1.24);
    offset += d; target = offset;
    velocity = d / Math.max(1, now - lastT) * 16;
    lastX = event.clientX; lastT = now;
    touch();
  }
});
addEventListener('pointerup', () => {
  if (!dragging) return;
  dragging = false;
  wheel.classList.remove('dragging');
  if (dragMoved) target = Math.round(offset + velocity * 9);
  setTimeout(() => { dragMoved = false; }, 0);
});
wheel.addEventListener('keydown', event => {
  if (openIndex >= 0) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { target = Math.round(target) + 1; touch(); event.preventDefault(); }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { target = Math.round(target) - 1; touch(); event.preventDefault(); }
  if (event.key === 'Enter' || event.key === ' ') { open(((Math.round(offset) % N) + N) % N); event.preventDefault(); }
});

/* ---------- Spotlight ---------- */
const spotlight = document.querySelector<HTMLElement>('#spotlight')!;
const card3d = document.querySelector<HTMLElement>('#card3d')!;
const faceFront = document.querySelector<HTMLElement>('#face-front')!;
const faceBack = document.querySelector<HTMLElement>('#face-back')!;
const flipButton = document.querySelector<HTMLButtonElement>('#flip')!;
let flipped = false, busy = false;

function label(card: Card) {
  const row = document.createElement('div');
  row.className = 'face-label';
  const text = document.createElement('span');
  text.textContent = `From ${card.sender}`;
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'close'; close.textContent = '×'; close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', event => { event.stopPropagation(); void closeCard(); });
  row.append(text, close);
  return row;
}
function frontFace(card: Card) {
  const wrapEl = document.createElement('div');
  wrapEl.className = 'front';
  const top = document.createElement('div'); top.className = 'front-top';
  const h = document.createElement('h2'); h.id = 'spot-title'; h.textContent = card.title;
  const meta = document.createElement('p'); meta.className = 'front-meta'; meta.textContent = formatDate(card.date);
  top.append(label(card), h, meta);
  const a = art(card); a.classList.add('is-moving');
  wrapEl.append(top, a);
  return wrapEl;
}
function messageFace(card: Card) {
  const el = document.createElement('div'); el.className = 'message';
  const body = document.createElement('div'); body.className = 'body';
  const mini = art(card, false); mini.classList.add('mini-stamp');
  body.append(mini);
  for (const paragraph of card.body.split(/\n\s*\n/)) {
    const p = document.createElement('p');
    for (const token of inlineTokens(paragraph.replace(/\n/g, ' '))) {
      if (token.type === 'text') p.append(document.createTextNode(token.text));
      else { const em = document.createElement(token.type); em.textContent = token.text; p.append(em); }
    }
    body.append(p);
  }
  const sig = document.createElement('p'); sig.className = 'signature';
  sig.append(document.createTextNode(signoffs[seedHash(`${card.id}:signoff`) % signoffs.length]), document.createElement('br'), document.createTextNode(card.sender));
  const ref = document.createElement('p'); ref.className = 'reference';
  ref.textContent = [formatDate(card.date), card.reference].filter(Boolean).join(' · ');
  el.append(label(card), body, sig, ref);
  return el;
}
function artFace(face: HTMLElement, card: Card) {
  face.className = `face ${face === faceBack ? 'face-back' : 'face-front'} as-art`;
  face.replaceChildren(art(card));
}
function contentFace(face: HTMLElement, node: HTMLElement) {
  face.className = `face ${face === faceBack ? 'face-back' : 'face-front'}`;
  face.replaceChildren(node);
}
function fromWheel(i: number, spin: number) {
  const { angle, x, y } = place(i, offset);
  const scale = geometry.cardW / card3d.offsetWidth;
  return `translate(${x - innerWidth / 2}px, ${y - innerHeight / 2}px) rotate(${angle}deg) scale(${scale}) rotateY(${spin}deg)`;
}
const ease = 'cubic-bezier(.2, .9, .25, 1)';
// Show only the face that points at the viewer. backface-visibility alone is
// unreliable when a face holds animated SVG layers (Safari draws them mirrored).
function updateFacing() {
  const m = new DOMMatrix(getComputedStyle(card3d).transform === 'none' ? undefined : getComputedStyle(card3d).transform);
  card3d.dataset.facing = m.m33 >= 0 ? 'front' : 'back';
}
async function animate(frames: Keyframe[], duration: number, easing = ease) {
  const anim = card3d.animate(frames, { duration: reduced ? 1 : duration, easing, fill: 'forwards' });
  const tick = () => { updateFacing(); if (anim.playState === 'running') requestAnimationFrame(tick); };
  tick();
  await anim.finished.catch(() => {});
  updateFacing();
  return anim;
}
let lastAnim: Animation | undefined;
async function open(i: number) {
  if (busy || openIndex >= 0) return;
  busy = true; openIndex = i; flipped = false; touch();
  const card = cards[i];
  contentFace(faceFront, frontFace(card));
  artFace(faceBack, card);
  spotlight.hidden = false;
  document.body.classList.add('is-open');
  const start = fromWheel(i, 180);
  els[i].classList.add('is-out');
  wheel.classList.add('dimmed');
  // Spin the deck behind the blur so the card returns to the top of the arc.
  target = Math.round(offset + wrap(i - offset));
  hooks.onOpen(card.id);
  lastAnim?.cancel();
  lastAnim = await animate([{ transform: start }, { transform: 'translate(0,0) rotate(0deg) scale(1) rotateY(0deg)' }], 720);
  flipButton.textContent = 'Turn over';
  flipButton.focus({ preventScroll: true });
  busy = false;
}
async function flip() {
  if (busy || openIndex < 0) return;
  busy = true;
  const card = cards[openIndex];
  const from = flipped ? 180 : 0, to = flipped ? 0 : 180;
  if (!flipped) contentFace(faceBack, messageFace(card));
  lastAnim?.cancel();
  lastAnim = await animate([{ transform: `rotateY(${from}deg)` }, { transform: `translateY(-10px) rotateY(${(from + to) / 2}deg) scale(1.02)`, offset: .5 }, { transform: `rotateY(${to}deg)` }], 620, 'cubic-bezier(.45, 0, .2, 1)');
  flipped = !flipped;
  flipButton.textContent = flipped ? 'Turn back' : 'Turn over';
  busy = false;
}
async function closeCard() {
  if (busy || openIndex < 0) return;
  busy = true;
  const i = openIndex;
  const card = cards[i];
  // Show the illustrated back on the side that ends up facing the viewer.
  let endSpin = 180;
  if (flipped) { artFace(faceFront, card); endSpin = 360; } else artFace(faceBack, card);
  wheel.classList.remove('dimmed');
  document.body.classList.remove('is-open');
  hooks.onClose();
  const current = `rotateY(${flipped ? 180 : 0}deg)`;
  lastAnim?.cancel();
  lastAnim = await animate([{ transform: current }, { transform: fromWheel(i, endSpin) }], 520, 'cubic-bezier(.5, 0, .2, 1)');
  els[i].classList.remove('is-out');
  spotlight.hidden = true;
  lastAnim.cancel();
  updateFacing();
  openIndex = -1; flipped = false; captioned = -1;
  touch();
  wheel.focus({ preventScroll: true });
  busy = false;
}
const slot = document.querySelector<HTMLElement>('#card-slot')!;
// Slide and fade the wrapper, never the 3D card itself: opacity on a
// preserve-3d element flattens it and shows the front mirrored.
async function slide(frames: Keyframe[], duration: number, easing: string) {
  const anim = slot.animate(frames, { duration: reduced ? 1 : duration, easing, fill: 'forwards' });
  await anim.finished.catch(() => {});
  return anim;
}
async function step(dir: 1 | -1) {
  if (busy || openIndex < 0) return;
  busy = true;
  const prev = openIndex;
  const next = ((prev + dir) % N + N) % N;
  const out = await slide([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-dir * 46}vw) rotate(${-dir * 9}deg)`, opacity: 0 }], 300, 'cubic-bezier(.5, 0, .75, 0)');
  els[prev].classList.remove('is-out');
  els[next].classList.add('is-out');
  openIndex = next; target = Math.round(target) + dir;
  const card = cards[next];
  hooks.onOpen(card.id);
  contentFace(faceFront, frontFace(card));
  if (flipped) contentFace(faceBack, messageFace(card)); else artFace(faceBack, card);
  const back = await slide([{ transform: `translateX(${dir * 46}vw) rotate(${dir * 9}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 460, ease);
  out.cancel(); back.cancel();
  touch();
  busy = false;
}
card3d.addEventListener('click', () => void flip());
flipButton.addEventListener('click', () => void flip());
document.querySelector('#prev')!.addEventListener('click', () => void step(-1));
document.querySelector('#next')!.addEventListener('click', () => void step(1));
spotlight.querySelector('.spotlight-backdrop')!.addEventListener('click', () => void closeCard());
spotlight.querySelector('.spotlight-stage')!.addEventListener('click', event => { if (event.target === event.currentTarget) void closeCard(); });
addEventListener('keydown', event => {
  if (!active || openIndex < 0) return;
  if (event.key === 'Escape') void closeCard();
  else if (event.key === 'ArrowRight') void step(1);
  else if (event.key === 'ArrowLeft') void step(-1);
  else if ((event.key === ' ' || event.key === 'Enter') && document.activeElement === document.body) { event.preventDefault(); void flip(); }
});
if (matchMedia('(pointer: coarse)').matches) document.querySelector('.deck-hint')!.textContent = 'Swipe to turn the deck. Tap a card to read it.';

/** Instantly hand an open card back to the deck, without animation. */
function reset() {
  if (openIndex < 0) return;
  lastAnim?.cancel();
  els[openIndex].classList.remove('is-out');
  spotlight.hidden = true;
  wheel.classList.remove('dimmed');
  document.body.classList.remove('is-open');
  openIndex = -1; flipped = false; busy = false; captioned = -1;
}
return {
  show(deal = false) {
    if (active || !N) return;
    active = true;
    measure();
    if (deal && !reduced) { dealStart = performance.now(); els.forEach(el => { el.style.opacity = '0'; }); }
    if (!running) { running = true; requestAnimationFrame(frame); }
  },
  hide() { reset(); active = false; },
  focus() { wheel.focus({ preventScroll: true }); },
  openById(id: string) {
    const i = cards.findIndex(card => card.id === id);
    if (i < 0 || openIndex === i) return;
    if (openIndex >= 0) reset();
    offset = target = Math.round(offset + wrap(i - offset));
    touch();
    requestAnimationFrame(() => void open(i));
  },
  close() { void closeCard(); },
  get openId() { return openIndex >= 0 ? cards[openIndex].id : ''; },
};
}
