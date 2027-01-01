import { describe, expect, it } from 'vitest';
import { getNextTablistIndex, getWrappedFocusIndex } from '../src/lib/a11y.js';

describe('a11y keyboard helpers', () => {
  describe('getWrappedFocusIndex', () => {
    it('returns -1 when no tabbable elements exist', () => {
      expect(getWrappedFocusIndex(0, 0, false)).toBe(-1);
      expect(getWrappedFocusIndex(-1, 0, true)).toBe(-1);
    });

    it('moves into the container when focus is outside', () => {
      expect(getWrappedFocusIndex(-1, 4, false)).toBe(0);
      expect(getWrappedFocusIndex(-1, 4, true)).toBe(3);
      expect(getWrappedFocusIndex(5, 4, false)).toBe(0);
      expect(getWrappedFocusIndex(5, 4, true)).toBe(3);
    });

    it('wraps forward from last element to first and backward from first to last', () => {
      expect(getWrappedFocusIndex(3, 4, false)).toBe(0);
      expect(getWrappedFocusIndex(0, 4, true)).toBe(3);
    });

    it('steps linearly for middle indices', () => {
      expect(getWrappedFocusIndex(1, 4, false)).toBe(2);
      expect(getWrappedFocusIndex(2, 4, true)).toBe(1);
    });
  });

  describe('getNextTablistIndex', () => {
    it('returns null when empty or non-navigation key is pressed', () => {
      expect(getNextTablistIndex(0, 0, 'ArrowRight')).toBeNull();
      expect(getNextTablistIndex(1, 5, 'Enter')).toBeNull();
      expect(getNextTablistIndex(1, 5, 'Tab')).toBeNull();
    });

    it('handles ArrowRight and ArrowLeft with wrap-around', () => {
      expect(getNextTablistIndex(4, 5, 'ArrowRight')).toBe(0);
      expect(getNextTablistIndex(0, 5, 'ArrowLeft')).toBe(4);
      expect(getNextTablistIndex(2, 5, 'ArrowRight')).toBe(3);
      expect(getNextTablistIndex(2, 5, 'ArrowLeft')).toBe(1);
    });

    it('handles Home and End keys', () => {
      expect(getNextTablistIndex(3, 5, 'Home')).toBe(0);
      expect(getNextTablistIndex(1, 5, 'End')).toBe(4);
    });

    it('falls back to index 0 when currentIndex is out of range', () => {
      expect(getNextTablistIndex(-1, 5, 'ArrowRight')).toBe(1);
      expect(getNextTablistIndex(-1, 5, 'ArrowLeft')).toBe(4);
    });
  });
});
