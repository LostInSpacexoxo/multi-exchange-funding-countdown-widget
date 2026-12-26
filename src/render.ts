import { normalizeSymbol } from "./core.js";
export function renderWidgetHtml(
  options: { symbol?: string; fixture?: boolean } = {},
) {
  const symbol = normalizeSymbol(options.symbol ?? "BTC/USDT");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Funding clock • Perpetual futures</title>
<link rel="stylesheet" href="./widget.css">
</head>
<body class="funding-preview">
<script src="./widget.js" data-symbol="${symbol}" data-fixture="${options.fixture === true}"></script>
</body>
</html>\n`;
}
