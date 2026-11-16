import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import Globe from 'lucide-react/dist/esm/icons/globe';
import Check from 'lucide-react/dist/esm/icons/check';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES } from '../i18n';

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  // Menu position (fixed coordinates), captured from the button when the menu opens.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const currentCode = i18n.language;
  const current =
    SUPPORTED_LANGUAGES.find((l) => l.code === currentCode) ?? SUPPORTED_LANGUAGES[0];

  const MENU_WIDTH = 176; // matches w-44 (11rem)

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      // Anchor the menu to the button's start edge per reading direction (in RTL the header
      // flips, so the switcher sits on the left), then clamp it inside the viewport. Using
      // left coordinates keeps the same origin as getBoundingClientRect (no scrollbar-side
      // ambiguity in RTL).
      const isRTL = document.documentElement.dir === 'rtl';
      const desired = isRTL ? rect.left : rect.right - MENU_WIDTH;
      const maxLeft = window.innerWidth - MENU_WIDTH - 8;
      setMenuPos({ top: rect.bottom + 8, left: Math.min(Math.max(8, desired), maxLeft) });
    }
    setIsOpen(true);
  };

  // Close when clicking outside both the trigger and the (portaled) menu.
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !buttonRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    // The menu is positioned at open time; scrolling/resizing would make it drift, so close it.
    const handleReposition = () => setIsOpen(false);
    // Scrolling the (scrollable) menu list itself must not close it.
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      handleReposition();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScroll, true);
    // Keyboard: the menu sits at the end of the page, so move focus into it.
    const chosen = menuRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    (chosen ?? menuRef.current?.querySelector<HTMLButtonElement>('button'))?.focus();
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isOpen]);

  const closeMenu = () => {
    setIsOpen(false);
    buttonRef.current?.focus();
  };

  const handleSelect = (code: string) => {
    i18n.changeLanguage(code);
    closeMenu();
  };

  // Up and down arrows move through the languages; Esc or Tab closes the menu.
  const handleMenuKey = (event: KeyboardEvent) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeMenu();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors"
        aria-label={t('languageSwitcher.label')}
        aria-expanded={isOpen}
      >
        <Globe size={18} className="flex-shrink-0" aria-hidden="true" />
        <span className="text-sm font-medium hidden sm:inline">{current.label}</span>
      </button>

      {isOpen &&
        createPortal(
          <ul
            ref={menuRef}
            aria-label={t('languageSwitcher.label')}
            onKeyDown={handleMenuKey}
            style={{ position: 'fixed', top: menuPos.top, left: menuPos.left }}
            className="w-44 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-[60] max-h-80 overflow-y-auto"
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <li key={lang.code}>
                <button
                  type="button"
                  lang={lang.code}
                  aria-current={lang.code === currentCode ? 'true' : undefined}
                  onClick={() => handleSelect(lang.code)}
                  className={`w-full flex items-center justify-between gap-2 px-4 py-2 text-sm text-start hover:bg-gray-50 transition-colors ${
                    lang.code === currentCode ? 'text-primary font-medium' : 'text-gray-700'
                  }`}
                >
                  <span>{lang.label}</span>
                  {lang.code === currentCode && <Check size={16} className="flex-shrink-0" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}
