import AlertTriangle from 'lucide-react/dist/esm/icons/alert-triangle';
import { useDialog } from '../hooks/useDialog';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'danger' | 'warning' | 'info';
}

// Asks before something that can't be undone, such as deleting a project. Focus starts
// on Cancel, so a stray Enter or tap never deletes anything; Esc cancels too.
export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
  variant = 'danger'
}: ConfirmDialogProps) {
  const { dialogProps, titleId } = useDialog(isOpen, onCancel);
  if (!isOpen) return null;

  const variantStyles = {
    danger: {
      icon: 'text-red-600',
      confirmButton: 'bg-red-600 hover:bg-red-700 text-white',
      iconBg: 'bg-red-100'
    },
    warning: {
      icon: 'text-yellow-600',
      confirmButton: 'bg-yellow-600 hover:bg-yellow-700 text-white',
      iconBg: 'bg-yellow-100'
    },
    info: {
      icon: 'text-primary',
      confirmButton: 'bg-primary hover:bg-primary-dark text-white',
      iconBg: 'bg-primary/20'
    }
  };

  const styles = variantStyles[variant];
  const messageId = `${titleId}-message`;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50" onClick={onCancel}>
      <div
        {...dialogProps}
        aria-describedby={messageId}
        className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <div className={`flex-shrink-0 w-12 h-12 rounded-full ${styles.iconBg} flex items-center justify-center`} aria-hidden="true">
            <AlertTriangle size={24} className={styles.icon} />
          </div>
          <div className="flex-1">
            <h2 id={titleId} className="text-lg font-semibold text-gray-900 mb-2">
              {title}
            </h2>
            <p id={messageId} className="text-gray-600 mb-6">
              {message}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-gray-700 hover:text-gray-900 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                autoFocus
              >
                {cancelText}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={`px-4 py-2 rounded-lg transition-colors ${styles.confirmButton}`}
              >
                {confirmText}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
