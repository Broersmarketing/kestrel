# Kestrel

An open-source market-analysis workspace: interactive price chart, watchlists, indicators, drawing tools, symbol details, saved chart layouts and paper trading.

> **Prices are real; real-time only while a stream is connected.** Binance spot pairs (`BTCUSDT`, …) and crypto perpetual futures (`BTC-PERP`, …) come from Binance over its WebSocket streams, one for spot and one for futures: while a stream is connected its prices update as trades happen and the app labels them "Binance Spot · real-time" or "Binance · real-time". Whenever a stream is not connected the app fetches its prices every 3 seconds instead and the label changes to "… · 3 s refresh". Nothing is generated locally: if Binance cannot be reached the app says so and shows no numbers rather than invented ones. Paper trading uses pretend money. Not for trading decisions.

Kestrel is an original app. It has no chart or UI library underneath: the chart is a custom canvas renderer and the components are its own.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit and component tests (Vitest); no network needed
npm run typecheck
npm run build      # production build in dist/
npm run preview    # serves dist/
```

Requires Node 20 or newer and an internet connection for market data. Accounts work on the dev and preview servers without a database: they are kept in `.tmp/dev-accounts.json` (not in git; delete the file to start over). No email leaves the computer there: a confirmation or password reset link is printed in the terminal that runs the server and kept in `.tmp/dev-mail.json`. Open `/?gallery` on the dev server to see every UI-kit component in isolation (the values there are demo values).

## Online

Kestrel is hosted on Vercel at https://kestrel-sigma-rosy.vercel.app (project `kestrel`, Hobby plan). The project is connected to this GitHub repository: every push to `main` deploys to that address, and other branches get preview deployments behind Vercel's login. Vercel runs `npm ci` and `npm run build` and serves `dist/`. To deploy from this machine without pushing, run `npx vercel deploy --prod`.

Accounts need a database: an Upstash Redis store from the Vercel Marketplace, connected to the project so that `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) are set for Production and Preview. Without them the site still works: `/api/account/*` answers 503 "not-configured", the sign-up and log-in offers disappear and everyone uses Kestrel as a visitor. Confirming an email address and resetting a forgotten password need to send email: `RESEND_API_KEY` (from Resend) and `EMAIL_FROM` (the sender, such as `Kestrel <no-reply@example.com>`, on a domain verified at Resend). Without both, the site does not ask for addresses to be confirmed, offers no "Forgot your password?" and says a forgotten password cannot be reset. See "Accounts".

## What it does

