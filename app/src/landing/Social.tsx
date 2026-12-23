import type * as React from 'react';
import { GITHUB_URL, X_URL } from '../lib/config.ts';

const X = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.36 5.77L17.75 3Zm-1.08 16.2h1.7L7.4 4.73H5.58L16.67 19.2Z" /></svg>;
const GH = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.82 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" /></svg>;

/** X and GitHub links. Shown greyed out with "coming soon" until the URLs are set (VITE_X_URL, VITE_GITHUB_URL). */
export function Social({ className = '', x, github }: { className?: string; x?: string; github?: string }) {
  const items: [string, string, () => React.ReactElement][] = [['X', x || X_URL, X], ['GitHub', github || GITHUB_URL, GH]];
  return (
    <span className={`vl-social ${className}`}>
      {items.map(([label, href, Icon]) => href
        ? <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}><Icon /></a>
        : <span key={label} className="off" aria-label={`${label} coming soon`} title={`${label} coming soon`}><Icon /></span>)}
    </span>
  );
}
