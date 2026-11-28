import { Link } from 'react-router-dom';
import ArrowLeft from 'lucide-react/dist/esm/icons/arrow-left';
import Plus from 'lucide-react/dist/esm/icons/plus';
import MoreVertical from 'lucide-react/dist/esm/icons/more-vertical';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher';
import logo from '../assets/neuropocket-logo.png';

interface ProjectHeaderProps {
  title: string;
  backTo?: string;
  backToExternal?: boolean;
  action?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  customContent?: React.ReactNode;
}

export function ProjectHeader({ title, backTo, backToExternal, action, secondaryAction, customContent }: ProjectHeaderProps) {
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const { t } = useTranslation();
  const hasMultipleActions = action && secondaryAction;

  // The tab title is the first thing a screen reader says on a new page.
  useEffect(() => {
    document.title = title && title !== 'NeuroPocket' ? `${title} · NeuroPocket` : 'NeuroPocket';
  }, [title]);

  const handleActionClick = (callback: () => void) => {
    setShowMobileMenu(false);
    callback();
  };

  return (
    <div className="bg-white shadow-sm sticky top-0 z-10">
      <div className="max-w-6xl mx-auto">
        <div className="px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center min-w-0">
              {backTo && (
                backToExternal ? (
                  <a
                    href={backTo}
                    className="me-4 p-2 text-gray-600 hover:text-gray-900 -ms-2"
                    aria-label={t('library.back')}
                  >
                    <ArrowLeft size={20} className="rtl:rotate-180" aria-hidden="true" />
                  </a>
                ) : (
                  <Link
                    to={backTo}
                    className="me-4 p-2 text-gray-600 hover:text-gray-900 -ms-2"
                    aria-label={t('library.back')}
                  >
                    <ArrowLeft size={20} className="rtl:rotate-180" aria-hidden="true" />
                  </Link>
                )
              )}
              <div className="flex items-center gap-3 min-w-0">
                <img src={logo} alt={t('header.logoAlt')} className="flex-shrink-0" style={{ height: '32px', width: 'auto' }} />
                <h1 className="text-xl font-bold text-gray-900 min-w-0 break-words">{title}</h1>
              </div>
            </div>

            {/* Right-side cluster: language switcher is always present, alongside any actions */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <LanguageSwitcher />

              {/* Custom Content or Desktop Actions */}
              {customContent ? (
                <div className="flex items-center gap-2">
                  {customContent}
                </div>
              ) : (
                <div className="hidden sm:flex items-center gap-2">
                  {action && (
                    <button
                      onClick={action.onClick}
                      className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary-dark transition-colors text-base whitespace-nowrap"
                    >
                      <Plus size={18} className="flex-shrink-0" />
                      {action.label}
                    </button>
                  )}
                  {secondaryAction && (
                    <button
                      onClick={secondaryAction.onClick}
                      className="flex items-center gap-2 bg-primary-dark text-white px-4 py-2 rounded-lg hover:bg-primary transition-colors text-base whitespace-nowrap"
                    >
                      {secondaryAction.label}
                    </button>
                  )}
                </div>
              )}

              {/* Mobile Menu Button - Only show if there are multiple actions */}
              {hasMultipleActions && (
                <div className="sm:hidden">
                  <button
                    onClick={() => setShowMobileMenu(!showMobileMenu)}
                    className="p-2 text-gray-600 hover:text-gray-900"
                    aria-label={t('header.moreActions')}
                    aria-expanded={showMobileMenu}
                  >
                    <MoreVertical size={20} aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Single Mobile Action - Show directly if there's only one action */}
              {!hasMultipleActions && action && (
                <div className="sm:hidden">
                  <button
                    onClick={action.onClick}
                    className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary-dark transition-colors text-base whitespace-nowrap"
                  >
                    <Plus size={18} className="flex-shrink-0" />
                    {action.label}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Menu */}
        {showMobileMenu && hasMultipleActions && (
          <div className="sm:hidden border-t border-gray-200">
            <div className="px-4 py-3 space-y-2">
              {action && (
                <button
                  onClick={() => handleActionClick(action.onClick)}
                  className="flex items-center gap-2 w-full bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary-dark transition-colors text-base"
                >
                  <Plus size={18} className="flex-shrink-0" />
                  {action.label}
                </button>
              )}
              {secondaryAction && (
                <button
                  onClick={() => handleActionClick(secondaryAction.onClick)}
                  className="flex items-center gap-2 w-full bg-primary-dark text-white px-4 py-2 rounded-lg hover:bg-primary transition-colors text-base"
                >
                  {secondaryAction.label}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}