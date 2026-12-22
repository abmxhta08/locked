/** Platebar mark: a plate on a bar (food + lifting). Uses currentColor so it follows the text color. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="80 140 352 232" className={className} aria-hidden="true">
      <rect x="92" y="240" width="328" height="32" rx="16" fill="currentColor" />
      <rect x="118" y="218" width="22" height="76" rx="8" fill="currentColor" />
      <rect x="372" y="218" width="22" height="76" rx="8" fill="currentColor" />
      <circle cx="256" cy="256" r="104" fill="currentColor" />
      <circle cx="256" cy="256" r="74" fill="none" stroke="var(--color-accent)" strokeWidth="10" />
      <circle cx="256" cy="256" r="20" fill="var(--color-accent)" />
    </svg>
  );
}
