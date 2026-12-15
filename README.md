# Kestrel

An open-source market-analysis workspace: interactive price chart, watchlists, indicators, drawing tools, symbol details, saved chart layouts and paper trading.

> **Prices are real; real-time only while a stream is connected, and never for exchanges outside the US.** Every US-listed stock and ETF, currency pairs, US indices and eight coins in US dollars (`BTCUSD`, …) come from Yahoo Finance: chart data is requested about every 15 seconds, and while Yahoo's price stream is connected their prices update as they trade and, once the stream has delivered a price for a symbol, its label reads "Yahoo Finance · real-time" (otherwise "· 15 s refresh"). Shares and funds on exchanges outside the US (found through the search, such as `ASML.AS`) also come from Yahoo Finance, which only has them with a delay set by each exchange, usually 15 minutes: they are always labelled "Yahoo Finance · delayed". Binance spot pairs (`BTCUSDT`, …) and crypto perpetual futures (`BTC-PERP`, …) come from Binance over its WebSocket streams, one for spot and one for futures: while a stream is connected its prices update as trades happen and the app labels them "Binance Spot · real-time" or "Binance · real-time". Whenever a stream is not connected the app fetches its prices every 3 seconds instead and the label changes to "… · 3 s refresh". Nothing is generated locally: if a source cannot be reached the app says so and shows no numbers rather than invented ones. The UI names the source wherever prices appear. Paper trading uses pretend money. Not for trading decisions.

Kestrel is an original app. It has no chart or UI library underneath: the chart is a custom canvas renderer and the components are its own.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit and component tests (Vitest); no network needed
npm run typecheck
npm run build      # production build in dist/
npm run preview    # serves dist/ with the same data proxy as the dev server
```

Requires Node 20 or newer and an internet connection for market data. Accounts work on the dev and preview servers without a database: they are kept in `.tmp/dev-accounts.json` (not in git; delete the file to start over). No email leaves the computer there: a confirmation or password reset link is printed in the terminal that runs the server and kept in `.tmp/dev-mail.json`. Open `/?gallery` on the dev server to see every UI-kit component in isolation (the values there are demo values).

## Online

Kestrel is hosted on Vercel at https://kestrel-sigma-rosy.vercel.app (project `kestrel`, Hobby plan). The project is connected to this GitHub repository: every push to `main` deploys to that address, and other branches get preview deployments behind Vercel's login. Vercel runs `npm ci` and `npm run build` and serves `dist/`, plus the Yahoo Finance proxy described under "Where it comes from". To deploy from this machine without pushing, run `npx vercel deploy --prod`.

Accounts need a database: an Upstash Redis store from the Vercel Marketplace, connected to the project so that `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) are set for Production and Preview. Without them the site still works: `/api/account/*` answers 503 "not-configured", the sign-up and log-in offers disappear and everyone uses Kestrel as a visitor. Confirming an email address and resetting a forgotten password need to send email: `RESEND_API_KEY` (from Resend) and `EMAIL_FROM` (the sender, such as `Kestrel <no-reply@example.com>`, on a domain verified at Resend). Without both, the site does not ask for addresses to be confirmed, offers no "Forgot your password?" and says a forgotten password cannot be reset. See "Accounts".

## What it does

