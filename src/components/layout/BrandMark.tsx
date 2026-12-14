/** Props for {@link BrandMark}. */
export interface BrandMarkProps {
  /** Rendered width and height in CSS px. Default 22. */
  size?: number;
  className?: string;
}

/**
 * The Kestrel mark: an ascending line that ends in a dot, the same shape as the favicon. It is
 * decorative (the wordmark next to it carries the name) and takes the current text colour.
 */
export function BrandMark({ size = 22, className }: BrandMarkProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M4.5 23 12 13.5l5 5.5 9.5-11.5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="26.5" cy="7.5" r="3" fill="currentColor" />
    </svg>
  );
}
