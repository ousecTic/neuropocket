// One picture in the Bias Challenge's Data step. A real button, so it can be chosen
// with a keyboard, a switch or a screen reader, which hears the picture's description
// and whether it's selected.
interface ChallengeTileProps {
  src: string;
  description: string;
  selected: boolean;
  onToggle: () => void;
}

export function ChallengeTile({ src, description, selected, onToggle }: ChallengeTileProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={`relative aspect-square w-full rounded-lg overflow-hidden cursor-pointer border-4 transition-all motion-safe:hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary focus-visible:ring-offset-2 ${
        selected ? 'border-primary shadow-lg' : 'border-transparent hover:border-gray-300'
      }`}
    >
      <img src={src} alt={description} className="w-full h-full object-cover" />
      {selected && (
        <span className="absolute inset-0 bg-primary bg-opacity-10" aria-hidden="true">
          <span className="absolute top-1 end-1 bg-primary rounded-full p-1">
            <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
          </span>
        </span>
      )}
    </button>
  );
}