- **Home page and accounts**: `/` welcomes a visitor with a full-width chart of real prices, a ticker tape of live quotes, a chart whose type and timeframe can be changed on the spot, and the look controls to try; it offers an account or the charts without one. Someone signed in gets a personal start page (greeting, the chart they left off at, their watchlist with prices and sparklines, the paper account). Signing up asks for a name, an email address and a password, then three questions: look, markets and starting chart. An account is optional; see "Accounts".
- **Chart**: candles, hollow candles, OHLC bars, line and area; volume; intervals from 1 minute to 1 week; range presets (1D to All); wheel, drag, pinch and keyboard zoom/pan; crosshair with a per-bar legend; older bars load as you scroll back.
- **Indicators**: SMA, EMA, WMA, Bollinger Bands, VWAP as overlays; RSI, MACD, Stochastic and ATR in their own panes. Each has editable parameters and colours.
- **Drawing tools**: 88 tools in six groups: lines, channels and pitchforks; Fibonacci and Gann; chart patterns, Elliott waves and cycles; forecasting, volume profiles and measurers; brushes, arrows and shapes; text, notes, tables, pictures and posts. The rail also has a measure tool, a zoom-to-range tool, "stay in drawing mode" and "lock all drawings". Drawings are anchored to time and price, kept per symbol, and support magnet snapping, restyling, locking and undo/redo. They can be placed with the keyboard alone. Pictures are scaled down and kept in this browser (about 900 kB in total); the post tool reads what a post says from X's public embed service, sending only the post's link.
- **Watchlists**: several named lists, searchable add-symbol flow, reorder, sort, sparklines of the last 24 hours and prices streamed in real time while a stream is connected, otherwise refreshed every few seconds.
- **Binance spot**: every coin Binance trades against USDT, over 400 pairs (`BTCUSDT`, `ETHUSDT`, `PEPEUSDT`, …), streamed in real time, with full chart history. They are listed under Crypto in the symbol search, the major coins first.
- **Source logos**: a small Binance logo after every ticker (watchlist, search, top bar, chart legend, details, trading tables, alerts) shows where its prices come from; hover it for the market's name.
- **Crypto perpetuals**: every USDT-margined perpetual future Binance lists, over 500 of them (`BTC-PERP`, `ETH-PERP`, `SOL-PERP`, `HYPE-PERP`, `1000PEPE-PERP`, `KAS-PERP`, …), streamed in real time, with full chart history. The details panel shows mark price, index price, premium, funding rate and a strip of the last week's funding payments (with the average and its annualised rate), plus market activity: 24-hour turnover and trade count, open interest in USDT and in coins with its 24-hour change, taker buy ÷ sell volume, and the long/short split of all accounts and of the top traders. They have their own filter in the symbol search (the thirty most traded first, then the rest alphabetically) and a "Perps" watchlist seeded with those thirty.
- **Symbol details**: last price, daily change, day and 52-week ranges, volume, performance and volatility.
- **Saved layouts**: named snapshots of symbol, interval, chart type, indicators and drawings.
- **Paper trading**: market, limit and stop orders, positions, working orders, fill history and an account summary. Positions and working orders are drawn on the chart.
- **Responsive**: desktop (chart, sidebar, trading dock), tablet (sidebar in a drawer) and phone (one view at a time with bottom navigation). Dark and light themes and a colour-blind-safe up/down palette.

Watchlists, layouts, drawings, alerts and the paper account are kept in `localStorage` under `kestrel:*` keys. *Settings → Reset all data* clears them. Only an account's name, email address and preferences are stored on the server.

## Source map

| Path | Contents |
| --- | --- |
| `src/types.ts` | Shared market types (symbols, candles, quotes, intervals, range presets) |
| `src/data/` | The market-data layer: Binance requests and streams, parsing, caches and polling. Everything else imports only `src/data/index.ts`; `testing/` holds the fake source the tests use |
| `src/indicators/` | Indicator registry and calculations (pure functions) |
| `src/chart/` | Canvas chart engine (`createChart`), framework-free; `drawings/` is the drawing layer |
| `src/store/` | Zustand stores (watchlists, chart, layouts, trading, UI), persistence, the quotes ticker, and the pure paper-trading engine in `trading/` |
| `src/ui/` | UI kit: buttons, menus, dialogs, tabs, fields, toasts, icons, hooks |
| `src/components/` | Screens: `layout/` (app shell), `chart/`, `watchlist/`, `details/`, `trading/`, `search/`, `layouts/`, `settings/` |
| `src/components/pages/`, `home/`, `account/` | The pages outside the workspace: their shared frame, the two home pages, and sign-up, log-in, the questions, preferences, email confirmation, password reset and the privacy note |
| `src/app/router.tsx` | The pages' addresses (`/`, `/charts`, `/signup`, `/login`, `/welcome`, `/account`, `/forgot`, `/reset`, `/verify`, `/privacy`) on the History API; `vercel.json` rewrites them to `index.html` |
| `src/account/` | The account in the browser: preferences, the client of `/api/account`, the store of who is signed in, and applying preferences to the workspace; `testing.ts` runs the real service in tests |
| `api/` | Vercel Functions: `account.js` (accounts), with its logic and tests in `api/_lib/` |
| `src/lib/`, `src/palette.ts` | Formatting helpers, ids, series colours |
| `src/styles/tokens.css` | Design tokens. Components and the canvas chart take every colour and size from here |

