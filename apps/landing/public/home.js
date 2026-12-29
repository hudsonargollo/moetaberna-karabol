// Home page: the hero carousel, and what the bar publishes from the panel's Web tab.
const track = document.getElementById('slides');
const slides = [...track.children];
const dots = [...document.querySelectorAll('.slide-controls .dot')];
const carousel = track.parentElement;
const pause = document.querySelector('[data-go="pause"]');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let current = 0;
let paused = still.matches;
let held = false; // pointer or focus is on the carousel

// A dated slide (data-until) leaves with its dot once that moment passes.
// Returns whether any did, after renumbering what is left.
function expire() {
  const over = slides.filter((slide) => Date.now() >= Date.parse(slide.dataset.until));
  for (const slide of over) {
    const i = slides.indexOf(slide);
    slide.remove();
    dots[i].remove();
    slides.splice(i, 1);
    dots.splice(i, 1);
    if (i < current || current === slides.length) current -= 1;
  }
  if (over.length) {
    slides.forEach((slide, n) => {
      slide.setAttribute('aria-label', slide.getAttribute('aria-label').replace(/^\d+ de \d+/, `${n + 1} de ${slides.length}`));
    });
  }
  return over.length > 0;
}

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
  if (button === pause) {
    setPaused(!paused);
    // The button also freezes a slide's own animation; merely picking a slide does not.
    carousel.toggleAttribute('data-still', paused);
    return;
  }
  setPaused(true); // whoever picks a slide gets to read it
  if (button.dataset.for) show(dots.indexOf(button));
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

carousel.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') held = true; });
carousel.addEventListener('pointerleave', () => { held = false; });
carousel.addEventListener('focusin', () => { held = true; });
carousel.addEventListener('focusout', () => { held = false; });
setInterval(() => {
  // a page left open overnight drops the slide too
  if (expire()) {
    mark(current);
    track.scrollLeft = current * track.clientWidth;
  }
  // not while someone is reading further down the page
  if (!paused && !held && !document.hidden && carousel.getBoundingClientRect().bottom > 200) show(current + 1);
}, 7000);

expire();
mark(0);
setPaused(paused);

// Karaoke slider: tabs, arrows and swipe move the same track.
const ktrack = document.getElementById('ktrack');
const ktabs = [...document.querySelectorAll('.ktabs [role="tab"]')];
const [kprev, knext] = document.querySelectorAll('.knav button');
let kat = 0;
function kmark(i) {
  kat = i;
  ktabs.forEach((tab, n) => { tab.setAttribute('aria-selected', String(n === i)); tab.tabIndex = n === i ? 0 : -1; });
  [...ktrack.children].forEach((slide, n) => { slide.inert = n !== i; });
  kprev.disabled = i === 0;
  knext.disabled = i === ktabs.length - 1;
  const strip = ktabs[i].parentElement;
  strip.scrollTo({ left: ktabs[i].offsetLeft - ktabs[0].offsetLeft - 16 });
}
function kshow(i) {
  const next = Math.max(0, Math.min(ktabs.length - 1, i));
  kmark(next);
  ktrack.scrollTo({ left: next * ktrack.clientWidth, behavior: still.matches ? 'auto' : 'smooth' });
}
ktabs.forEach((tab, i) => tab.addEventListener('click', () => kshow(i)));
document.querySelector('.ktabs').addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  kshow(kat + step);
  ktabs[kat].focus({ preventScroll: true });
});
kprev.addEventListener('click', () => kshow(kat - 1));
knext.addEventListener('click', () => kshow(kat + 1));
let ksettle;
ktrack.addEventListener('scroll', () => {
  clearTimeout(ksettle);
  ksettle = setTimeout(() => kmark(Math.round(ktrack.scrollLeft / ktrack.clientWidth)), 120);
}, { passive: true });
window.addEventListener('resize', () => { ktrack.scrollLeft = kat * ktrack.clientWidth; });
kmark(0);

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
