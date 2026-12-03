const menuButton = document.querySelector('.menu-button');
const navigation = document.querySelector('#program-nav');
const mobileLayout = matchMedia('(max-width: 68rem)');

function closeMenu() {
  menuButton.setAttribute('aria-expanded', 'false');
}

menuButton.hidden = false;
menuButton.addEventListener('click', () => {
  const expanded = menuButton.getAttribute('aria-expanded') === 'true';
  menuButton.setAttribute('aria-expanded', String(!expanded));
});
mobileLayout.addEventListener('change', closeMenu);

navigation.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || !mobileLayout.matches) return;

  closeMenu();
  document.querySelector(link.hash).setAttribute('tabindex', '-1');
});

document.querySelector('.site-header').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mobileLayout.matches && menuButton.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    menuButton.focus();
  }
});

const copyButton = document.querySelector('#copy-link');
const copyFeedback = document.querySelector('#copy-feedback');
const manualShare = document.querySelector('#manual-share');
const shareInput = manualShare.querySelector('input');

copyButton.hidden = false;
copyButton.addEventListener('click', async () => {
  copyFeedback.textContent = '';

  try {
    await navigator.clipboard.writeText(shareInput.value);
    manualShare.hidden = true;
    copyFeedback.textContent = 'Proposal link copied.';
  } catch {
    manualShare.hidden = false;
    shareInput.focus();
    shareInput.select();
    copyFeedback.textContent = 'Copy the selected proposal URL.';
  }
});
