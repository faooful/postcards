import './style.css';
import './deck.css';
import { mountDeck } from './deck';
import { createStamp, disposeStamps } from './stamp';
import { seedHash } from './doodle-theme';
import { parsePostcard, inlineTokens } from '../scripts/postcard.mjs';

const sources = import.meta.glob('../postcards/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const cards: { artwork?: string; id: string; title: string; date: string; sender: string; created: string; reference: string; body: string }[] = [];
let invalid = 0;
for (const [path, source] of Object.entries(sources)) {
  try {
    cards.push({ ...parsePostcard(source), id: path.split('/').pop()!.replace(/\.md$/, '') });
  } catch { invalid++; }
}
cards.sort((a, b) => (b.created || b.date).localeCompare(a.created || a.date) || b.id.localeCompare(a.id));
const index = document.querySelector<HTMLOListElement>('#index')!;
index.tabIndex = -1;
const letter = document.querySelector<HTMLElement>('#letter')!;
const deckView = document.querySelector<HTMLElement>('#deck-view')!;
const reading = document.querySelector<HTMLElement>('.reading-layout')!;
const listButton = document.querySelector<HTMLButtonElement>('#list-view')!;
const deckButton = document.querySelector<HTMLButtonElement>('#deck-view-button')!;
const introductionButton = document.querySelector<HTMLButtonElement>('#toggle-introduction')!;
const introduction = document.querySelector<HTMLElement>('#introduction')!;
const collection = document.querySelector<HTMLElement>('.collection')!;
function setIntroductionVisible(visible: boolean) {
  introduction.hidden = !visible;
  collection.classList.toggle('introduction-hidden', !visible);
  introductionButton.setAttribute('aria-expanded', String(visible));
  const label = visible ? 'Hide introduction' : 'Show introduction';
  introductionButton.setAttribute('aria-label', label);
  introductionButton.title = label;
  introductionButton.textContent = visible ? 'Hide intro' : 'Show intro';
}
try { setIntroductionVisible(localStorage.getItem('postcards:introduction-hidden') !== 'true'); } catch { /* Storage is optional. */ }
let introductionAnimating = false;
introductionButton.addEventListener('click', async () => {
  if (introductionAnimating) return;
  const visible = introduction.hidden;
  const persist = () => { try { localStorage.setItem('postcards:introduction-hidden', String(!visible)); } catch { /* Optional preference. */ } };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setIntroductionVisible(visible); persist(); return; }
  introductionAnimating = true;
  introductionButton.setAttribute('aria-busy', 'true');
  const animations: Animation[] = [];
  const animate = (element: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const animation = element.animate(frames, options); animations.push(animation); return animation.finished.catch(() => {});
  };
  try {
    // Only the introduction fades; correspondence stays visible as it moves.
    await Promise.all([
      ...(!visible ? [animate(introduction, [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: 'translateX(-20px)' }], { duration: 160, fill: 'forwards', easing: 'ease-in' })] : []),
    ]);
    const correspondence = document.querySelector<HTMLElement>('.correspondence')!;
    const before = correspondence.getBoundingClientRect();
    setIntroductionVisible(visible);
    const after = correspondence.getBoundingClientRect();
    await Promise.all([
      animate(correspondence, [{ transform: `translate(${before.x-after.x}px, ${before.y-after.y}px)` }, { transform: 'translate(0, 0)' }], { duration: 280, easing: 'cubic-bezier(.22, 1, .36, 1)' }),
      ...(visible ? [animate(introduction, [{ opacity: 0, transform: 'translateX(-20px)' }, { opacity: 1, transform: 'translateX(0)' }], { duration: 240, easing: 'ease-out' })] : []),
    ]);
    persist();
  } finally {
    animations.forEach(animation => animation.cancel());
    introductionAnimating = false;
    introductionButton.removeAttribute('aria-busy');
  }
});

