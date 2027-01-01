import { useEffect, useRef, type ReactNode } from 'react';
import { getWrappedFocusIndex } from '../lib/a11y';

const activeModalStack: symbol[] = [];

const TABBABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getVisibleTabbableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)).filter(
    (el) => !el.closest('[hidden]') && el.getClientRects().length > 0,
  );
}

export interface ModalOverlayProps {
  onClose: () => void;
  labelledBy?: string;
  ariaLabel?: string;
  variant?: 'modal' | 'drawer';
  zIndexClass?: string;
  backdropClassName?: string;
  panelClassName: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

/**
 * Shared accessible modal / drawer overlay with role="dialog", aria-modal="true",
 * stacked focus trapping, Escape dismissal, pointer-safe backdrop light-dismiss,
 * and automatic focus return on close.
 */
export function ModalOverlay({
  onClose,
  labelledBy,
  ariaLabel,
  variant = 'modal',
  zIndexClass = 'z-50',
  backdropClassName,
  panelClassName,
  closeOnBackdrop = true,
  children,
}: ModalOverlayProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const pointerDownOnBackdropRef = useRef(false);

  onCloseRef.current = onClose;

  useEffect(() => {
    const modalId = Symbol('modal-overlay');
    activeModalStack.push(modalId);
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const autoFocusTarget = Array.from(
        panel.querySelectorAll<HTMLElement>('[data-autofocus]'),
      ).find((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
      if (autoFocusTarget) {
        autoFocusTarget.focus({ preventScroll: true });
        return;
      }
      const tabbables = getVisibleTabbableElements(panel);
      if (tabbables.length > 0) {
        tabbables[0].focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeModalStack[activeModalStack.length - 1] !== modalId) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const tabbables = getVisibleTabbableElements(panel);
        if (tabbables.length === 0) {
          event.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const currentIndex = activeEl ? tabbables.indexOf(activeEl) : -1;
        const atBoundary =
          currentIndex === -1 ||
          (!event.shiftKey && currentIndex === tabbables.length - 1) ||
          (event.shiftKey && currentIndex === 0);

        if (atBoundary) {
          event.preventDefault();
          const nextIndex = getWrappedFocusIndex(currentIndex, tabbables.length, event.shiftKey);
          if (nextIndex >= 0) {
            tabbables[nextIndex].focus({ preventScroll: true });
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown);
      const stackIdx = activeModalStack.lastIndexOf(modalId);
      if (stackIdx !== -1) {
        activeModalStack.splice(stackIdx, 1);
      }
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  const defaultBackdropLayout =
    variant === 'drawer'
      ? 'flex bg-slate-900/50 backdrop-blur-[1px]'
      : 'flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4';

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} ${defaultBackdropLayout} overscroll-contain ui-modal-backdrop ${backdropClassName ?? ''}`.trim()}
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onPointerUp={(e) => {
        if (closeOnBackdrop && pointerDownOnBackdropRef.current && e.target === e.currentTarget) {
          onCloseRef.current();
        }
        pointerDownOnBackdropRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : ariaLabel}
        tabIndex={-1}
        className={`${variant === 'drawer' ? 'ui-drawer-panel' : 'ui-modal-panel'} overscroll-contain focus:outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
