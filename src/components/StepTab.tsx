import Lock from 'lucide-react/dist/esm/icons/lock';

interface StepTabProps {
  label: string;
  active: boolean;
  /** Not available yet; `lockedHint` says what to do first. */
  locked?: boolean;
  lockedHint?: string;
  onClick: () => void;
}

// One of the "1. Data / 2. Training / 3. Model" steps at the top of a project or the
// Bias Challenge. The current step is shown by a thick underline and bold text, and a
// step that isn't available yet by a lock and a hint, so none of it depends on colour.
export function StepTab({ label, active, locked = false, lockedHint, onClick }: StepTabProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={locked}
      aria-current={active ? 'step' : undefined}
      title={locked ? lockedHint : undefined}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2 sm:px-4 py-4 border-b-4 transition-colors ${
        active
          ? 'border-primary text-primary font-bold'
          : locked
            ? 'border-transparent text-gray-500 font-medium cursor-not-allowed'
            : 'border-transparent text-gray-600 font-medium hover:text-gray-900'
      }`}
    >
      {locked && <Lock size={16} aria-hidden="true" />}
      {label}
      {locked && lockedHint && <span className="sr-only"> ({lockedHint})</span>}
    </button>
  );
}
