/** Integrate section: language tabs (arrow keys, Home, End) and copy buttons. Text only, no HTML strings. */
const COPIED_MS = 1600;

function selectTab(tabs, panes, index) {
  tabs.forEach((tab, i) => {
    const on = i === index;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    panes[i].hidden = !on;
  });
  tabs[index].focus();
}

for (const group of document.querySelectorAll('[data-tabs]')) {
  const tabs = [...group.querySelectorAll('[role="tab"]')];
  const panes = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tabs, panes, i));
    tab.addEventListener('keydown', (event) => {
      const last = tabs.length - 1;
      const next = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(tabs, panes, next);
    });
  });
}

/** Selects the snippet so Ctrl+C or Cmd+C works when the clipboard API is blocked. */
function selectText(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

for (const button of document.querySelectorAll('[data-copy-target]')) {
  button.addEventListener('click', async () => {
    const target = document.getElementById(button.dataset.copyTarget);
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target.textContent);
      button.textContent = 'Copied';
    } catch (error) {
      if (!(error instanceof DOMException) && !(error instanceof TypeError)) throw error;
      selectText(target);
      button.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => {
      button.textContent = 'Copy';
    }, COPIED_MS);
  });
}
