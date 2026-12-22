// The page shown while the world loads (markup and style in index.html, to be there from the first moment).
const page = document.getElementById('loading');

export function loading(part, text) {
  if (!page) return;
  page.querySelector('i').style.transform = `scaleX(${part})`;
  page.querySelector('span').textContent = text;
}

/** The world is ready: fades out. */
export function loaded() {
  if (!page) return;
  loading(1, 'Collegato');
  page.classList.add('done');
  setTimeout(() => page.remove(), 1000);
}
