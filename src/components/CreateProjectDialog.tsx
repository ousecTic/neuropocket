import React, { useState } from 'react';
import Plus from 'lucide-react/dist/esm/icons/plus';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../store/useProjectStore';
import { useDialog } from '../hooks/useDialog';

const MAX_PROJECT_NAME_LENGTH = 50;

interface CreateProjectDialogProps {
  variant?: 'default' | 'full-width';
  onClose?: () => void;
}

export function CreateProjectDialog({ variant = 'default', onClose }: CreateProjectDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const createProject = useProjectStore(state => state.createProject);

  const closeDialog = () => {
    if (onClose) onClose();
    else setIsOpen(false);
    setError(null);
  };
  const { dialogProps, titleId } = useDialog(isOpen || !!onClose, closeDialog);
  const errorId = `${titleId}-error`;

  const handleSubmit = async () => {
    if (!projectName.trim()) return;
    
    const result = await createProject(projectName.trim());
    if (result.success && result.projectId) {
      setProjectName('');
      setError(null);
      setIsOpen(false);
      onClose?.();
      // Navigate to the new project
      navigate(`/project/${result.projectId}`);
    } else {
      setError(result.error || t('createProject.error'));
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  // The button stays on the page while its dialog is open, so focus can go back to it.
  const openButton = onClose ? null : (
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
          setError(null);
        }}
        className={`
          flex items-center justify-center gap-2 bg-primary text-white 
          hover:bg-primary-dark transition-colors
          ${variant === 'full-width' 
            ? 'w-full py-4 text-lg rounded-lg' 
            : 'px-6 py-3 rounded-lg text-base'
          }
        `}
      >
        <Plus size={variant === 'full-width' ? 24 : 20} aria-hidden="true" />
        {t('createProject.button')}
      </button>
  );

  const dialog = (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50">
      <div {...dialogProps} className="bg-white rounded-lg p-6 w-full max-w-md fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-h-[90vh] overflow-y-auto">
        <h2 id={titleId} className="text-xl font-semibold mb-4">{t('createProject.dialogTitle')}</h2>
        <form onSubmit={(e) => e.preventDefault()}>
          <div className="relative">
            <input
              type="text"
              value={projectName}
              onChange={(e) => {
                const newValue = e.target.value;
                if (newValue.length <= MAX_PROJECT_NAME_LENGTH) {
                  setProjectName(newValue);
                  setError(null);
                }
              }}
              onKeyPress={handleKeyPress}
              placeholder={t('createProject.placeholder')}
              aria-labelledby={titleId}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className={`w-full px-3 py-2 border rounded-lg mb-1 ${
                error ? 'border-red-500' : ''
              }`}
              maxLength={MAX_PROJECT_NAME_LENGTH}
              autoFocus
            />
            <div className="text-end text-sm text-gray-500 mb-2">
              {projectName.length}/{MAX_PROJECT_NAME_LENGTH}
            </div>
          </div>
          {error && (
            <p id={errorId} role="alert" className="text-red-600 text-sm mb-4">{error}</p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeDialog}
              className="px-4 py-2 text-gray-600 hover:text-gray-800"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark"
              disabled={!projectName.trim()}
            >
              {t('common.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return (
    <>
      {openButton}
      {(onClose || isOpen) && dialog}
    </>
  );
}