- **Home page and accounts**: `/` welcomes a visitor with a full-width chart of real prices, a ticker tape of live quotes, a chart whose type and timeframe can be changed on the spot, and the look controls to try; it offers an account or the charts without one. Someone signed in gets a personal start page (greeting, the chart they left off at, their watchlist with prices and sparklines, the paper account). Signing up asks for a name, an email address and a password, then three questions: look, markets and starting chart. An account is optional; see "Accounts".
- **Chart**: candles, hollow candles, OHLC bars, line and area; volume; intervals from 1 minute to 1 week; range presets (1D to All); wheel, drag, pinch and keyboard zoom/pan; crosshair with a per-bar legend; older bars load as you scroll back.
- **Indicators**: SMA, EMA, WMA, Bollinger Bands, VWAP as overlays; RSI, MACD, Stochastic and ATR in their own panes. Each has editable parameters and colours.
- **Drawing tools**: 88 tools in six groups: lines, channels and pitchforks; Fibonacci and Gann; chart patterns, Elliott waves and cycles; forecasting, volume profiles and measurers; brushes, arrows and shapes; text, notes, tables, pictures and posts. The rail also has a measure tool, a zoom-to-range tool, "stay in drawing mode" and "lock all drawings". Drawings are anchored to time and price, kept per symbol, and support magnet snapping, restyling, locking and undo/redo. They can be placed with the keyboard alone. Pictures are scaled down and kept in this browser (about 900 kB in total); the post tool reads what a post says from X's public embed service, sending only the post's link.
- **Watchlists**: several named lists, searchable add-symbol flow, reorder, sort, sparklines of the latest session and prices streamed in real time while a stream is connected, otherwise refreshed every few seconds (Binance) or 15 seconds (Yahoo Finance).
- **Every US stock and ETF**: about 5,900 stocks and 5,900 ETFs listed on Nasdaq, NYSE, NYSE American, NYSE Arca, Cboe BZX and IEX, searchable by ticker or company name, with real-time prices during regular hours while Yahoo's stream is connected.
- **Exchanges outside the US**: type a ticker or a name (`ASML.AS`, `Toyota`, `Shell`) and the symbol search also asks Yahoo Finance for listings on 33 exchanges abroad (Amsterdam, Paris, Brussels, Lisbon, Dublin, Milan, Madrid, Xetra, London, Zurich, Vienna, Stockholm, Helsinki, Copenhagen, Oslo, Warsaw, Toronto, São Paulo, Mexico, Tokyo, Hong Kong, Shanghai, Shenzhen, Seoul, Taiwan, India NSE and BSE, Singapore, Australia, New Zealand, Johannesburg, Tel Aviv, Saudi Arabia). They are charted in their own currency and their own exchange's hours, delayed. Those you chart or add to a watchlist are remembered in this browser.
- **Binance spot**: every coin Binance trades against USDT, over 400 pairs (`BTCUSDT`, `ETHUSDT`, `PEPEUSDT`, …), streamed in real time, with full chart history. They are listed under Crypto in the symbol search, after the eight Yahoo Finance coins.
- **Source logos**: a small Yahoo Finance or Binance logo after every ticker (watchlist, search, top bar, chart legend, details, trading tables, alerts) shows where its prices come from; hover it for the source's name.
- **Crypto perpetuals**: every USDT-margined perpetual future Binance lists, over 500 of them (`BTC-PERP`, `ETH-PERP`, `SOL-PERP`, `HYPE-PERP`, `1000PEPE-PERP`, `KAS-PERP`, …), streamed in real time, with full chart history. The details panel shows mark price, index price, premium, funding rate and a strip of the last week's funding payments (with the average and its annualised rate), plus market activity: 24-hour turnover and trade count, open interest in USDT and in coins with its 24-hour change, taker buy ÷ sell volume, and the long/short split of all accounts and of the top traders. They have their own filter in the symbol search (the thirty most traded first, then the rest alphabetically) and a "Perps" watchlist seeded with those thirty.
- **Symbol details**: last price, daily change, day and 52-week ranges, volume, performance, volatility and whether the market is open.
- **Saved layouts**: named snapshots of symbol, interval, chart type, indicators and drawings.
- **Paper trading**: market, limit and stop orders, positions, working orders, fill history and an account summary. Positions and working orders are drawn on the chart.
- **Responsive**: desktop (chart, sidebar, trading dock), tablet (sidebar in a drawer) and phone (one view at a time with bottom navigation). Dark and light themes and a colour-blind-safe up/down palette.

Watchlists, layouts, drawings, alerts and the paper account are kept in `localStorage` under `kestrel:*` keys. *Settings → Reset all data* clears them. Only an account's name, email address and preferences are stored on the server.

## Source map

