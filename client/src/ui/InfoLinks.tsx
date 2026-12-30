import { es } from './es.ts';
import { PixelIcon } from './PixelIcon.tsx';
import { PANEL_ICONS } from './pixelIcons.ts';

const LINKS = [
  // The licences of the drawings of the characters ask for attribution, which the page of credits gives.
  { href: '/creditos.html', text: es.credits, icon: null },
  { href: 'https://github.com/kfeuerschvenger', text: es.prefs.github, icon: PANEL_ICONS.github },
  { href: 'https://feuerschvenger.com/', text: es.prefs.portfolio, icon: PANEL_ICONS.globe },
] as const;

/** The links of the panel of information. Each one opens in a new tab and says so to a screen reader. */
export function InfoLinks() {
  return (
    <ul className="info-links">
      {LINKS.map(({ href, text, icon }) => (
        <li key={href}>
          <a href={href} target="_blank" rel="noopener noreferrer">
            {icon && <span className="info-icon"><PixelIcon icon={icon} scale={1} /></span>}
            {text}
            <PixelIcon icon={PANEL_ICONS.external} scale={1} />
            <span className="sr-only">{` ${es.prefs.newTab}`}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
