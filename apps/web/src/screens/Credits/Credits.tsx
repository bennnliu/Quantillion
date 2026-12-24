import './credits.css';

const SITE = 'snipertechnologies.com';
/** Where the address may break if a reader's own lettering leaves no room for it. */
const [HEAD, TAIL] = ['sniper', 'technologies.com'];

/** Who hosts the game. Never beside a running clock: the link leaves the page. `brief` leaves out the address. */
export function Credits({ brief = false }: { brief?: boolean }) {
  return (
    <a className="q-credits" href={`https://${SITE}`} target="_blank" rel="noopener">
      <span className={brief ? 'q-credits__link' : undefined}>Hosted by Sniper</span>{' '}
      {brief ? null : (
        <span className="q-credits__link">
          {HEAD}
          <wbr />
          {TAIL}
        </span>
      )}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
