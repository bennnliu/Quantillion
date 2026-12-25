import './credits.css';

const SITE = 'snipertechnologies.com';

/** Who hosts the game. Beside a running clock it is plain text, because the link leaves the page. */
export function Credits({ link = true }: { link?: boolean }) {
  if (!link)
    return (
      <span className="q-credits">
        <span>Hosted by</span> <span>{SITE}</span>
      </span>
    );
  return (
    <a className="q-credits" href={`https://${SITE}`} target="_blank" rel="noopener">
      <span>Hosted by</span> <span className="q-credits__link">{SITE}</span>
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
