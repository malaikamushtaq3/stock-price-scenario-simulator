# PSX Stock Price Scenario Simulator

**Define Your Risk™.**

An intermediate university project for investment education, financial research, and portfolio analysis. Explore hypothetical stock prices for OGDC, PPL, MARI, HUBC, FFC, LUCK, ENGROH, UBL, MCB, and HBL.

## Run locally

Requires Node.js 22 or newer and a modern browser. There are no runtime packages to install.

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000), choose a company, and select **Run simulation**. In **GBM variables**, set either drift or volatility to **Manual** to enter an annual percentage. Each variable can also follow its own historical estimate. For example, enter 8 for 8% drift and 25 for 25% volatility. The results show the values used, and the CSV records both values and their sources. OGDC starts selected, with a 30-trading-day horizon and 5,000 paths. Run `npm test` to check the simulation and market adapter. A Node-compatible host can run the same start command and set `PORT`.

## Deploy on GitHub Pages

GitHub Pages runs the entire simulation in the browser using the bundled Historical Demo CSV. The watchlist, variable drift and volatility, options scenarios, backtest, and downloads all work on this static build.

1. In the repository, open **Settings → Pages** and choose **GitHub Actions** as the source.
2. Open **Actions → Deploy Historical Demo to GitHub Pages → Run workflow**. Select **main** and run it.
3. Open the URL shown by the deployment. Run the workflow again when you want to publish another update.

If Pages already uses **Deploy from a branch → main → /(root)**, the root entry page opens the CSV-based simulator directly. For a manual static build, run `npm run build:pages` and serve the contents of `dist/` through an HTTP server. The built site supports a repository subpath and uses its bundled CSV.

## Deploy on Vercel

1. In Vercel, select **Add New → Project** and import this GitHub repository. Keep the project root at the repository root.
2. Use the **Other** framework preset and the settings from `vercel.json`. Vercel runs `npm run build`, serves `dist/`, and deploys the `/api/market` Node function.
3. Click **Deploy**. Without credentials the deployment serves Historical Demo. To enable quotes, add `PSX_API_KEY` and any applicable settings from `.env.example` as Vercel server-side environment variables, then redeploy.

Each Vercel function instance keeps its own cache and rate limiter. Before using a licensed feed on a public deployment, coordinate the aggregate request quota with your provider, or use a single Node process with a shared quota for that token.

## Market data

**Historical Demo** works without credentials. The [bundled dataset](data/demo.csv) contains synthetic weekday closes and volumes from December 2021 through November 2026 for all ten symbols. These represent teaching examples, including on dates that would be PSX holidays. The watchlist derives daily change from consecutive closes and displays a synthetic Karachi close time. [Sample format](data/sample.csv) uses `symbol,date,close,volume`, with ISO calendar dates, positive PKR closes, and whole-share volume. [Regenerate the synthetic CSV](data/generate-demo.py) with Python 3 if needed.

**Authorized feed** uses the server-side Capital Stake REST adapter. PSX lists Capital Stake as a data client authorized for redistribution. Obtain the appropriate permission and a Capital Stake token for market quotes and historical data before displaying the feed to users.

1. Copy `.env.example` to `.env` and set `PSX_API_KEY`. Keep the file out of Git.
2. Set `PSX_QUOTE_KIND=live` for a real-time entitlement. The default is `delayed`. Set `PSX_REQUEST_SPACING_SECONDS`, `PSX_REFRESH_SECONDS`, `PSX_HISTORY_REFRESH_SECONDS`, and quote-age thresholds to match the subscription. The rate limiter and caches operate per server process. Use a single process per token unless you coordinate the quota across instances.
3. Restart the server. The adapter fetches the ten quotes in one request and fetches up to five calendar years of daily closes on demand per symbol. It shares in-flight requests, caches responses, and honors `Retry-After`. Karachi time is used for quote display, date filters, and timestamp conversion. Daily change is calculated from the last price and the provider's absolute change.

Recent quotes are labelled **Live** or **Delayed** according to the configured entitlement and age threshold. A quote over that threshold or retained after a refresh failure is **Stale**. A missing or invalid quote is **Unavailable**. **Last Close** labels a closing-price starting observation or the demo watchlist. An intraday quote can become stale after a session ends. Select **Historical Demo** if the provider is unavailable.

Capital Stake documents dividend and split adjustments on its adjusted endpoint. Confirm bonus-share treatment with your data provider. Use `PSX_HISTORY_BASIS=unadjusted` when the adjusted series is unavailable under your plan. Each calibration uses one adjustment basis, which is displayed alongside the chart. Historical anchors use the selected series, so adjusted historical closes can differ from raw prices on those dates. The watchlist uses the quoted traded price. A fresher published historical close can act as the scenario starting price when the quoted observation is older. The UI displays the actual calibration dates and number of closes.

References [PSX Data Services & Vending](https://www.psx.com.pk/psx/product-and-services/data-services-vending) · [Capital Stake All Quotes](https://www.capitalstake.com/docs/rest/api/stocks/market-quotes-and-trading/stocks-index-overview/market-quotes) · [Capital Stake Adjusted Closes](https://www.capitalstake.com/docs/rest/api/stocks/market-quotes-and-trading/charts-ohlc/end-of-day-stocks-adjusted)

## Simulation and evaluation

The app estimates volatility from the sample standard deviation of daily log returns multiplied by √252. The estimated price-process drift is 252 times the mean log return plus half the annualized variance. The GBM worker advances each path with independent normal shocks and a time step of 1/252. A supplied integer seed reproduces the simulation when all inputs and the starting price are the same. Charts show the central 90% interval and median computed from every path, with up to 18 individual paths overlaid.

The terminal histogram counts every path. The two stock probabilities use strict below-start and above-target comparisons. Hypothetical long calls pay max(S − K, 0) and long puts pay max(K − S, 0) per share at expiry. Profit subtracts the premium and is measured before fees or financing. Probability of profit counts positive profit across all paths.

The rolling backtest uses closes strictly before each origin to estimate both model parameters. At each origin it draws 5,000 terminal prices from the GBM terminal distribution, checks whether the realized price lies in the 5th–95th percentile interval, and advances across non-overlapping evaluation periods. The selected calibration window is the maximum lookback. A minimum of 63 prior closes is required for the provided windows. The coverage result displays both sample size and the 90% target. For adjusted history, the comparison is in adjusted-price units.

Scenario preparation time measures from company or data-mode selection to the first completed simulation, including input edits and data loading. Enter a manual baseline in seconds to compare. CSV export captures the completed simulation's inputs, source, quote and starting-observation metadata, calibration range, percentiles, probabilities, and optional option results. In the CSV, rates and probabilities use decimal fractions.

Constant drift and volatility are simplifying assumptions. Results are hypothetical and historical backtest coverage depends on the sample, adjustment basis, and horizon.
