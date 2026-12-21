// Keep old shared links useful after the overview was shortened.
if (/taiwan-seattle-bridge\.html$/.test(location.pathname)) {
  if (/^#summer-/.test(location.hash)) location.replace('taiwan-seattle-bridge-summer-2027.html' + location.search + location.hash);
  if (location.hash === '#winter-2027') location.replace('taiwan-seattle-bridge-winter-2027.html#winter-2027');
  const aliases = { '#people': 'bridge-network.html#people', '#community': '#join', '#roles': '#join', '#why': '#mission', '#model': '#pilot', '#future': 'bridge-exchange-plan.html' };
  if (aliases[location.hash]) location.replace(aliases[location.hash]);
}

// A profile link opens its group before scrolling to the selected person.
function revealProfile() {
  const feature = document.getElementById(location.hash.slice(1))?.closest('details.feature');
  if (feature) feature.open = true;
  if (!/bridge-network\.html$/.test(location.pathname) || !location.hash) return;
  const person = document.getElementById(location.hash.slice(1));
  if (!person) return;
  if (person.tagName === 'DETAILS') person.open = true;
  for (let parent = person.parentElement; parent; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') parent.open = true;
  }
  requestAnimationFrame(() => person.scrollIntoView({ block: 'start' }));
}
revealProfile();
window.addEventListener('hashchange', revealProfile);


// Settle direct spotlight links after the event page's images and fonts lay out.
if (/taiwan-seattle-bridge\.html$/.test(location.pathname)) {
  const initialHash = location.hash;
  const profile = document.getElementById(initialHash.slice(1));
  if (profile?.classList.contains('spotlight-profile')) {
    window.addEventListener('load', async () => {
      await document.fonts.ready;
      if (location.hash === initialHash) {
        profile.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }, { once: true });
  }
}
