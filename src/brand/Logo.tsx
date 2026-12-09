/**
 * HD2Lab brand assets.
 *
 * HD2LabMark reproduces the official HD2Lab mark exactly as published in
 * HyangDan2/HyangDan2.github.io `assets/favicon.svg`
 * (commit 9ae4fd942b54000d1a978d208b5abe973d32fbbe): two offset, skewed
 * parallelograms. HD2LabWordmark renders the HD²LAB name with the site's
 * typographic treatment (heavy weight, tight tracking, superscript 2).
 *
 * Rúna's own mark is new work allowed by WO-BNA-01-A §13. It keeps the
 * HD2Lab geometry (hard-edged parallelograms, no gradients) and adds a
 * rune stroke (Raidō) inside a hexagonal dimension frame.
 */

type MarkProps = {
  size?: number;
  className?: string;
  title?: string;
};

export function HD2LabMark({ size = 24, className, title }: MarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title ?? 'HD2Lab'}
      focusable="false"
    >
      <rect width="64" height="64" rx="12" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      <path d="M15 20L35 10V43L15 53ZM29 24L49 14V47L29 57Z" fill="none" stroke="currentColor" strokeWidth="4" />
    </svg>
  );
}

export function RunaMark({ size = 24, className, title }: MarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title ?? 'Rúna'}
      focusable="false"
    >
      <path
        d="M32 4.5 54 17.25v29.5L32 59.5 10 46.75v-29.5Z"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="2.4"
      />
      <path
        d="M24.5 45.5V18.5h11.2l6.3 6.3v6.4l-6.3 6.3H24.5M36.4 37.5l7.6 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function HD2LabWordmark({ className }: { className?: string }) {
  return (
    <span className={className} aria-label="HD2Lab">
      HD<sup>2</sup>LAB
    </span>
  );
}

export function RunaLogo({
  size = 28,
  showBrand = true,
  productName = 'Rúna',
  className,
}: {
  size?: number;
  showBrand?: boolean;
  productName?: string;
  className?: string;
}) {
  return (
    <span className={`runa-logo ${className ?? ''}`}>
      <RunaMark size={size} />
      <span className="runa-logo-text">
        <strong>{productName}</strong>
        {showBrand ? (
          <span className="runa-logo-brand">
            HD<sup>2</sup>LAB
          </span>
        ) : null}
      </span>
    </span>
  );
}
