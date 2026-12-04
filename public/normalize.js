export const nullableNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function normalizePool(item, includedByTypeAndId, now = Date.now()) {
  const attrs = item.attributes ?? {};
  const rel = item.relationships ?? {};
  const included = (key) => {
    const ref = rel[key]?.data;
    if (!ref?.id) return {};
    return includedByTypeAndId.get(`${ref.type}:${ref.id}`)?.attributes
      ?? includedByTypeAndId.get(ref.id)?.attributes
      ?? {};
  };
  const base = included('base_token');
  const quote = included('quote_token');
  const dex = included('dex');
  const created = attrs.pool_created_at ? new Date(attrs.pool_created_at) : null;
  return {
    id: item.id,
    name: attrs.name || `${base.symbol || 'Unknown'} / ${quote.symbol || 'Unknown'}`,
    address: attrs.address,
    dexId: rel.dex?.data?.id,
    dexName: dex.name || rel.dex?.data?.id,
    baseToken: { name: base.name, symbol: base.symbol, address: base.address },
    quoteToken: { name: quote.name, symbol: quote.symbol, address: quote.address },
    poolCreatedAt: attrs.pool_created_at,
    ageHours: created && !Number.isNaN(created) ? Math.max(0, (now - created.getTime()) / 3600000) : null,
    reserveUsd: nullableNumber(attrs.reserve_in_usd),
    fdvUsd: nullableNumber(attrs.fdv_usd),
    marketCapUsd: nullableNumber(attrs.market_cap_usd),
    baseTokenPriceUsd: nullableNumber(attrs.base_token_price_usd),
    priceChangePercentage: attrs.price_change_percentage ?? {},
    volumeUsd: attrs.volume_usd ?? {},
    transactions: attrs.transactions ?? {},
    tokenInfo: null,
    ohlcv: null,
  };
}

export function includedIndex(included = []) {
  const index = new Map();
  for (const item of included) {
    if (!item?.id) continue;
    index.set(item.id, item);
    if (item.type) index.set(`${item.type}:${item.id}`, item);
  }
  return index;
}
