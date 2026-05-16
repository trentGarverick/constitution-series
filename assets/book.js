const pages   = document.querySelectorAll('.page');
const dots    = document.querySelectorAll('.dot');
const counter = document.getElementById('nav-counter');
const prevBtn = document.getElementById('prev-btn');
const nextBtn = document.getElementById('next-btn');
const TOTAL   = pages.length;
let current   = 0;

function goTo(idx) {
  if (idx < 0 || idx >= TOTAL) return;
  pages[current].classList.remove('active');
  dots[current].classList.remove('active');
  current = idx;
  pages[current].classList.add('active');
  dots[current].classList.add('active');
  counter.textContent = (current + 1) + ' / ' + TOTAL;
  prevBtn.classList.toggle('hidden', current === 0);
  nextBtn.classList.toggle('hidden', current === TOTAL - 1);
  pages[current].scrollTo({ top: 0 });
  window.scrollTo({ top: 0 });
}

window.goTo = goTo;

prevBtn.addEventListener('click', () => goTo(current - 1));
nextBtn.addEventListener('click', () => goTo(current + 1));
dots.forEach(d => d.addEventListener('click', () => goTo(+d.dataset.page)));

document.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') goTo(current + 1);
  if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')   goTo(current - 1);
});

let touchX = null;
document.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
document.addEventListener('touchend', e => {
  if (touchX === null) return;
  const dx = touchX - e.changedTouches[0].clientX;
  if (Math.abs(dx) > 55) goTo(dx > 0 ? current + 1 : current - 1);
  touchX = null;
}, { passive: true });

goTo(0);

// Share button
const shareBtn = document.getElementById('share-btn');
if (shareBtn) {
  shareBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      shareBtn.classList.add('copied');
      shareBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> Copied!';
      setTimeout(() => {
        shareBtn.classList.remove('copied');
        shareBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M8 1H11V4M11 1L5 7M5 2H1V11H10V7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg> Share';
      }, 2000);
    });
  });
}
