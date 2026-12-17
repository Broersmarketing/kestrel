import { useAccountStore } from '../../account';
import { Link } from '../../app/router';
import { PageShell } from '../pages/PageShell';
import './account.css';

/**
 * Where questions about personal data on this site go: the address of whoever runs it. Shown at
 * the end of the privacy note; left out while empty.
 */
const CONTACT_EMAIL = 'robin@broersmarketing.com';

/**
 * The privacy note ('/privacy'): what an account stores, where, for how long, and how to remove
 * it. It describes what the code does (api/_lib/account/service.js and mail.js); change them
 * together. What it says about email follows whether this site can send any.
 */
export function PrivacyPage() {
  // Whether this site can send email decides what the note has to say about it.
  const canReset = useAccountStore((state) => state.canReset);
  const canVerify = useAccountStore((state) => state.canVerify);
  return (
    <PageShell title="Privacy" width="medium">
      <article className="k-prose">
        <h1>Privacy</h1>
        <p className="k-page__lede">What Kestrel knows about you, where it keeps it, and how you remove it. Without an account, it keeps nothing about you on its server.</p>

        <h2>What an account stores</h2>
        <ul>
          <li>Your name and your email address.</li>
          <li>Your password, scrambled one-way (scrypt), so that nobody can read it back, including whoever runs this site.</li>
          <li>Your preferences: theme, colours for up and down, the markets you follow and your starting chart.</li>
          <li>The date you signed up and the date you last changed something{canVerify ? ', and the date you confirmed your email address' : ''}.</li>
        </ul>
        {canVerify ? (
          <p>
            Kestrel emails you for two reasons only. When you sign up, it sends a link to confirm that the address is yours; it works once, for 24 hours, and you can ask for another under your
            name. When you ask to reset a forgotten password, it sends a link to choose a new one; that link works once, for one hour. Kestrel keeps only a scrambled copy of a link’s code until it
            is used or runs out. An account works before its address is confirmed.
          </p>
        ) : canReset ? (
          <p>
            Kestrel emails you for one reason only: when you ask to reset a forgotten password, it sends a link to choose a new one. The link works once, for one hour, and Kestrel keeps only a
            scrambled copy of its code until then. Your address is not checked when you sign up, so a mistyped one cannot receive that link.
          </p>
        ) : (
          <p>Kestrel never sends you email. Your address is your login name and nothing else, and it is not checked: a forgotten password therefore cannot be reset.</p>
        )}

        <h2>Staying logged in</h2>
        <p>
          Logging in sets one cookie, <code>kestrel_session</code>. It holds a random code that tells Kestrel which account your browser is logged in to, and it lasts until you log out or have not
          visited for 30 days. Kestrel uses no other cookies: nothing for advertising, nothing to follow you around.
        </p>

        <h2>Guarding against password guessing</h2>
        <p>
          Sign-up and log-in attempts are counted per internet address (IP) and per email address, to stop someone from trying passwords by the thousand. The counts are deleted automatically
          after at most an hour.
        </p>

        <h2>What stays in your browser</h2>
        <p>
          Your watchlists, drawings, saved layouts, price alerts and paper trades are kept in your browser’s own storage. They are not sent to Kestrel’s server, with or without an account, and
          “Reset all data” in the charts’ settings menu erases them.
        </p>

        <h2>Who else sees a request</h2>
        <ul>
          <li>The site runs on Vercel, and the account data is kept in an Upstash database in the United States.</li>
          {canVerify ? (
            <li>The confirmation and password reset emails are sent through Resend, which gets your email address and the message for that purpose.</li>
          ) : canReset ? (
            <li>The password reset email is sent through Resend, which gets your email address and the message for that purpose.</li>
          ) : null}
          <li>
            Price history and quotes of stocks, funds, indices and currencies are fetched from Yahoo Finance through Kestrel’s server. The real-time stream of US prices is a direct connection from your
            browser to Yahoo Finance.
          </li>
          <li>Crypto prices come straight from Binance to your browser, and the logos of coins, companies and funds from the image servers of Binance and Parqet.</li>
          <li>The post tool of the charts asks X for the text of a post when you paste its link.</li>
          <li>Each of these sees your internet address (IP) and which symbols or post you asked for, as any website you visit does. None of them gets your name or email address from Kestrel.</li>
        </ul>

        <h2>Removing your data</h2>
        <p>
          Under your name, top right, open <Link to="account">Preferences and account</Link> and choose “Delete account”. Your name, email address, preferences and every login of yours are removed at
          once.
        </p>
        {CONTACT_EMAIL ? (
          <>
            <h2>Questions</h2>
            <p>
              For questions about your data, or to have it changed or removed for you, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </>
        ) : null}
      </article>
    </PageShell>
  );
}
