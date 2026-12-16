import type React from 'react';

/**
 * Selects the full contents of a numeric input when tapped/focused.
 * Runs both immediately and on the next animation frame so Android Chrome /
 * WebView tap caret placement doesn't collapse the selection.
 */
export function selectAllOnFocus(e: React.FocusEvent<HTMLInputElement>): void {
  const el = e.currentTarget;
  const doSelect = () => {
    try {
      el.select();
      if (typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(0, el.value.length);
      }
    } catch {
      // Ignore for unsupported input types
    }
  };
  doSelect();
  requestAnimationFrame(() => {
    if (document.activeElement === el) {
      doSelect();
    }
  });
}
