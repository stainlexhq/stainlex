// Mockup only: "Keep it" closes the question. On a real page the link loads the screen again.
addEventListener('click', (event) => {
  if (event.target.closest('[data-keep]')) event.target.closest('details').open = false;
});
// Mockup only: "?theme=light" in the address shows the light theme, and the links keep it.
if (new URLSearchParams(location.search).get('theme') === 'light') {
  document.documentElement.dataset.theme = 'light';
  addEventListener('DOMContentLoaded', () => {
    for (const link of document.querySelectorAll('a[href]')) {
      const [file, hash] = link.getAttribute('href').split('#');
      if (file.endsWith('.html') && file !== 'index.html') link.setAttribute('href', file + '?theme=light' + (hash ? '#' + hash : ''));
    }
  });
}
