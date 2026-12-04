const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const finite = (value) => value === null || value === undefined || value === '' ? null : (Number.isFinite(Number(value)) ? Number(value) : null);

function logScore(value, floor, ceiling) {
  if (!finite(value) || value <= 0) return null;
  return clamp((Math.log10(value) - Math.log10(floor)) / (Math.log10(ceiling) - Math.log10(floor)));
}

function component(key, label, weight, ratio, evidence) {
  return { key, label, weight, ratio: ratio === null ? null : clamp(ratio), evidence };
}

export function scorePool(pool) {
  const liquidity = finite(pool.reserveUsd);
  const volume24h = finite(pool.volumeUsd?.h24);
  const fdv = finite(pool.fdvUsd);
  const ageHours = finite(pool.ageHours);
  const tx24 = pool.transactions?.h24 ?? {};
  const buys = finite(tx24.buys);
  const sells = finite(tx24.sells);
  const buyers = finite(tx24.buyers);
  const sellers = finite(tx24.sellers);
  const info = pool.tokenInfo ?? {};
  const top10 = finite(info.holders?.distribution_percentage?.top_10);
  const gtScore = finite(info.gt_score);

  const liquidityRatio = logScore(liquidity, 1_000, 1_000_000);

  let activityRatio = null;
  let activityEvidence = '24h volume unavailable';
  if (liquidity > 0 && volume24h !== null) {
    const turnover = volume24h / liquidity;
    // Peak around 0.35x daily turnover; penalize both dead pools and extreme churn.
    const turnoverScore = clamp(1 - Math.abs(Math.log10(Math.max(turnover, 0.001) / 0.35)) / 1.65);
    const txCount = (buys ?? 0) + (sells ?? 0);
    const breadthScore = logScore(txCount, 10, 5_000) ?? 0;
    activityRatio = turnoverScore * 0.68 + breadthScore * 0.32;
    activityEvidence = `${turnover.toFixed(2)}× liquidity traded in 24h · ${txCount.toLocaleString()} txs`;
  }

  const ageRatio = ageHours === null ? null : clamp(Math.log10(ageHours + 1) / Math.log10(24 * 30 + 1));

  let balanceRatio = null;
  let balanceEvidence = 'Buy/sell counts unavailable';
  if (buys !== null && sells !== null && buys + sells > 0) {
    const buyShare = buys / (buys + sells);
    balanceRatio = clamp(1 - Math.abs(buyShare - 0.5) * 1.7);
    balanceEvidence = `${Math.round(buyShare * 100)}% buys · ${buyers ?? '—'} buyers / ${sellers ?? '—'} sellers`;
  }

  let fdvRatio = null;
  let fdvEvidence = 'FDV unavailable';
  if (liquidity > 0 && fdv !== null && fdv > 0) {
    const pressure = fdv / liquidity;
    fdvRatio = clamp(1 - (Math.log10(Math.max(pressure, 1)) / Math.log10(1_000)));
    fdvEvidence = `FDV is ${pressure.toFixed(1)}× pool liquidity`;
  }

  let holderRatio = null;
  let holderEvidence = 'Holder distribution unavailable';
  if (top10 !== null) {
    holderRatio = clamp(1 - Math.max(0, top10 - 15) / 70);
    holderEvidence = `Top 10 holders control ${top10.toFixed(1)}%`;
  }

  let safetyRatio = null;
  const safetyNotes = [];
  if (gtScore !== null) {
    safetyRatio = clamp(gtScore / 100);
    safetyNotes.push(`GT Score ${gtScore.toFixed(0)}/100`);
  }
  const authorityPenalty = (info.mint_authority === 'yes' ? 0.18 : 0) + (info.freeze_authority === 'yes' ? 0.18 : 0);
  safetyNotes.push(`mint authority: ${info.mint_authority ?? 'unknown'}`);
  safetyNotes.push(`freeze authority: ${info.freeze_authority ?? 'unknown'}`);
  if (info.is_honeypot === true) {
    safetyRatio = 0;
    safetyNotes.push('honeypot flagged');
  } else if (info.is_honeypot === false) {
    safetyRatio = clamp((safetyRatio ?? 0.65) + 0.08);
    safetyNotes.push('honeypot check passed');
  } else if (info.is_honeypot === 'unknown') {
    safetyNotes.push('honeypot status unknown');
  }
  if (safetyRatio !== null) safetyRatio = clamp(safetyRatio - authorityPenalty);

  const components = [
    component('liquidity', 'Liquidity depth', 25, liquidityRatio, liquidity ? `$${Math.round(liquidity).toLocaleString()} reserve` : 'Reserve unavailable'),
    component('activity', 'Real activity', 20, activityRatio, activityEvidence),
    component('age', 'Time survived', 15, ageRatio, ageHours === null ? 'Pool age unavailable' : `${ageHours < 48 ? `${ageHours.toFixed(1)} hours` : `${(ageHours / 24).toFixed(1)} days`} old`),
    component('balance', 'Buy/sell balance', 10, balanceRatio, balanceEvidence),
    component('fdv', 'FDV pressure', 10, fdvRatio, fdvEvidence),
    component('holders', 'Holder concentration', 10, holderRatio, holderEvidence),
    component('safety', 'Safety signals', 10, safetyRatio, safetyNotes.join(' · ') || 'Token safety data unavailable'),
  ];

  const available = components.filter((item) => item.ratio !== null);
  const availableWeight = available.reduce((sum, item) => sum + item.weight, 0);
  const score = availableWeight
    ? Math.round(available.reduce((sum, item) => sum + item.ratio * item.weight, 0) / availableWeight * 100)
    : 0;
  const confidence = Math.round(availableWeight);
  const label = score >= 72 ? 'Resilient' : score >= 52 ? 'Watch' : 'Fragile';
  const tone = score >= 72 ? 'resilient' : score >= 52 ? 'watch' : 'fragile';

  const flags = [];
  if (liquidity !== null && liquidity < 10_000) flags.push({ text: 'Thin liquidity', tone: 'bad' });
  if (ageHours !== null && ageHours < 6) flags.push({ text: 'Under 6h old', tone: 'bad' });
  if (top10 !== null && top10 > 45) flags.push({ text: 'Concentrated holders', tone: 'bad' });
  if (info.mint_authority === 'yes') flags.push({ text: 'Mint authority active', tone: 'bad' });
  if (info.freeze_authority === 'yes') flags.push({ text: 'Freeze authority active', tone: 'bad' });
  if (info.is_honeypot === true) flags.push({ text: 'Honeypot flagged', tone: 'bad' });
  if (gtScore !== null && gtScore >= 75) flags.push({ text: 'GT Score 75+', tone: 'good' });
  if (liquidity !== null && liquidity >= 250_000) flags.push({ text: 'Deep liquidity', tone: 'good' });
  if (!flags.length) flags.push({ text: 'No hard red flag in available data', tone: 'good' });

  return { score, label, tone, confidence, components, flags };
}

export function buildReport(pool, scored, mode) {
  const lines = [
    `# Solana Pool Survival Report — ${pool.name}`,
    '',
    `Mode: ${mode}`,
    `Survival score: ${scored.score}/100 (${scored.label})`,
    `Data confidence: ${scored.confidence}% of scoring weight available`,
    `DEX: ${pool.dexName || pool.dexId || 'Unknown'}`,
    `Pool address: ${pool.address}`,
    `Base token: ${pool.baseToken?.symbol || 'Unknown'} (${pool.baseToken?.address || 'address unavailable'})`,
    '',
    '## Evidence',
    ...scored.components.map((item) => `- ${item.label}: ${item.ratio === null ? 'unavailable' : `${Math.round(item.ratio * 100)}/100`} — ${item.evidence}`),
    '',
    '## Flags',
    ...scored.flags.map((flag) => `- ${flag.text}`),
    '',
    'Data by CoinGecko API / GeckoTerminal. Educational analytics only — not a trading signal or safety guarantee.',
  ];
  return lines.join('\n');
}
