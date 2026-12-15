export default function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        viewBox="0 0 24 24"
        className="h-6 w-6 shrink-0 text-pine"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="4"
          y="3"
          width="16"
          height="18"
          rx="2.5"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <rect x="4" y="3" width="3.5" height="18" rx="1" fill="currentColor" />
        <line
          x1="10.5"
          y1="8.5"
          x2="17"
          y2="8.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <line
          x1="10.5"
          y1="12"
          x2="17"
          y2="12"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <line
          x1="10.5"
          y1="15.5"
          x2="14.5"
          y2="15.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-sans text-base font-medium leading-none tracking-normal text-ink">
        SaringRiset AI
      </span>
    </span>
  );
}
