/** Mobile menu: the toggle shows and hides the nav links. Without this script the links stay visible. */
const toggle = document.getElementById('nav-toggle');
const header = document.querySelector('header.nav');
if (toggle && header) {
  const set = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    header.toggleAttribute('data-open', open);
  };
  toggle.addEventListener('click', () => set(toggle.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') { set(false); toggle.focus(); }
  });
  header.querySelectorAll('.nav__links a').forEach((a) => a.addEventListener('click', () => set(false)));
  document.documentElement.setAttribute('data-menu', 'js');
}
