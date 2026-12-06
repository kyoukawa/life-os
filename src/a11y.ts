// Lucide icons are decoration: the adjacent text, or the aria-label on an
// icon-only button, already carries the meaning. Without this they would be
// announced as unnamed images by screen readers.
const ICON = 'svg.lucide';

function hide(root: ParentNode) {
  for (const svg of root.querySelectorAll(ICON)) {
    if (!svg.hasAttribute('aria-hidden')) {
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
    }
  }
}

// Runs on every DOM change so icons rendered later (modals, list updates) are
// covered too. Kept out of React state to avoid an extra render per change.
export function hideDecorativeIcons() {
  hide(document);
  const observer = new MutationObserver(() => hide(document));
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