| Path | Contents |
| --- | --- |
| `src/types.ts` | Shared market types (symbols, candles, quotes, intervals, range presets) |
| `src/data/` | The market-data layer: Yahoo Finance and Binance requests and streams, parsing, caches and polling, the exchange calendar (`sessions.ts`, `exchanges.ts`) and the worldwide search (`world.ts`). Everything else imports only `src/data/index.ts`; `testing/` holds the fake sources the tests use |
| `src/indicators/` | Indicator registry and calculations (pure functions) |
| `src/chart/` | Canvas chart engine (`createChart`), framework-free; `drawings/` is the drawing layer |
| `src/store/` | Zustand stores (watchlists, chart, layouts, trading, UI), persistence, the quotes ticker, and the pure paper-trading engine in `trading/` |
| `src/ui/` | UI kit: buttons, menus, dialogs, tabs, fields, toasts, icons, hooks |
| `src/components/` | Screens: `layout/` (app shell), `chart/`, `watchlist/`, `details/`, `trading/`, `search/`, `layouts/`, `settings/` |
| `src/components/pages/`, `home/`, `account/` | The pages outside the workspace: their shared frame, the two home pages, and sign-up, log-in, the questions, preferences, email confirmation, password reset and the privacy note |
| `src/app/router.tsx` | The pages' addresses (`/`, `/charts`, `/signup`, `/login`, `/welcome`, `/account`, `/forgot`, `/reset`, `/verify`, `/privacy`) on the History API; `vercel.json` rewrites them to `index.html` |
| `src/account/` | The account in the browser: preferences, the client of `/api/account`, the store of who is signed in, and applying preferences to the workspace; `testing.ts` runs the real service in tests |
| `api/` | Vercel Functions: `yahoo.js` (the Yahoo Finance proxy) and `account.js` (accounts), with their logic and tests in `api/_lib/` |
| `src/lib/`, `src/palette.ts` | Formatting helpers, ids, series colours |
| `src/styles/tokens.css` | Design tokens. Components and the canvas chart take every colour and size from here |

## Market data

### Where it comes from

There are two sources. Which one serves a symbol is fixed in `src/data/universe.ts` (or, for a listing found abroad, by the search), and the UI shows it next to the price.

**Yahoo Finance** serves stocks, ETFs, currency pairs, indices and the eight coins quoted in US dollars, through its chart API (`query1.finance.yahoo.com/v8/finance/chart` and `/spark`), its search (`/v1/finance/search`, for listings abroad) and its price stream (`wss://streamer.finance.yahoo.com`, below). These are unofficial, undocumented services: they need no key, but Yahoo can change, limit or withdraw them at any time, and its terms of use apply. Treat the app as a personal tool, not as a data product.

**The list of US stocks and ETFs** is fixed when the app is built, like the Binance lists, so saved watchlists can always be checked against it. Two dozen well-known names are written out by hand in `src/data/universe.ts`; every other US listing comes from `src/data/usListings.generated.ts`, which `npm run update:stocks` regenerates from Nasdaq Trader's symbol directories (every security on Nasdaq, NYSE, NYSE American, NYSE Arca, Cboe BZX and IEX) and the Nasdaq screener (sector, market value and last price, to order stocks by size and choose price decimals). Left out: test issues, warrants, rights, units, preferred shares and notes. The list adds about 155 KB (gzipped) to the app.

**Listings outside the US** are not built in: there are too many. The symbol search sends what you type (two characters or more) to Yahoo Finance's search and shows matches on the exchanges listed in `src/data/exchanges.ts` under "Other exchanges · delayed". A listing you open, or that a watchlist, the chart, a saved layout, an alert or the paper account refers to, is kept in `localStorage` (`kestrel:instruments`). Those still referred to are never dropped; of the others at most 300 are kept, the least recently used dropped first. Its currency and price decimals are checked against its chart data before its bars are loaded, and until that check confirms US dollars it is view-only in paper trading. Listings on regional German floors, over-the-counter markets and exchanges not in that file are left out, because their hours and delays are not known to the app.

**Binance** serves the crypto perpetuals, through the public market-data endpoints of its USDⓈ-M futures API: `fapi.binance.com/fapi/v1/klines`, `/premiumIndex`, `/ticker/24hr`, `/openInterest` and `/fundingRate`, and the trading statistics under `/futures/data/` (`openInterestHist`, `globalLongShortAccountRatio`, `topLongShortPositionRatio`, `takerlongshortRatio`). No account or API key is involved and nothing is ever sent to Binance except these read-only requests. The API allows cross-origin requests, so the browser calls it directly, without a proxy; this means Binance sees your IP address, as any site you visit does. Binance does not serve every country: where it is blocked, perpetuals show an error and the rest of the app is unaffected. `VITE_BINANCE_API` can point the app at a different base URL (for example your own proxy).

**Binance Spot** serves the spot pairs, through `data-api.binance.vision/api/v3/klines`, Binance's host for public market data only. Spot candlesticks have the same shape as the futures ones, so the app handles both the same way, except that a spot page holds at most 1,000 bars. Like the futures API it allows cross-origin requests and needs no key. `VITE_BINANCE_SPOT_API` changes its base URL.

