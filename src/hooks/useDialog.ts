import { useEffect, useId, useRef } from 'react';

// Makes a pop-up a proper dialog for keyboard and screen-reader users: it's announced
// as a dialog with its title, focus moves into it, Tab stays inside it, Esc closes it,
// and focus goes back to whatever opened it. Spread `dialogProps` on the pop-up's panel
// and put `titleId` on its heading. Only the top-most open dialog answers Esc and Tab.

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';

const openDialogs: symbol[] = [];

export function useDialog(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Remember what had focus as the dialog opens. This runs while rendering, before an
  // autoFocus field inside the dialog takes the focus.
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    openerRef.current = document.activeElement as HTMLElement | null;
  }
  wasOpen.current = open;

  useEffect(() => {
    if (!open) return undefined;
    const me = Symbol('dialog');
    openDialogs.push(me);
    const opener = openerRef.current;
    const panel = panelRef.current;
    // An autoFocus field inside keeps its focus; otherwise the first control, or the panel.
    if (panel && !panel.contains(document.activeElement)) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== me || !panel) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      const i = openDialogs.indexOf(me);
      if (i !== -1) openDialogs.splice(i, 1);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);

  const dialogProps = {
    ref: panelRef,
    role: 'dialog' as const,
    'aria-modal': true,
    'aria-labelledby': titleId,
    tabIndex: -1,
  };
  return { dialogProps, titleId };
}
