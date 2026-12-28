// Home page: the hero carousel, and what the bar publishes from the panel's Web tab.
const track = document.getElementById('slides');
const slides = [...track.children];
const dots = [...document.querySelectorAll('.slide-controls .dot')];
const pause = document.querySelector('[data-go="pause"]');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let current = 0;
let paused = still.matches;
let held = false; // pointer or focus is on the carousel

// Only the slide on screen can be reached by keyboard and screen reader.
function mark(i) {
  current = i;
  slides.forEach((slide, n) => { slide.inert = n !== i; });
  dots.forEach((dot, n) => dot.setAttribute('aria-current', String(n === i)));
}
function show(i) {
  const next = (i + slides.length) % slides.length;
  mark(next);
  track.scrollTo({ left: next * track.clientWidth, behavior: still.matches ? 'auto' : 'smooth' });
}
function setPaused(on) {
  paused = on;
  pause.toggleAttribute('data-paused', on);
  pause.setAttribute('aria-label', on ? 'Reanudar el carrusel' : 'Pausar el carrusel');
}

document.querySelector('.slide-controls').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button === pause) return setPaused(!paused);
  setPaused(true); // whoever picks a slide gets to read it
  if (button.dataset.slide) show(Number(button.dataset.slide));
  else show(current + (button.dataset.go === 'next' ? 1 : -1));
});

// A swipe moves the track by itself: follow it.
let settle;
track.addEventListener('scroll', () => {
  clearTimeout(settle);
  settle = setTimeout(() => mark(Math.round(track.scrollLeft / track.clientWidth)), 120);
}, { passive: true });
track.addEventListener('touchstart', () => setPaused(true), { passive: true });
window.addEventListener('resize', () => { track.scrollLeft = current * track.clientWidth; });

const hero = track.parentElement;
hero.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') held = true; });
hero.addEventListener('pointerleave', () => { held = false; });
hero.addEventListener('focusin', () => { held = true; });
hero.addEventListener('focusout', () => { held = false; });
setInterval(() => {
  // not while someone is reading further down the page
  if (!paused && !held && !document.hidden && hero.getBoundingClientRect().bottom > 200) show(current + 1);
}, 7000);

mark(0);
setPaused(paused);

const dateText = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long' });

function fillPromo(promo) {
  const slide = document.querySelector(`.slide[data-day="${promo.day}"]`);
  if (!slide) return;
  slide.querySelector('.promo-title').textContent = promo.title;
  const detail = slide.querySelector('.promo-detail');
  detail.textContent = promo.detail ?? '';
  detail.hidden = !promo.detail;
  const date = slide.querySelector('.promo-date');
  date.textContent = promo.eventDate ? dateText(promo.eventDate) : '';
  date.hidden = !promo.eventDate;
  if (promo.image) {
    const poster = slide.querySelector('.promo-poster');
    poster.src = `/api${promo.image}`;
    poster.alt = `Afiche: ${promo.title}`;
    poster.hidden = false;
  }
}

function fillGallery(photos) {
  if (!photos.length) return;
  const gallery = document.getElementById('gallery');
  const lightbox = document.getElementById('lightbox');
  photos.forEach((photo, i) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const img = document.createElement('img');
    button.type = 'button';
    img.src = `/api${photo.image}`;
    img.alt = photo.title || `Foto ${i + 1} de Moe Taberna`;
    img.loading = 'lazy';
    button.append(img);
    button.addEventListener('click', () => {
      const big = lightbox.querySelector('img');
      big.src = img.src;
      big.alt = img.alt;
      lightbox.showModal();
    });
    li.append(button);
    gallery.append(li);
  });
  gallery.hidden = false;
  lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });
}

// Without the API the page keeps its standing text.
fetch('/api/site/moetaberna')
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then(({ promos, photos }) => {
    promos.forEach(fillPromo);
    fillGallery(photos);
  })
  .catch(() => {});
