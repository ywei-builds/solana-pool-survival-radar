// Fictional sample records shaped like the normalized live data.
// They are intentionally labelled SAMPLE in the UI and must never be presented as market data.
const hoursAgo = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
const candles = (base, drift, volatility, volume) => Array.from({ length: 48 }, (_, index) => {
  const wave = Math.sin(index / 5) * volatility;
  const close = base * (1 + drift * index + wave);
  const open = base * (1 + drift * Math.max(0, index - 1) + Math.sin((index - 1) / 5) * volatility);
  return [Math.floor(Date.now() / 1000) - (47 - index) * 1800, open, Math.max(open, close) * 1.012, Math.min(open, close) * 0.988, close, volume * (0.65 + ((index * 37) % 10) / 14)];
});

export const SAMPLE_POOLS = [
  {
    id: 'sample-resilient', name: 'ORBIT / SOL', address: 'SAMPLE_POOL_ORBIT_SOL', dexId: 'raydium', dexName: 'Raydium',
    baseToken: { name: 'Orbit Sample', symbol: 'ORBIT', address: 'SAMPLE_TOKEN_ORBIT' },
    quoteToken: { name: 'Wrapped SOL', symbol: 'SOL', address: 'So11111111111111111111111111111111111111112' },
    poolCreatedAt: hoursAgo(24 * 19), ageHours: 24 * 19, reserveUsd: 842000, fdvUsd: 6400000, marketCapUsd: 5100000,
    baseTokenPriceUsd: 0.0064, priceChangePercentage: { h1: 1.8, h6: 4.2, h24: 7.6 },
    volumeUsd: { h1: 18400, h6: 92000, h24: 286000 },
    transactions: { h24: { buys: 1840, sells: 1612, buyers: 1210, sellers: 1044 } },
    tokenInfo: { gt_score: 86, gt_verified: true, mint_authority: 'no', freeze_authority: 'no', is_honeypot: false, holders: { count: 18420, distribution_percentage: { top_10: '18.4', '11_20': '6.1', '21_40': '7.8', rest: '67.7' } } },
    ohlcv: candles(0.0059, 0.0016, 0.012, 6200),
  },
  {
    id: 'sample-watch', name: 'FERN / USDC', address: 'SAMPLE_POOL_FERN_USDC', dexId: 'orca', dexName: 'Orca',
    baseToken: { name: 'Fern Sample', symbol: 'FERN', address: 'SAMPLE_TOKEN_FERN' },
    quoteToken: { name: 'USD Coin', symbol: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
    poolCreatedAt: hoursAgo(76), ageHours: 76, reserveUsd: 118000, fdvUsd: 3900000, marketCapUsd: null,
    baseTokenPriceUsd: 0.0039, priceChangePercentage: { h1: -2.1, h6: 9.4, h24: 18.2 },
    volumeUsd: { h1: 9200, h6: 41000, h24: 96000 },
    transactions: { h24: { buys: 890, sells: 640, buyers: 611, sellers: 402 } },
    tokenInfo: { gt_score: 68, gt_verified: false, mint_authority: 'no', freeze_authority: 'no', is_honeypot: 'unknown', holders: { count: 3920, distribution_percentage: { top_10: '34.8', '11_20': '9.4', '21_40': '10.2', rest: '45.6' } } },
    ohlcv: candles(0.0033, 0.0035, 0.028, 2100),
  },
  {
    id: 'sample-fragile', name: 'MOONCAT / SOL', address: 'SAMPLE_POOL_MOONCAT_SOL', dexId: 'pump-fun', dexName: 'Pump.fun',
    baseToken: { name: 'Mooncat Sample', symbol: 'MOONCAT', address: 'SAMPLE_TOKEN_MOONCAT' },
    quoteToken: { name: 'Wrapped SOL', symbol: 'SOL', address: 'So11111111111111111111111111111111111111112' },
    poolCreatedAt: hoursAgo(3.4), ageHours: 3.4, reserveUsd: 6800, fdvUsd: 2400000, marketCapUsd: null,
    baseTokenPriceUsd: 0.0024, priceChangePercentage: { h1: 64.0, h6: 210.0, h24: 210.0 },
    volumeUsd: { h1: 88000, h6: 164000, h24: 164000 },
    transactions: { h24: { buys: 2400, sells: 780, buyers: 1900, sellers: 510 } },
    tokenInfo: { gt_score: 31, gt_verified: false, mint_authority: 'yes', freeze_authority: 'no', is_honeypot: 'unknown', holders: { count: 1180, distribution_percentage: { top_10: '58.6', '11_20': '12.1', '21_40': '9.0', rest: '20.3' } } },
    ohlcv: candles(0.0008, 0.018, 0.09, 3400),
  },
  {
    id: 'sample-steady', name: 'LEDGER / SOL', address: 'SAMPLE_POOL_LEDGER_SOL', dexId: 'meteora', dexName: 'Meteora',
    baseToken: { name: 'Ledger Sample', symbol: 'LEDGER', address: 'SAMPLE_TOKEN_LEDGER' },
    quoteToken: { name: 'Wrapped SOL', symbol: 'SOL', address: 'So11111111111111111111111111111111111111112' },
    poolCreatedAt: hoursAgo(24 * 9), ageHours: 24 * 9, reserveUsd: 365000, fdvUsd: 9800000, marketCapUsd: 7200000,
    baseTokenPriceUsd: 0.0098, priceChangePercentage: { h1: 0.4, h6: -1.7, h24: 2.9 },
    volumeUsd: { h1: 6100, h6: 33000, h24: 121000 },
    transactions: { h24: { buys: 760, sells: 721, buyers: 540, sellers: 501 } },
    tokenInfo: { gt_score: 79, gt_verified: true, mint_authority: 'no', freeze_authority: 'no', is_honeypot: false, holders: { count: 9210, distribution_percentage: { top_10: '24.2', '11_20': '7.4', '21_40': '8.6', rest: '59.8' } } },
    ohlcv: candles(0.0095, 0.0007, 0.009, 2600),
  },
  {
    id: 'sample-thin', name: 'PICO / SOL', address: 'SAMPLE_POOL_PICO_SOL', dexId: 'raydium', dexName: 'Raydium',
    baseToken: { name: 'Pico Sample', symbol: 'PICO', address: 'SAMPLE_TOKEN_PICO' },
    quoteToken: { name: 'Wrapped SOL', symbol: 'SOL', address: 'So11111111111111111111111111111111111111112' },
    poolCreatedAt: hoursAgo(31), ageHours: 31, reserveUsd: 18400, fdvUsd: 620000, marketCapUsd: null,
    baseTokenPriceUsd: 0.00062, priceChangePercentage: { h1: -8.4, h6: -19.0, h24: 12.0 },
    volumeUsd: { h1: 900, h6: 5200, h24: 14800 },
    transactions: { h24: { buys: 210, sells: 260, buyers: 151, sellers: 188 } },
    tokenInfo: { gt_score: 54, gt_verified: false, mint_authority: 'no', freeze_authority: 'yes', is_honeypot: 'unknown', holders: { count: 840, distribution_percentage: { top_10: '41.5', '11_20': '11.8', '21_40': '12.4', rest: '34.3' } } },
    ohlcv: candles(0.00055, 0.002, 0.045, 320),
  },
  {
    id: 'sample-newer', name: 'SIGNAL / USDC', address: 'SAMPLE_POOL_SIGNAL_USDC', dexId: 'orca', dexName: 'Orca',
    baseToken: { name: 'Signal Sample', symbol: 'SIGNAL', address: 'SAMPLE_TOKEN_SIGNAL' },
    quoteToken: { name: 'USD Coin', symbol: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
    poolCreatedAt: hoursAgo(14), ageHours: 14, reserveUsd: 74000, fdvUsd: 1750000, marketCapUsd: null,
    baseTokenPriceUsd: 0.00175, priceChangePercentage: { h1: 3.2, h6: 11.0, h24: 11.0 },
    volumeUsd: { h1: 4800, h6: 26000, h24: 26000 },
    transactions: { h24: { buys: 520, sells: 390, buyers: 388, sellers: 271 } },
    tokenInfo: { gt_score: 72, gt_verified: false, mint_authority: 'no', freeze_authority: 'no', is_honeypot: false, holders: { count: 2610, distribution_percentage: { top_10: '29.7', '11_20': '8.8', '21_40': '10.5', rest: '51.0' } } },
    ohlcv: candles(0.00155, 0.0026, 0.02, 560),
  },
];