## Market data

### Where it comes from

Binance is the only source. Which of its two markets serves a symbol is fixed in `src/data/universe.ts`, and the UI shows it next to the price.

**Binance** serves the crypto perpetuals, through the public market-data endpoints of its USDⓈ-M futures API: `fapi.binance.com/fapi/v1/klines`, `/premiumIndex`, `/ticker/24hr`, `/openInterest` and `/fundingRate`, and the trading statistics under `/futures/data/` (`openInterestHist`, `globalLongShortAccountRatio`, `topLongShortPositionRatio`, `takerlongshortRatio`). No account or API key is involved and nothing is ever sent to Binance except these read-only requests. The API allows cross-origin requests, so the browser calls it directly, without a proxy; this means Binance sees your IP address, as any site you visit does. Binance does not serve every country: where it is blocked, prices show an error. `VITE_BINANCE_API` can point the app at a different base URL (for example your own proxy).

**Binance Spot** serves the spot pairs, through `data-api.binance.vision/api/v3/klines`, Binance's host for public market data only. Spot candlesticks have the same shape as the futures ones, so the app handles both the same way, except that a spot page holds at most 1,000 bars. Like the futures API it allows cross-origin requests and needs no key. `VITE_BINANCE_SPOT_API` changes its base URL.

**The lists of Binance markets** are fixed when the app is built, so saved watchlists and layouts can always be checked against them. The thirty most traded perpetuals are written out by hand in `src/data/universe.ts`; every other perpetual comes from `src/data/binancePerps.generated.ts` and every spot pair from `src/data/binanceSpot.generated.ts`. `npm run update:binance` regenerates both from Binance's exchange information (markets, tick and lot sizes) and the coin names Binance shows on its website. Run it now and then to pick up new listings; a market Binance has since delisted shows an error instead of prices. Left out: contracts on an index rather than a coin (such as `BTCDOMUSDT`), perpetuals on stocks and commodities, tokenized stocks on spot (Binance names them "… (bStocks)"), and markets whose ticker is not written in Latin letters and digits. Coins Binance publishes no name for are named by their ticker. `npm run update:binance` also runs `npm run update:coins`, which records where Binance's image server (`bin.bnbstatic.com`) keeps each coin's logo in `src/data/coinLogos.generated.ts`; the round symbol icons (symbol search, watchlist, chart legend) load those logos from there (without sending a referrer) and show a coin's first letter when it has none, about a quarter of the perpetual-only coins.

### How it is kept fresh

Only what is on screen is requested, and only while the tab is visible:

| Data | Stream connected | Stream not connected |
| --- | --- | --- |
| Quotes | pushed as trades happen, up to four times a second per visible contract (about every two seconds for spot) | one small request per visible pair or contract, every 3 seconds |
| Sparklines | the last 24 hours, about once a minute, ending at the streamed price | the last 24 hours, about once a minute |
| Chart bars | history loaded 1,000 bars (spot) or 1,500 bars (perpetuals) at a time as you scroll back; the forming bar pushed as it changes, cross-checked by a request once a minute | newest bars every 5 seconds |
| Statistics of the charted symbol | one request for a year of daily bars, every 60 seconds | the same |
| Mark price, index price, funding | pushed every second for the charted contract | every 5 seconds for the charted contract |
| Market activity of the charted contract | 24-hour turnover and open interest every 10 seconds; long/short splits every minute; open-interest history, taker volume and funding history every 5 minutes | the same |

**The Binance streams.** The app opens one WebSocket per Binance market, and only while that market is on screen: `wss://fstream.binance.com/market/stream` for the perpetuals and `wss://data-stream.binance.vision/stream` for the spot pairs. Each subscribes only to what is shown: the daily candlestick of each visible pair or contract (its quote), the candlestick of the charted interval, and for a perpetual the mark price of the charted contract. It unsubscribes what leaves the screen, and closes the socket when nothing of its market is shown or the tab has been in the background for 15 seconds.