**The lists of Binance markets** are fixed when the app is built, so saved watchlists and layouts can always be checked against them. The thirty most traded perpetuals are written out by hand in `src/data/universe.ts`; every other perpetual comes from `src/data/binancePerps.generated.ts` and every spot pair from `src/data/binanceSpot.generated.ts`. `npm run update:binance` regenerates both from Binance's exchange information (markets, tick and lot sizes) and the coin names Binance shows on its website. Run it now and then to pick up new listings; a market Binance has since delisted shows an error instead of prices. Left out: contracts on an index rather than a coin (such as `BTCDOMUSDT`), perpetuals on stocks and commodities, tokenized stocks on spot (Binance names them "… (bStocks)"), and markets whose ticker is not written in Latin letters and digits. Coins Binance publishes no name for are named by their ticker. `npm run update:binance` also runs `npm run update:coins`, which records where Binance's image server (`bin.bnbstatic.com`) keeps each coin's logo in `src/data/coinLogos.generated.ts`; the round symbol icons (symbol search, watchlist, chart legend) load those logos from there (without sending a referrer) and show a coin's first letter when it has none, about a quarter of the perpetual-only coins.

**Company and fund logos** come from Parqet's free logo service, `https://assets.parqet.com/logos/symbol/<Yahoo ticker>` (`src/data/logos.ts`). It needs no key and covers US and foreign listings (`AAPL`, `BRK-B`, `ASML.AS`, `7203.T`); a ticker it has no logo for answers 404 and keeps its letter. The browser asks it directly, without a referrer, so Parqet sees your IP address and the tickers whose logos are on screen. Currency pairs and indices have no logo.

Yahoo, unlike Binance, sends no CORS headers, so a browser cannot call it directly. The app requests `/api/yahoo/...` on its own origin and a proxy forwards that to Yahoo:

- `npm run dev` and `npm run preview` include the proxy (see `vite.config.ts`). It strips browser headers and cookies and sends a plain user agent, which is what Yahoo accepts.
- On Vercel, the Vercel Function `api/yahoo.js` is the proxy: `vercel.json` rewrites every `/api/yahoo/*` path to it. It does what the dev proxy does, but because it is public it forwards only GET requests for the three endpoints the app uses (`/v8/finance/chart/<symbol>`, `/v8/finance/spark`, `/v1/finance/search`), answers 404 to anything else, and never caches. Its logic and tests are in `api/_lib/` (files under `api/` that start with `_` are not deployed as functions). It is plain JavaScript, because Vercel would compile a TypeScript function with this project's TypeScript 7.
- **Any other static host of `dist/` has no proxy: everything from Yahoo Finance will show "Data source unreachable" (perpetuals still load).** There, put an equivalent rule in front of it (a reverse-proxy rule or a small serverless function that forwards those paths to `https://query1.finance.yahoo.com/*` with the user agent `Mozilla/5.0` and no cookies), or point the app at one with the `VITE_YAHOO_PROXY` build variable.

### How it is kept fresh

Only what is on screen is requested, and only while the tab is visible:

| Data | Yahoo Finance | Binance (perpetuals and spot), stream connected | Binance, stream not connected |
| --- | --- | --- | --- |
| Quotes | one batched request for all visible symbols, every 15 seconds; while Yahoo's stream is connected, each regular-hours trade price is applied as it arrives | pushed as trades happen, up to four times a second per visible contract (about every two seconds for spot) | one small request per visible pair or contract, every 3 seconds |
| Sparklines | the latest session, with the quotes | the last 24 hours, about once a minute, ending at the streamed price | the last 24 hours, about once a minute |
| Chart bars | loaded in chunks, older chunks as you scroll back; newest bars every 15 seconds (intraday) or 60 seconds (daily, weekly) | history loaded 1,000 bars (spot) or 1,500 bars (perpetuals) at a time as you scroll back; the forming bar pushed as it changes, cross-checked by a request once a minute | newest bars every 5 seconds |
| Statistics of the charted symbol | one request for a year of daily bars, every 60 seconds | the same | the same |
| Mark price, index price, funding | not applicable | pushed every second for the charted contract | every 5 seconds for the charted contract |
| Market activity of the charted contract | not applicable | 24-hour turnover and open interest every 10 seconds; long/short splits every minute; open-interest history, taker volume and funding history every 5 minutes | the same |