const compactLayout = matchMedia('(max-width: 760px)');
let lastCard = cards[0]?.id || '';
let focusSelectedPostcard = false;
// Routes: '' or #deck is the deck, #deck/<id> opens a card in it, #list is the
// list, and #<id> reads a postcard beside the list. Old grid links still work.
const isDeckRoute = (route: string) => route === '' || route === 'deck' || route.startsWith('deck/');
const deckBase = () => `${location.pathname}${location.search}#deck`;
const deck = mountDeck(cards, {
  onOpen: id => { lastCard = id; history.replaceState(null, '', `${location.pathname}${location.search}#deck/${id}`); document.title = `${cards.find(c => c.id === id)?.title ?? 'Postcards'} — Postcards`; },
  onClose: () => { history.replaceState(null, '', deckBase()); document.title = 'Postcards'; },
});
const toList = () => { location.hash = compactLayout.matches || !lastCard ? 'list' : lastCard; };
listButton.addEventListener('click', toList);
deckButton.addEventListener('click', () => { location.hash = 'deck'; });
document.querySelector('#deck-view-list')!.addEventListener('click', toList);
document.querySelector('#deck-view-deck')!.addEventListener('click', () => deck.focus());
if (!cards.length) {
  const empty = document.createElement('p'); empty.className = 'deck-empty';
  empty.textContent = 'No postcards yet. Something will arrive along the way.';
  deckView.append(empty);
}
document.querySelector<HTMLAnchorElement>('.skip-link')!.addEventListener('click', event => {
  event.preventDefault();
  if (!deckView.hidden) deck.focus(); else (letter.hidden ? index : letter).focus();
});
const count = cards.length ? `(${cards.length})` : '';
for (const selector of ['#count', '#detail-count', '#deck-count']) document.querySelector(selector)!.textContent = count;
const formatDate = (date: string) => new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));
for (const card of cards) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = `#${card.id}`;
  link.dataset.id = card.id;
  const title = document.createElement('span');
  title.textContent = card.title;
  const metadata = document.createElement('span');
  metadata.className = 'metadata';
  metadata.textContent = `${card.sender} · ${formatDate(card.date)}`;
  link.append(title, metadata);
  if (card.reference) {
    const reference = document.createElement('span');
    reference.className = 'metadata';
    reference.textContent = card.reference;
    link.append(reference);
  }
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (compactLayout.matches) {
      if (link.hash === location.hash) { letter.focus({ preventScroll: true }); letter.scrollIntoView({ block: 'start' }); }
      else focusSelectedPostcard = true;
    }
  });
  item.append(link);
  index.append(item);
}
let dealNext = true;
function showDeck(route: string) {
  deckView.hidden = false;
  collection.hidden = true;
  document.body.classList.add('deck-active');
  disposeStamps(letter);
  letter.replaceChildren();
  deck.show(dealNext);
  dealNext = false;
  const id = route.startsWith('deck/') ? route.slice(5) : '';
  if (id) deck.openById(id);
  else { deck.close(); document.title = 'Postcards'; }
}
function render() {
  let route = location.hash.slice(1);
  // Grid was replaced by the deck; keep its links working.
  if (route === 'grid' || route.startsWith('grid/')) {
    route = route === 'grid' ? 'deck' : `deck/${route.slice(5)}`;
    history.replaceState(null, '', `${location.pathname}${location.search}#${route}`);
  }
  document.documentElement.dataset.view = isDeckRoute(route) ? 'deck' : 'list';
  if (isDeckRoute(route)) { showDeck(route); return; }
  deck.hide();
  deckView.hidden = true;
  collection.hidden = false;
  document.body.classList.remove('deck-active');
  const listOverview = route === 'list';
  const mobileDetail = compactLayout.matches && !listOverview;
  const id = listOverview ? '' : route;
  reading.classList.toggle('grid-detail', mobileDetail);
  document.querySelector<HTMLElement>('.archive')!.hidden = mobileDetail;
  const detailHeader = document.querySelector<HTMLElement>('#detail-header')!;
  detailHeader.hidden = !mobileDetail;
  const viewSwitch = document.querySelector<HTMLElement>('.view-switch')!;
  const destination = mobileDetail ? detailHeader : document.querySelector<HTMLElement>('.archive')!;
  if (viewSwitch.parentElement !== destination) {
    const focused = document.activeElement;
    destination.querySelector('h2')!.after(viewSwitch);
    if (focused === listButton || focused === deckButton || focused === introductionButton) (focused as HTMLElement).focus({ preventScroll: true });
  }
  letter.hidden = compactLayout.matches && listOverview;
  listButton.setAttribute('aria-pressed', 'true');
  deckButton.setAttribute('aria-pressed', 'false');
  if (compactLayout.matches && listOverview) {
    disposeStamps(letter);
    letter.replaceChildren();
    document.title = 'Postcards — List';
    return;
  }
  const card = id ? cards.find(c => c.id === id) : cards[0];
  if (card) lastCard = card.id;
  disposeStamps(letter);
  letter.replaceChildren();
  letter.scrollTop = 0;

  document.querySelectorAll<HTMLAnchorElement>('#index a').forEach(a => {
    if (a.dataset.id === card?.id) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
  if (!card) {
    const message = document.createElement('p');
    message.textContent = cards.length ? 'This postcard isn’t in the collection.' : 'No postcards yet. Something will arrive along the way.';
    letter.append(message);
    if (cards.length) {
      const home = document.createElement('a'); home.href = '#'; home.textContent = 'Read the latest postcard'; letter.append(home);
    }
    document.title = 'Postcards';
    return;
  }
  document.title = `${card.title} — Postcards`;
  const date = document.createElement('p'); date.className = 'dateline';
  date.textContent = [formatDate(card.date), card.reference].filter(Boolean).join(' · ');
  const heading = document.createElement('h2'); heading.textContent = card.title;
  const stamp = createStamp(card, true);
  letter.append(stamp, heading, date);
  for (const paragraph of card.body.split(/\n\s*\n/)) {
    const p = document.createElement('p');
    for (const token of inlineTokens(paragraph.replace(/\n/g, ' '))) {
      if (token.type === 'text') p.append(document.createTextNode(token.text));
      else { const emphasis = document.createElement(token.type); emphasis.textContent = token.text; p.append(emphasis); }
    }
    letter.append(p);
  }
  const signoffs = ['Yours,', 'With fondness,', 'Until next time,', 'Warmly,', 'With a little wonder,', 'From somewhere quiet,', 'With good wishes,', 'Till we meet again,'];
  const signoff = signoffs[seedHash(`${card.id}:signoff`) % signoffs.length];
  const signature = document.createElement('p');
  signature.className = 'signature';
  signature.append(document.createTextNode(signoff), document.createElement('br'), document.createTextNode(card.sender));
  letter.append(signature);
  if (mobileDetail) {
    const back = document.createElement('a');
    back.href = '#list'; back.className = 'back-to-grid'; back.textContent = 'Back to correspondence';
    letter.append(back);
  }
}
if (invalid && import.meta.env.DEV) {
  const notice = document.createElement('p'); notice.className = 'validation-notice'; notice.textContent = `${invalid} invalid postcard file(s) hidden. Run npm run validate.`; index.after(notice);
}
let renderedRoute = location.hash.slice(1);
let activeTransition: ViewTransition | undefined;
let routeGeneration = 0;
async function changeRoute() {
  const generation = ++routeGeneration;
  if (activeTransition) {
    activeTransition.skipTransition();
    await activeTransition.finished.catch(() => {});
    if (generation !== routeGeneration) return;
  }
  const next = location.hash.slice(1);
  const listRoute = (route: string) => !isDeckRoute(route) && !route.startsWith('grid');
  const renderedFrom = renderedRoute;
  const listChange = listRoute(renderedRoute) && listRoute(next) && renderedRoute !== next;
  const leavingDeck = isDeckRoute(renderedRoute) && !isDeckRoute(next);
  renderedRoute = next;
  const update = () => {
    render();
    if (focusSelectedPostcard) letter.focus({ preventScroll: true });
    if (compactLayout.matches && next === 'list') {
      const previousLink = Array.from(index.querySelectorAll<HTMLAnchorElement>('a')).find(link => link.dataset.id === lastCard);
      (previousLink ?? index).focus({ preventScroll: true });
      (previousLink ?? index).scrollIntoView({ block: 'nearest' });
    }
    if (focusSelectedPostcard && compactLayout.matches) letter.scrollIntoView({ block: 'start' });
    if (leavingDeck) listButton.focus({ preventScroll: true });
    if (isDeckRoute(next) && !next.startsWith('deck/')) deck.focus();
    focusSelectedPostcard = false;
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const switching = isDeckRoute(next) !== (isDeckRoute(renderedFrom) || renderedFrom.startsWith('grid'));
  if (switching && !reduced) {
    // Deck and List trade places: one view settles away as the other arrives,
    // and the deck deals its cards back in.
    dealNext = isDeckRoute(next);
    if (document.startViewTransition) {
      const root = document.documentElement;
      root.dataset.switch = isDeckRoute(next) ? 'to-deck' : 'to-list';
      const transition = document.startViewTransition(update);
      activeTransition = transition;
      void transition.finished.catch(() => {}).finally(() => {
        delete root.dataset.switch;
        if (activeTransition === transition) activeTransition = undefined;
      });
    } else update();
    return;
  }
  if (listChange && !reduced) {
    if (document.startViewTransition) {
      letter.style.setProperty('view-transition-name', 'list-correspondence');
      const transition = document.startViewTransition(update);
      activeTransition = transition;
      void transition.finished.catch(() => {}).finally(() => {
        letter.style.removeProperty('view-transition-name');
        if (activeTransition === transition) activeTransition = undefined;
      });
    } else {
      const fade = letter.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: 'forwards' });
      await fade.finished.catch(() => {});
      fade.cancel();
      if (generation !== routeGeneration) return;
      update();
      letter.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    }
    return;
  }
  update();
}
compactLayout.addEventListener('change', () => { activeTransition?.skipTransition(); render(); });
window.addEventListener('hashchange', changeRoute);
render();