The app calls a Binance market's prices real-time only while that market's connection is open and a message arrived in the last five seconds. The two connections are independent: spot can be live while futures is not, and each label says so. In every other case (the stream cannot be opened, it drops, it goes quiet, the network blocks WebSockets) the requests in the last column take over within about three seconds, the labels change to "3 s refresh", and the app keeps trying to reconnect, waiting from one second up to thirty between attempts. Chart history, the previous day's close and the statistics always come from requests; the stream only keeps the newest figures moving. The streams' hosts can be changed with the `VITE_BINANCE_WS` (futures) and `VITE_BINANCE_SPOT_WS` (spot) build variables.

Without the stream, a watchlist showing thirty perpetuals makes about ten small requests a second, roughly a quarter of what Binance allows one address per minute; with it, about one request every five seconds. The market activity of the charted contract adds about one request every four seconds either way.

When a request fails the app backs off (for at least 30 seconds if Binance says it is rate limiting), keeps the last numbers it received, and shows "Prices are not updating" with the time of the last update; if only one market is failing, the notice names it. On a first load with no connection the chart shows an error with a Retry button and prices stay blank.

### Limits of this source

- **Real-time only while a stream is connected.** Otherwise prices are up to a few seconds old; the label always says which. Even when streamed, the screen updates at most four times a second, so it is not a tick-by-tick feed.
- **No bid and ask.** Only the last traded price is available, so the app shows one price and paper orders fill at it.
- **No market capitalisation.**
- **USDT is not the dollar.** Binance spot pairs are priced in USDT, a dollar-pegged stablecoin, so they can differ slightly from the same coin priced in US dollars. Their day runs from midnight to midnight UTC.
- **A perpetual is not the coin.** `BTC-PERP` follows Binance's BTCUSDT contract, which trades slightly above or below spot; the "Premium to index" figure shows by how much. Its day runs from midnight to midnight UTC ("previous close" is the price at the last UTC midnight), its volume is counted in coins, and its history starts at the contract's listing on Binance.
- **A fixed list of markets.** The thirty main perpetuals are defined in `src/data/universe.ts`; every other market comes from the generated lists described above, so a new listing appears after `npm run update:binance`.

### Using a different source

The app reads market data only through `src/data/index.ts`. `binance.ts` is a pure module for request paths and parsing; `transport.ts` routes a request to its market, and `quotes.ts`, `series.ts` and `stats.ts` ask for the instrument's market. To add a provider, follow that pattern and describe it in `src/data/sources.ts` so the label stays true: `'polled'` for current data fetched at intervals, and `'live'` only for a streaming real-time feed, and only while it is connected and delivering (see how `sources.ts` switches each description with `isStreamLive(source)` from `stream.ts`).

## Accounts

An account is optional and keeps three things: the look (theme and up/down colours), the markets someone follows and their starting chart (symbol, timeframe, chart type). Watchlists, drawings, layouts, alerts and paper trades stay in the browser they were made in.

