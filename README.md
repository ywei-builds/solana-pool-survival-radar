# Solana Pool Survival Radar

A transparent risk and survival report for Solana DEX pools, built for the Superteam × CoinGecko **Long Tail: Analytics, Data & Media** track.

Most pool screeners rank whatever is moving fastest. This tool asks a different question: **does the pool have the liquidity, age, activity breadth, holder distribution and safety signals to plausibly survive after the first rush?**

It is explicitly **not a trading signal**. A high score does not mean a token is safe, fairly valued or likely to rise.

- Live demo (near-live CoinGecko snapshot, refreshed every 30 minutes when the GitHub secret is configured): <https://ywei-builds.github.io/solana-pool-survival-radar/>
- Repository: <https://github.com/ywei-builds/solana-pool-survival-radar>

![Solana Pool Survival Radar live mode](screenshots/live-home.png)

## What it does

- Screens Solana pools by liquidity, pool age, source and search text.
- Ranks pools with a transparent 0–100 survival score.
- Shows the evidence behind every component instead of hiding the formula.
- Displays holder concentration, GT Score, mint/freeze authority and honeypot status when available.
- Draws a pool price/volume sparkline from CoinGecko OHLCV data.
- Copies or downloads a Markdown report for sharing.
- Public demo loads a timestamped **live snapshot** of real CoinGecko data; sample mode remains as a clearly labelled fallback.
- Keeps the API key on the local proxy; the browser never receives it.

## Setup

Requirements: Python 3.10+. No package installation or build step is required.

### Sample mode

```bash
python3 server.py
```

Open <http://127.0.0.1:4173>. Without a key it shows the committed live snapshot; if that file is unavailable it falls back to clearly labelled fictional sample pools.

### Live CoinGecko mode

Copy the example environment file and add your own key locally:

```bash
cp .env.example .env
```

```dotenv
COINGECKO_API_KEY=your_key_here
COINGECKO_API_PLAN=analyst
PORT=4173
```

Then run:

```bash
python3 server.py
```

Alternatively, pass the key through the shell environment:

```bash
COINGECKO_API_KEY=your_key_here COINGECKO_API_PLAN=analyst python3 server.py
```

Never commit `.env` or a real API key. `.env` is included in `.gitignore`.

For local validation inside Muse, the proxy can instead call a secure connector helper that holds the credential outside this project:

```bash
COINGECKO_CONNECTOR_HELPER=/path/to/coingecko.py python3 server.py
```

That mode is optional and local-only; normal deployment uses the environment-variable key above.

### Refresh the public snapshot

```bash
COINGECKO_API_KEY=your_key_here python3 scripts/build_snapshot.py
```

This writes `public/live-snapshot.json` with Megafilter/new/trending pools, Token Info, OHLCV and age-cohort liquidity stats. GitHub Actions runs the same script every 30 minutes when the repository secret `COINGECKO_API_KEY` is configured, then deploys GitHub Pages. The key is never committed or sent to the browser.

### Tests

```bash
npm test
# or
node --test tests/*.test.mjs
```

## How CoinGecko API is used

CoinGecko data is the core of the product: pool discovery, market structure, holder distribution, safety signals and OHLCV all come from the CoinGecko Onchain API.

Analyst, Lite, Pro and Enterprise keys use:

- Base URL: `https://pro-api.coingecko.com/api/v3`
- Header: `x-cg-pro-api-key: <key>`

Demo keys use `https://api.coingecko.com/api/v3` with `x-cg-demo-api-key`. Set `COINGECKO_API_PLAN=demo` for a Demo key.

Endpoints used by the local proxy:

| Purpose | CoinGecko endpoint | Notes |
| --- | --- | --- |
| Screened Solana pools | `GET /onchain/pools/megafilter` | `networks=solana`, `reserve_in_usd_min`, `pool_created_hour_max`, `sort=pool_created_at_desc`, `include=base_token,quote_token,dex,network`. Analyst plan and above. |
| New Solana pools | `GET /onchain/networks/solana/new_pools` | Pools created within the past 48 hours; `include=base_token,quote_token,dex`. |
| Trending Solana pools | `GET /onchain/networks/solana/trending_pools` | `duration=24h`; `include=base_token,quote_token,dex`. |
| Holder and safety data | `GET /onchain/networks/solana/tokens/{address}/info` | `gt_score`, `holders.distribution_percentage`, `mint_authority`, `freeze_authority`, `is_honeypot`, `gt_verified`. |
| Price/volume path | `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/minute` | `aggregate=15`, `limit=96`, `currency=usd`, `token=base`; each candle is `[timestamp, open, high, low, close, volume]`. |

Pool fields consumed include `reserve_in_usd`, `fdv_usd`, `market_cap_usd`, `pool_created_at`, `volume_usd.h24`, `transactions.h24.buys/sells/buyers/sellers`, `price_change_percentage`, and the `included` base/quote token and DEX records.

The proxy exposes only three allowlisted routes to the browser:

- `GET /api/pools?source=megafilter|new|trending&minLiquidity=25000&maxAgeHours=168`
- `GET /api/token-info?address=<solana-token-address>`
- `GET /api/ohlcv?pool=<solana-pool-address>&timeframe=minute&aggregate=15&limit=96`

Responses are cached in memory for 30 seconds to reduce repeated calls. Token Info enrichment is limited to the preliminary top 12 pools by survival score.

