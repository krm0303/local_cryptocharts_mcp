# CryptoCharts MVP

A local-first, browser-based cryptocurrency charting workspace built with React, TypeScript, Vite, and KLineCharts.

## Included in this MVP

- BTC/USDT candlestick chart using KLineCharts 10.x
- Binance REST historical candles with pagination
- Initial lookback based on timeframe (1 year for 1h, 2 years for 4h, longer for daily/weekly/monthly)
- Binance WebSocket live kline updates
- Timeframe selector: 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M
- Drawing overlays: trend line, horizontal line, ray, vertical line, parallel line, Fibonacci, brush
- Built-in indicators: MA, EMA, BOLL, VOL, MACD, RSI, KDJ
- Local persistence for selected timeframe
- Modular folders for chart, data, drawings, indicators, storage, and UI

## Requirements

- Node.js 20.19+ (or a compatible newer LTS release)
- npm
- Internet access to Binance public market-data endpoints

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, usually `http://127.0.0.1:5173`.

## Production build

```bash
npm run build
npm run preview
```

## Notes and current limitations

1. The default chart timeframe is 1h and initially requests about one year of candles.
2. To keep very dense intervals responsive, initial history is shorter for 1m, 5m, 15m, and 30m. The lookback policy is in `src/data/binance/rest.ts`.
3. KLineCharts 10.x uses `setDataLoader`; legacy methods such as `applyNewData` and `updateData` are not used.
4. Binance WebSocket is used for live kline updates. The app reconnects with a capped backoff when the connection drops.
5. Drawing overlays are saved in browser localStorage after drawing, moving, or removing them, and restored when the chart initializes. This first version stores drawings for BTCUSDT in one local browser profile.
6. This is a charting MVP, not a trading terminal. It does not place orders or store exchange credentials.
7. No MCP server is included yet. The code is organized so an MCP service can be added as a separate module in a later milestone.

## Data source

Public market data comes from Binance Spot REST and WebSocket endpoints. Availability can vary by region and network. No API key is required for public klines.

## Project structure

```text
src/
├── chart/       # Chart initialization, theme, timeframe definitions
├── data/        # Binance REST and WebSocket adapters
├── drawing/     # Drawing tool catalog and actions
├── indicators/  # Indicator catalog and actions
├── storage/     # Browser-local preferences and drawing snapshot helper
├── style/       # Application styles
├── ui/          # React components
├── types.ts
└── main.tsx
```

## Local paper trading and MCP

Run `npm run dev` and open `http://127.0.0.1:5173`. Search Binance Spot pairs in the chart toolbar. Select Rectangle and click two corners. Double-click a drawing to edit its text above and below. Drawings are stored per market in the browser.

The paper account starts with 10,000 demo USD and persists in `.paper-account.json`. The local server polls public Spot prices every 2.5 seconds for active symbols. Limit orders fill at a qualifying sampled price. Trigger orders fill at the first sampled price meeting the selected condition. The isolated-margin simulation uses a fixed 0.5% maintenance rate, calculates PnL from the percentage change in the pair's quote price, and omits fees, funding, and order-book depth. Stops, targets and liquidation are evaluated on sampled ticks while the local server is running.

Configure a local MCP client with the absolute path to the script:

```json
{
  "mcpServers": {
    "crypto-charts": {
      "command": "node",
      "args": ["/absolute/path/to/project/server/mcp.mjs"]
    }
  }
}
```

Keep Vite running while using the MCP client. Both interfaces use the same demo account. With `npm run preview`, set `CRYPTO_CHARTS_URL=http://127.0.0.1:4173` in the MCP client's server environment. Use one local app server per workspace. MCP tools list markets, read quotes and candles, inspect account and history, place demo orders, and close or cancel them.


### Control the open chart with MCP

