import type { ReactNode } from 'react';

/**
 * LIVIT logo placeholder (E01-REQ-13): no logo asset exists in the tree, so
 * this inline SVG stands in — the real LIVIT asset can replace it before the
 * event. Shows wherever a question has no photo.
 */
export function LivitLogo(): ReactNode {
  return (
    <svg viewBox="0 0 96 96" role="img" aria-label="LIVIT" className="livit-logo">
      <rect x="2" y="2" width="92" height="92" rx="20" fill="var(--surface-raised)" />
      <circle cx="76" cy="22" r="7" fill="var(--magenta)" />
      <text
        x="48"
        y="60"
        textAnchor="middle"
        fill="var(--ink)"
        fontSize="24"
        fontWeight="800"
        letterSpacing="2"
        fontFamily="system-ui, sans-serif"
      >
        LIVIT
      </text>
    </svg>
  );
}