Official references:

- [CoinGecko DeFi & Onchain Analytics](https://docs.coingecko.com/docs/defi-onchain-analytics)
- [Querying Onchain Data](https://docs.coingecko.com/docs/querying-onchain-data)
- [Megafilter for Pools](https://docs.coingecko.com/reference/pools-megafilter)
- [New Pools by Network](https://docs.coingecko.com/reference/latest-pools-network)
- [Trending Pools by Network](https://docs.coingecko.com/reference/trending-pools-network)
- [Token Info by Token Address](https://docs.coingecko.com/reference/token-info-contract-address)
- [Pool OHLCV Chart by Pool Address](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

## Live validation status

Validated against the live CoinGecko Analyst API on 2026-12-05 through a secure local connector (the key was never written to this project):

- Megafilter returned 20 Solana pools with `included` token, DEX and network records. Core fields (`reserve_in_usd`, `fdv_usd`, `pool_created_at`, `volume_usd.h24`, `transactions.h24.*`, relationships) were present on 20/20 pools; numeric market fields arrive as strings and are parsed defensively.
- `market_cap_usd` was `null` on 20/20 newest pools. The app now preserves nulls instead of converting them to zero.
- Token Info returned `gt_score` and `gt_verified`; `is_honeypot` was `"unknown"` for the sampled new tokens, and `holders.count` / `holders.distribution_percentage` were `null`. Mint/freeze authority can also be `null`. Missing holder data lowers data confidence instead of being scored as concentrated or safe.
- OHLCV returned the documented `[timestamp, open, high, low, close, volume]` candle shape. A minutes-old pool returned only one 15-minute candle; the UI labels that explicitly instead of drawing a fake path.
- The local proxy was exercised end to end in live mode (`/api/status`, `/api/pools`, `/api/token-info`, `/api/ohlcv`) and the live UI rendered 20 pools. See `screenshots/live-home.png`.

Remaining live risks: holder-distribution coverage on older/established tokens, rate-limit behavior under repeated refreshes, and public deployment hardening.

## How Solana is used

- Every live query is scoped to CoinGecko/GeckoTerminal network ID `solana`.
- Pool and token identifiers are Solana addresses; the proxy validates Base58 address shape before forwarding Token Info and OHLCV requests.
- The product analyzes Solana DEX pool structure: reserve depth, pool creation time, swap counts, unique buyers/sellers, FDV pressure and holder concentration.
- It does not connect a wallet, request signatures, submit transactions or execute trades.

## Scoring method

The score is an explanatory heuristic, not a prediction model.

| Component | Weight | Logic |
| --- | ---: | --- |
| Liquidity depth | 25 | Log-scaled `reserve_in_usd` from $1k to $1m. |
| Real activity | 20 | 24h volume / liquidity, peaking near 0.35× turnover, plus transaction breadth. Dead pools and extreme churn both lose points. |
| Time survived | 15 | Log-scaled pool age up to 30 days. Newness is uncertainty. |
| Buy/sell balance | 10 | Penalizes extreme one-sided 24h buy share. |
| FDV pressure | 10 | Penalizes high `fdv_usd / reserve_in_usd`. |
| Holder concentration | 10 | Penalizes high top-10 holder percentage. |
| Safety signals | 10 | GT Score, adjusted for mint/freeze authority and honeypot status. |

Labels:

- **72–100: Resilient** — stronger observable structure, still not “safe”.
- **52–71: Watch** — mixed evidence or meaningful fragility.
- **0–51: Fragile** — thin, very new, concentrated, one-sided or otherwise structurally weak.

If a field is unavailable, that component is excluded and the remaining weights are re-normalized. The UI and exported report show **data confidence**, defined as the percentage of total scoring weight backed by available data.

## Project structure

```text
.
├── public/
│   ├── index.html       # Static app shell
│   ├── styles.css       # Responsive UI
│   ├── app.js           # Data loading, rendering, report export
│   ├── normalize.js     # Live CoinGecko response normalization
│   ├── scoring.js       # Transparent scoring model
│   └── sample-data.js   # Fictional sample pools
├── tests/
│   └── scoring.test.mjs
├── screenshots/
│   ├── home.png
│   └── live-home.png
├── server.py            # Stdlib static server + allowlisted CoinGecko proxy
├── .env.example
└── package.json
```

## Limitations

- Holder data is beta data and may be delayed or unavailable for some tokens.
- GT Score and honeypot checks are signals, not guarantees. Solana honeypot status may be `unknown`.
- Volume and transaction counts can be manipulated by wash trading or bots.
- Liquidity can be removed after a report is generated.
- FDV can be misleading when supply, locked tokens or unverified market cap data are incomplete.
- The score has not been backtested as a return predictor and should not be used that way.
- Live mode requires a valid CoinGecko API key. Megafilter requires Analyst plan or above.
- The local proxy is a development/demo server, not a hardened public deployment. For public hosting, put the proxy behind HTTPS, rate limiting and abuse controls.

## Disclaimer

Educational analytics only. This project does not provide financial advice, trading signals, token recommendations or safety guarantees. Always verify contract addresses, inspect liquidity locks and authorities, and do your own research before interacting with any pool.

Data by [CoinGecko API](https://www.coingecko.com/en/api); onchain pool data via GeckoTerminal.