Keep the chart tab open. If several chart tabs are open, focus the one you want to control before calling the tools. Pass `expectedSymbol` and `expectedInterval` on chart writes to reject a change when the selected tab has switched markets or timeframes. Successful tools return both JSON text and structured data.

- `get_quote` and `get_candles` query Binance Spot. If the Binance request fails, they can use a matching live chart tab. Quote fallback reports the chart candle close and its timestamp. Candle fallback returns up to the requested number of loaded candles.
- `get_chart_quote` and `get_chart_candles` read the open chart directly and identify whether it is in live or Replay mode.
- `list_chart_tools` lists available indicators and drawing types. `get_chart_state` returns the active indicators and drawings, their IDs, and the loaded candle range.
- `add_chart_indicator`, `update_chart_indicator`, and `remove_chart_indicator` manage indicators and their parameters, visibility, and styles. Use `get_chart_indicator_values` to read calculated series by indicator ID.
- `add_chart_drawing`, `update_chart_drawing`, and `remove_chart_drawing` manage chart drawings with anchors in UTC epoch milliseconds and prices in the pair's quote currency. Drawings use the chart's existing per-market browser storage. New drawings fit the anchor times into the chart viewport by default. The response reports viewport status and `reveal_chart_drawing` can bring a saved drawing back into view. Use candle timestamps from the loaded chart range.

- Drawing tools accept a `settings` object for text, font size, placement, color, dashes, and right extension. Long and short drawings also accept a single entry anchor.
- Use `list_drawing_alert_levels`, `add_chart_alert`, `list_chart_alerts`, and `remove_chart_alert` to manage the same live alerts shown in the browser.
- Use `set_demo_protection_at_price` to apply the same rule as dragging the demo entry line and `hide_demo_order_history` to hide one or all settled orders. Use `get_demo_account` with `status: "pending"` or `status: "open"` to find orders by status. Use `place_demo_order` to open a simulated trade and `exit_demo_order` to cancel a pending order or close an open position. To clear only SL or TP, send that field as null with `partial: true` to `update_demo_protection`.

For example, ask your MCP client to add an RSI with period 14 and draw a horizontal line at the last candle's close. The client can use `get_chart_state` and `get_candles` to find a chart timestamp and price for the line.

## Bar Replay

Choose **Replay** next to the timeframes and click a historical candle. Use **Play**, **Pause**, **Next candle**, or the speed selector. Replay uses the candles already loaded on the chart, including older candles loaded by scrolling left. Changing market or timeframe exits Replay.

Each Replay session starts with a fresh 10,000 demo USD account. Order fills, stops, targets and liquidation use candle-close prices. Exiting Replay discards the session's orders and restores the live paper account view.

Hover or click **Drawing** to open the drawing tools. The ruler takes two points. Long and Short drawings start with a single click and a 2:1 reward-to-risk ratio. Drag the target and stop handles to adjust them. Select a drawing and choose **Settings** to change its labels, font size, placement, color, dashes, or right extension.

Open demo positions display dashed entry, stop, and target lines on their market chart. Drag the entry line to set a stop or target. Drag an existing stop or target line to move just that level. Long stops must be below the current price and targets above it. Short stops must be above the current price and targets below it. The pencil opens both protection fields. Leave a field blank to remove that level. Use **Pending orders** to cancel queued limit or trigger orders, or the trash buttons in **Order history** to hide settled entries while retaining their PnL.

## MCP status and price alerts

The **MCP** badge turns green after a local MCP client completes initialization. Open the badge to see the client names and copy the stdio configuration. A normally closed client is removed immediately. An interrupted client expires after its heartbeat stops.

Under **Alerts**, enter a price or choose **Pick price on chart**. To use a drawing, click it on the chart and then choose **Alerts → Use selected drawing**. Available conditions depend on the selected level or price range. Drawing alerts save the selected geometry at creation time. Each alert triggers once, using sampled live Binance prices while the chart tab is open. Enable desktop notifications from the panel if desired.
