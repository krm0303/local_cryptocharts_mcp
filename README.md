# CryptoCharts

CryptoCharts is a local browser workspace for Binance Spot charts, technical analysis, price alerts, bar replay, and simulated trading. A local Model Context Protocol (MCP) server lets a compatible AI client read the market and control the same chart and demo account.

The project uses React, TypeScript, Vite, and KLineCharts. Market data comes from public Binance endpoints. You do not need a Binance account, an API key, or a database. All orders in the application are simulated.

- [Install and run on Windows](#install-and-run-on-windows)
- [Install and run on Linux](#install-and-run-on-linux)
- [Run with Docker Compose](#run-with-docker-compose)
- [Publish a Windows installer on GitHub](#publish-a-windows-installer-on-github)
- [Build and preview](#build-and-preview)
- [Use the chart](#use-the-chart)
- [Paper trading and replay](#paper-trading-and-replay)
- [Connect an MCP client](#connect-an-mcp-client)
- [Storage and troubleshooting](#storage-and-troubleshooting)
- [Support the project](#support-the-project)

## Install and run on Windows

**Windows 10 or 11, 64-bit**

1. Open [GitHub Releases](https://github.com/krm0303/local_cryptocharts_mcp/releases) and download **Crypto-Charts-Setup-x64.exe** under **Assets**.
2. Double-click the downloaded file and follow the setup wizard.
3. Double-click **Crypto Charts** on your desktop. The app opens in your default browser.

The installer includes Node.js and the dependencies. Internet access is needed for live Binance market data. An unsigned build may show a Windows SmartScreen prompt. If the app fails to open after installation, check `app/windows-launch.log` in the installation folder.

When a newer stable version is published on GitHub Releases, the app shows an **Update now** button. Click it to download and silently run the new installer, then restart CryptoCharts. Your browser data and `.paper-account.json` are kept. The updater log is saved as `windows-update.log` in the installation folder if something goes wrong.

### Run from source on Windows

Install [Node.js 22 LTS](https://nodejs.org/en/download) (22.12 or later on the 22.x line) and [Git](https://git-scm.com/install/). Open PowerShell and run:

```powershell
git clone https://github.com/krm0303/local_cryptocharts_mcp.git CryptoCharts
cd CryptoCharts
npm.cmd ci
npm.cmd run dev
```

Open <http://127.0.0.1:5173>. Keep PowerShell open while using the app. Press **Ctrl+C** to stop it. For automatic in-app updates, use the Git clone method above; source ZIP installations do not contain Git metadata and cannot update themselves.

## Install and run on Linux

Install [Node.js 22 LTS](https://nodejs.org/en/download) (22.12 or later on the 22.x line) and [Git](https://git-scm.com/install/linux), then run:

```bash
git clone https://github.com/krm0303/local_cryptocharts_mcp.git CryptoCharts
cd CryptoCharts
npm.cmd ci
npm.cmd run dev
```

Open <http://127.0.0.1:5173> in a browser. Keep the terminal open while using the app. Press **Ctrl+C** to stop it. The in-app updater works with a clean Git clone on the `main` branch. Source ZIP installations cannot update themselves because they have no Git history. Before updating, commit or stash local source changes.

## Run with Docker Compose

Start Docker with Compose available. From the project directory containing `compose.yaml`, run:

```bash
docker compose up --build
```

Compose builds the image and starts the app. Open <http://127.0.0.1:5173> in your browser.

Press **Ctrl+C** to stop the app. To run it in the background, use `docker compose up --build -d`. Use `docker compose down` to stop and remove the container.

## Publish a Windows installer on GitHub

The same source repository runs on Linux and Windows. To give Windows users a double-click installer, push the source, then run **Actions → Windows installer → Run workflow**. Pushing a version tag such as `v0.1.0` also starts the workflow. It builds the installer and tests that the installed desktop shortcut starts the local server.

Once the workflow succeeds, download its **Crypto-Charts-Setup-x64** artifact and extract the ZIP. Attach `Crypto-Charts-Setup-x64.exe` to a [GitHub Release](https://github.com/krm0303/local_cryptocharts_mcp/releases/new) so users can download it directly from **Releases → Assets**.

To build locally on Windows with Node.js 22 x64, PowerShell and Inno Setup 6, run:

```powershell
pwsh -File packaging/windows/build.ps1
```

The installer is written to `release/windows/`. Before releasing an update, bump the version in `package.json` and `package-lock.json`, then publish a release with the matching tag (for example, `v0.1.1`). The installed app compares its package version with the latest stable release tag.

## Build and preview

Run from the project directory after `npm ci`.

```bash
npm run build
npm run preview
```

On Windows PowerShell, use `npm.cmd run build` and `npm.cmd run preview` if needed. The build type-checks TypeScript and writes the production bundle to `dist/`. Open **http://127.0.0.1:4173** to preview it. Use the running Vite dev or preview server for the paper account and MCP endpoints. Opening `dist/index.html` directly cannot serve those endpoints.

## Use the chart

- **Markets and candles.** Open the market selector to search for a Binance Spot pair. Available intervals are `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`, `1w`, and `1M`. The app loads historical candles over REST and updates them through the Binance WebSocket. Scroll back to load older candles where available.
- **Indicators.** Use **Indicators** to add studies such as MA, EMA, Bollinger Bands, Volume, MACD, RSI, KDJ, VWAP, SAR, ATR, DMI, OBV, CCI, Williams %R, AO, ROC, and TRIX. The indicator panel shows active studies and lets you edit parameters, toggle visibility, or remove a study.
- **Drawing.** Use **Drawing** to choose trend line, horizontal line, ray, vertical line, parallel channel, Fibonacci retracement, rectangle, ruler, Long position, Short position, or brush. Click the anchors for step-by-step tools. The preview follows the pointer and the final click commits the shape. Drag for the brush. Long and Short drawings start from one entry click with a 2:1 reward-to-risk ratio. They are visual tools.
- **Edit or delete a drawing.** Click a line or inside a filled shape to open **Alert**, **Settings**, and the trash button. Drag the selected shape or its handles to edit it. **Settings** provides text, placement, font size, color, dashes, and right extension where applicable. Right-click a shape to delete it. Drawings are saved per market in the current browser profile.
- **Price alerts.** Use **Alerts** to enter a price, pick a price on the chart, or choose a level on a drawing. Available conditions include touching or crossing a level and entering or leaving a zone. Alerts are one-shot and use sampled live quotes while the chart tab is open. Enable desktop notifications from the panel if you want them. A drawing alert stores the geometry as it was when the alert was created.

## Paper trading and replay

The live demo account starts with **10,000 demo USD**. In **Paper trading**, choose Long or Short, set margin and slider leverage, then choose Market, Limit, or Trigger. Limit and Trigger orders require a target price. Triggers also require a direction. Use **Pending orders** to monitor or cancel queued orders and **Open positions** to manage filled orders.

Open positions on the active market display dashed entry, stop-loss (**SL**), and take-profit (**TP**) lines. Drag the entry line to set a protection level or drag an existing SL or TP line to move it. A Long SL must be below the current price and its TP above it. A Short SL must be above the current price and its TP below it. The pencil in **Open positions** edits both levels. Use **Order history** to hide individual settled orders or clear the displayed history. Settled PnL is retained in the account balance.

The local server samples active symbols roughly every 2.5 seconds. Limit and Trigger fills and protection checks use sampled prices. The simulation models isolated margin with a fixed 0.5% maintenance rate and omits fees, funding, order-book liquidity, and exchange execution. The account is written to `.paper-account.json` in the project's root.

For **Bar Replay**, choose **Replay** and click a loaded historical candle. Use play, pause, next candle, and speed controls. Replay uses a separate demo account and evaluates orders at replay candle closes. Exiting Replay discards that session's orders. Changing the market or timeframe exits Replay.

<video src="./readme_pics/replay.mp4" controls preload="metadata" width="720"></video>

[Watch the Bar Replay demo (MP4)](./readme_pics/replay.mp4)

## Connect an MCP client

MCP is optional. Start Vite and open the chart, then open the **MCP** badge in the app and copy the config. Add the server entry to your client's local stdio configuration and restart or reload that client. Run the client on the same machine as Vite. If the client and app use different filesystem environments, the script path must be visible to the process that launches Node.

<video src="./readme_pics/mcp.mp4" controls preload="metadata" width="720"></video>

[Watch the MCP connection demo (MP4)](./readme_pics/mcp.mp4)

### Linux configuration example

```json
{
  "mcpServers": {
    "crypto-charts": {
      "command": "node",
      "args": ["/home/yourname/CryptoCharts/server/mcp.mjs"]
    }
  }
}
```

### Windows configuration example

```json
{
  "mcpServers": {
    "crypto-charts": {
      "command": "node",
      "args": ["C:/Users/YourName/CryptoCharts/server/mcp.mjs"]
    }
  }
}
```

Replace the paths with your actual installation path. If the client cannot find Node, use the executable's full path as `command`. Run `command -v node` on Linux or `Get-Command node` in PowerShell to locate it. Forward slashes in the Windows JSON path avoid backslash escaping.

The server uses **http://127.0.0.1:5173** by default. For `npm run preview`, add `"env": { "CRYPTO_CHARTS_URL": "http://127.0.0.1:4173" }` to the server entry. Keep one local app instance per project directory so both interfaces share the same demo account. The **MCP** badge shows when the client has completed initialization.

### What the AI can do

| Task | MCP tools |
| --- | --- |
| List Binance Spot markets, read quotes and candles | `list_markets`, `get_quote`, `get_candles` |
| Inspect the open chart and read displayed data | `get_chart_state`, `get_chart_quote`, `get_chart_candles` |
| Discover tools and manage indicators or read calculated values | `list_chart_tools`, `add_chart_indicator`, `update_chart_indicator`, `remove_chart_indicator`, `get_chart_indicator_values` |
| Create, style, edit, reveal, and delete drawings | `add_chart_drawing`, `update_chart_drawing`, `reveal_chart_drawing`, `remove_chart_drawing` |
| Manage price and drawing alerts | `list_chart_alerts`, `list_drawing_alert_levels`, `add_chart_alert`, `remove_chart_alert` |
| Manage demo orders and account history | `get_demo_account`, `place_demo_order`, `update_demo_protection`, `set_demo_protection_at_price`, `exit_demo_order`, `hide_demo_order_history` |

For chart commands, keep the browser tab open. If several tabs are open, focus the tab you want to control. Use `list_markets` to find a Binance Spot pair and `set_chart_symbol` to switch the open chart to it. Switching exits replay and loads the selected market. Models can pass `expectedSymbol` and `expectedInterval` to chart writes. Drawing anchors use Unix milliseconds and prices in the quote currency. Use loaded candles for regular anchors and Long/Short entry. For a Long/Short drawing, pass `positionEndTimestamp` to `add_chart_drawing` or `update_chart_drawing` to set the zone’s horizontal endpoint before or after entry, including future candles. Use a candle opening time on the active timeframe. Updating only this field preserves entry, target and stop prices. With three explicit anchors, the target timestamp is the default endpoint shared by target and stop. The response returns the drawing ID and viewport status. If a drawing is outside the viewport, use `reveal_chart_drawing` with its ID.

Example prompts:

> Read the active chart, add RSI with period 14, and show its latest calculated value.

> Draw a trend line between two visible candle lows and report the drawing ID and viewport status.

> List the alert levels for that drawing and create a one-shot cross-above alert on its projected line.

> Show my pending demo orders and their IDs.

The MCP paper tools operate on the shared live demo account. The chart-reading tools report whether the open tab is in live or Replay mode. When Binance REST is unavailable, quote or candle tools may use a matching live chart. A quote taken from the chart is labeled as the candle close.

## Storage and troubleshooting

| What you see | What to check |
| --- | --- |
| `node` or `npm` is missing | Open a new terminal after installation and check the Node path and version. Use `npm.cmd` if only PowerShell's npm script is blocked. |
| `npm ci` fails | Run it from the directory containing `package.json` and `package-lock.json`. Check Node version and access to the npm registry. |
| Port 5173 or 4173 is in use | Stop the other local instance and start the appropriate app command again. Both default ports are configured as strict. |
| Candles or market list do not load | Check access from your network to Binance public REST and WebSocket services. The initial history can take time to load. |
| MCP is disconnected | Check the absolute script path, Node executable, local server port, and client config. Restart the client after editing its configuration. |
| MCP responds but the chart object is missing | Refresh the chart, focus the correct tab, check the returned market and interval, and inspect the drawing ID and viewport status. |
| Drawings or alerts are missing in a different browser | Open the original browser profile and origin. Each port and hostname has its own browser storage. |
| Demo lines are missing | Check that the position is **open** and that its symbol matches the open chart. Pending or settled orders have no position lines. |

Drawings, alerts, and preferences live in browser local storage. The demo account lives in the project directory. Back up `.paper-account.json` and the relevant browser profile if you need to retain them. Git ignores dependencies, build output, and the private demo account file.

### Source layout

| Path | Contents |
| --- | --- |
| `src/chart/` | Chart setup, replay, chart commands, and order lines |
| `src/data/` | Public Binance REST and WebSocket data |
| `src/drawing/`, `src/indicators/` | Drawing geometry, interaction, and indicator definitions |
| `src/storage/`, `src/ui/` | Browser persistence and React interface |
| `server/` | Local HTTP routes, MCP stdio adapter, and demo trading engine |
| `packaging/windows/` | Installer definition, build script, and desktop launcher |
| `.github/workflows/` | Windows installer build and smoke test |
| `readme_pics/` | Images used by the README |

Market icons are provided by [Cryptocurrency Icons](https://github.com/spothq/cryptocurrency-icons). A ticker-based placeholder is shown when an icon is unavailable.

## Support the project

If you enjoy CryptoCharts and would like to contribute voluntarily, you can send **USDT (Tether)** on **BNB Smart Chain (BEP-20)** to the following address. Check that the sending app shows both **USDT** and **BNB Smart Chain (BEP-20)** before confirming.

```text
0xf70e3CFAb366051d273c8EfeFF394F093fb37132
```


![BNB Smart Chain receiving QR code](./readme_pics/qr-receive-share.jpg)