**The Binance streams.** The app opens one WebSocket per Binance market, and only while that market is on screen: `wss://fstream.binance.com/market/stream` for the perpetuals and `wss://data-stream.binance.vision/stream` for the spot pairs. Each subscribes only to what is shown: the daily candlestick of each visible pair or contract (its quote), the candlestick of the charted interval, and for a perpetual the mark price of the charted contract. It unsubscribes what leaves the screen, and closes the socket when nothing of its market is shown or the tab has been in the background for 15 seconds.

The app calls a Binance market's prices real-time only while that market's connection is open and a message arrived in the last five seconds. The two connections are independent: spot can be live while futures is not, and each label says so. In every other case (the stream cannot be opened, it drops, it goes quiet, the network blocks WebSockets) the requests in the last column take over within about three seconds, the labels change to "3 s refresh", and the app keeps trying to reconnect, waiting from one second up to thirty between attempts. Chart history, the previous day's close and the statistics always come from requests; the stream only keeps the newest figures moving. The streams' hosts can be changed with the `VITE_BINANCE_WS` (futures) and `VITE_BINANCE_SPOT_WS` (spot) build variables.

**The Yahoo Finance stream.** `wss://streamer.finance.yahoo.com/?version=2` pushes prices for the tickers it is subscribed to, as base64-encoded protocol-buffer records (decoded in `src/data/yahooStream.ts`). It needs no key and accepts browser connections, so unlike Yahoo's other services it is used without the proxy. The app subscribes to the Yahoo symbols on screen, plus three coins and EURUSD, which trade around the clock and act as a heartbeat. Measured from Europe, US stocks and ETFs arrive one to three seconds after the trade and currency pairs about one second after; listings abroad, the Russell 2000 (`^RUT`) and the VIX arrive 15 minutes late, the same delay as in Yahoo's chart data, which is why they keep the "delayed" label whatever the stream does. US indices otherwise arrive one to three seconds after the change, and NYSE and NYSE Arca listings as fast as Nasdaq ones. Yahoo's US-dollar pairs are streamed under a shorter id (`JPY=X` for `USDJPY=X`). Only regular-hours prices are applied: pre-market and after-hours prices are ignored, as on the chart. The stream carries the last price and the day's volume only, so chart bars, the previous close and the statistics still come from the 15-second requests; between those, the streamed price moves the quote, the sparkline's end and the forming bar. The app calls the Yahoo Finance connection live only while it is open and a regular-hours price arrived in the last 12 seconds, and a symbol real-time only once the stream has delivered a regular-hours price for that symbol on the current connection (the stream silently never sends a ticker it does not recognise); otherwise the label says "15 s refresh". It reconnects like the Binance streams. `VITE_YAHOO_WS` changes the stream's address.

Without the stream, a watchlist showing thirty perpetuals makes about ten small requests a second, roughly a quarter of what Binance allows one address per minute; with it, about one request every five seconds. The market activity of the charted contract adds about one request every four seconds either way.

When a request fails the app backs off (for at least 30 seconds if the source says it is rate limiting), keeps the last numbers it received, and shows "Prices are not updating" with the time of the last update; if only one source is failing, the notice names it. On a first load with no connection the chart shows an error with a Retry button and prices stay blank.

### Limits of these sources