- **Where the preferences go.** The look is applied whenever a profile arrives and saved as it changes. The starting chart and a "My markets" watchlist (a few symbols of each chosen market) are applied when the questions or the preferences page are saved, and the first time an account is used in a browser; after that the chart someone moved to is left alone.
- **Service.** `api/account.js` is one Vercel Function behind the rewrite `/api/account/*`: `signup`, `login`, `logout`, `me`, `profile`, `password`, `delete`, `forgot`, `reset`, `verify` and `verify-link`. Its logic is in `api/_lib/account/` and talks to Upstash Redis over REST, without a client library. Keys are prefixed `kestrel:<environment>:`, so Preview and Production do not share accounts.
- **Passwords and sessions.** Passwords are hashed with scrypt (N=2^17, a salt per password). Logging in sets one cookie, `kestrel_session` (HttpOnly, SameSite=Lax, Secure, 30 days, renewed while in use); the database holds only a SHA-256 of its random token. Requests that change something must be JSON from the site's own origin. Sign-up and log-in attempts are limited per IP address and per email address, and a wrong email address and a wrong password give the same answer.
- **Password reset.** On a site with `RESEND_API_KEY` and `EMAIL_FROM`, `/forgot` emails a link to `/reset#token=...` (`api/_lib/account/mail.js`, Resend's HTTP API). The token sits after the `#`, which browsers do not send to servers, so it stays out of request logs; the database holds only its SHA-256. A link works once, for one hour, and asking again cancels the one before; at most three are sent to an address per hour. Choosing a new password ends every session of the account. The answer to `/forgot` is the same whether or not the address has an account, and the message carries nothing the account holder typed. The link points at `APP_ORIGIN` when set, otherwise at the project's production address.
- **Email confirmation.** On a site that can send email, signing up emails a link to `/verify#token=...`; opening it confirms the address, also from a browser that is not signed in. The link works once, for 24 hours; the start page and the account page ask for it until then and can send a new one (at most three an hour), which cancels the one before. An unconfirmed account works like any other: confirming is asked for, not demanded. A password reset confirms the address too, since its link arrived there. Accounts made before this existed count as unconfirmed.
- **Locally.** `npm run dev` and `npm run preview` mount the same service on a file-backed store (`.tmp/dev-accounts.json`) with cheap password hashing and a mailer that sends nothing; never use that file's hashes as real ones.
- **Privacy note.** `/privacy` says what is stored and who else sees a request. Questions go to the address in `CONTACT_EMAIL` in `src/components/account/PrivacyPage.tsx`. The note states facts about the code; it is not legal advice.

## Paper-trading rules

Market orders fill at the last price received (current while the symbol's stream is connected, otherwise a few seconds old). Limit and stop orders rest until a received price reaches them, so a level that is touched briefly between two updates, or while the tab is hidden, can be missed. Orders stay working until cancelled. Positions net per symbol and can be short. There is no spread, no fees and no leverage: an order that would push exposure past the account's buying power is rejected. Prices in USDT are counted as US dollars, one to one. Perpetuals are paper-traded like any other symbol: no leverage, no funding payments, no liquidation, so results on a real futures account would differ. The panel's info button lists the full rules.

## Keyboard shortcuts

Press `?` in the app for the full list.

| Keys | Action |
| --- | --- |
| `/` or `Ctrl/⌘+K`, or just start typing | Search symbols |
| `Ctrl/⌘+S` | Save the chart layout |
| `Alt+W`, `Alt+P` | Toggle the sidebar, the trading panel |
| `←` `→` (Shift for 10 bars), `+` `-`, `Home` `End`, `0` | Move the crosshair, zoom, jump, reset (chart focused) |
| `Alt+T` `Y` `H` `V` `C` `R` `F` | Trend line, ray, horizontal level, vertical line, cross line, rectangle, Fibonacci |
| Arrow keys, then `Enter` | Place a drawing point at the crosshair |
| `Delete`, `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z` | Delete the selected drawing, undo, redo |

## Known limitations

- Market data depends on Binance being reachable from your network; see "Limits of this source".
- Prices are real-time only while their stream is connected (the label says so); otherwise they are polled. Paper trading perpetuals ignores leverage, funding and liquidation.
- An account carries only the look, the markets and the starting chart to another browser: watchlists, layouts, drawings, alerts and the paper account live in one browser.
- An email address can be confirmed and a password reset only on a site that is set up to send email. Confirming is not required to use an account.
- Working orders are matched against the prices the app receives, and only while the tab is visible.
- Two tabs open at once do not sync; the last one to write wins.
- Watchlist rows reorder by keyboard and menu, not by drag and drop.
- Not yet tested in Safari or with a screen reader.
