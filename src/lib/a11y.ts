/**
 * Computes the next focus index inside a trapped dialog when pressing Tab / Shift+Tab.
 * Returns -1 when the container has no tabbable elements.
 */
export function getWrappedFocusIndex(
  currentIndex: number,
  count: number,
  shiftKey: boolean,
): number {
  if (count <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= count) {
    return shiftKey ? count - 1 : 0;
  }
  if (shiftKey) {
    return currentIndex === 0 ? count - 1 : currentIndex - 1;
  }
  return currentIndex === count - 1 ? 0 : currentIndex + 1;
}

/**
 * Computes the next active tab index for horizontal WAI-ARIA tablists.
 * Returns null for keys that do not trigger tablist navigation.
 */
export function getNextTablistIndex(
  currentIndex: number,
  count: number,
  key: string,
): number | null {
  if (count <= 0) return null;
  const idx = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;

  switch (key) {
    case 'ArrowRight':
      return (idx + 1) % count;
    case 'ArrowLeft':
      return (idx - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