- **Real-time only while a stream is connected.** See the note at the top. Yahoo Finance and Binance prices are real-time while their stream is connected, and up to 15 seconds (Yahoo) or a few seconds (Binance) old while it is not; the label always says which. Even when streamed, the screen updates at most four times a second, so it is not a tick-by-tick feed.
- **Exchanges outside the US, the Russell 2000 and the VIX are delayed**, usually by 15 minutes, because Yahoo Finance only has them that way and no free source has them in real time. Their label always says "delayed".
- **Yahoo's stream is unofficial.** It is what Yahoo's own pages use, not a published API; if Yahoo changes it, US prices fall back to the 15-second refresh and the label says so.
- **No bid and ask.** Only the last traded price is available, so the app shows one price and paper orders fill at it.
- **No market capitalisation.**
- **Yahoo's intraday history is short:** about 30 days of 1-minute bars, 60 days of 5- and 15-minute bars, two years of 1-hour and 4-hour bars. Daily and weekly bars go back to the first trading day.
- **Regular hours only.** Pre-market and after-hours trades are not charted.
- **Currency-pair daily bars are corrected.** Yahoo's daily bars for currency pairs carry a closing price that is nearly the opening price, while its hourly bars and quotes are right. Each completed daily bar therefore closes at the next day's opening price. In a market that trades around the clock these are the same price, except across the weekend, where the correction includes the weekend gap. No other bars are altered.
- **USDT is not the dollar.** Binance spot pairs are priced in USDT, a dollar-pegged stablecoin, so `BTCUSDT` can differ slightly from `BTCUSD` (Yahoo Finance, US dollars). Their day also runs from midnight to midnight UTC.
- **A perpetual is not the coin.** `BTC-PERP` follows Binance's BTCUSDT contract, which trades slightly above or below spot; the "Premium to index" figure shows by how much. Its day runs from midnight to midnight UTC ("previous close" is the price at the last UTC midnight), its volume is counted in coins, and its history starts at the contract's listing on Binance.
- **A fixed list for the US and Binance.** The hand-picked stocks, ETFs, currency pairs, Yahoo coins, indices and the thirty main perpetuals are defined in `src/data/universe.ts` with their source and its ticker; every other US listing and Binance market comes from the generated lists described above, so a new listing appears after `npm run update:stocks` or `npm run update:binance`. Add a line to `universe.ts` to add a symbol by hand; a Binance market needs the price and quantity decimals of the market (Binance's `exchangeInfo` lists tick and lot sizes).

### Trading hours

Regular hours are a calendar kept in each exchange's own time zone (`src/data/sessions.ts`), so daylight-saving changes on either side are followed:

- US stocks, ETFs and indices: Monday to Friday, 09:30–16:00 New York time
- Forex: Sunday 17:00 to Friday 17:00 New York time
- Crypto, spot and perpetual: always open
- Exchanges abroad: their own hours and time zone, with midday breaks where they have one (Tokyo, Hong Kong, Shanghai, Shenzhen) and Sunday to Thursday in Saudi Arabia. The details panel of each symbol shows them in exchange time and in yours.

Exchange holidays are not in that calendar. Whether a market is open right now comes from the price data itself, so it is right on holidays; only the "opens in…" countdown can be off on those days.

### Using a different source

The app reads market data only through `src/data/index.ts`. Each provider has a pure module for request paths and parsing (`yahoo.ts`, `binance.ts`); `transport.ts` routes a request to its provider, and `quotes.ts`, `series.ts` and `stats.ts` branch on the instrument's `source`. To add or swap a provider, follow that pattern and describe it in `src/data/sources.ts` so the label stays true: `kind: 'delayed'` for data that lags the exchange, `'polled'` for current data fetched at intervals, and `'live'` only for a streaming real-time feed, and only while it is connected and delivering (see how `sources.ts` switches each Binance market's description with `isStreamLive(source)` from `stream.ts`).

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

Market orders fill at the last price received (current while the symbol's stream is connected, otherwise up to 15 seconds old for Yahoo Finance and a few seconds for Binance; delayed for listings abroad). Limit and stop orders rest until a received price reaches them, so a level that is touched briefly between two updates, or while the tab is hidden, can be missed. Orders fill only while the symbol's market is open and stay working until cancelled. Positions net per symbol and can be short. There is no spread, no fees and no leverage: an order that would push exposure past the account's buying power is rejected. Every instrument is treated as priced in US dollars, one to one (including perpetuals quoted in USDT), so listings abroad that trade in another currency are view-only; where the same company is also listed in the US, the order ticket offers that listing instead. Perpetuals are paper-traded like any other symbol: no leverage, no funding payments, no liquidation, so results on a real futures account would differ. Indices are view-only. The panel's info button lists the full rules.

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

- Market data depends on unofficial Yahoo Finance services and the proxy described above, and on Binance being reachable from your network; see "Limits of these sources".
- Prices are real-time only while their stream is connected (the label says so); otherwise they are polled. Exchanges outside the US are always delayed. Paper trading perpetuals ignores leverage, funding and liquidation.
- An account carries only the look, the markets and the starting chart to another browser: watchlists, layouts, drawings, alerts and the paper account live in one browser.
- An email address can be confirmed and a password reset only on a site that is set up to send email. Confirming is not required to use an account.
- Working orders are matched against the prices the app receives, and only while the tab is visible.
- Two tabs open at once do not sync; the last one to write wins.
- Watchlist rows reorder by keyboard and menu, not by drag and drop.
- Not yet tested in Safari or with a screen reader.
