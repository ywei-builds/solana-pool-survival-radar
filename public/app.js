import { SAMPLE_POOLS } from './sample-data.js';
import { scorePool, buildReport } from './scoring.js';
import { normalizePool, includedIndex, nullableNumber } from './normalize.js';

const els = {
  modeBadge: document.querySelector('#modeBadge'),
  summaryCount: document.querySelector('#summaryCount'),
  summaryLiquidity: document.querySelector('#summaryLiquidity'),
  summaryScore: document.querySelector('#summaryScore'),
  summaryFragile: document.querySelector('#summaryFragile'),
  summarySource: document.querySelector('#summarySource'),
  source: document.querySelector('#sourceSelect'),
  liquidity: document.querySelector('#liquiditySelect'),
  age: document.querySelector('#ageSelect'),
  sort: document.querySelector('#sortSelect'),
  search: document.querySelector('#searchInput'),
  refresh: document.querySelector('#refreshButton'),
  status: document.querySelector('#statusLine'),
  grid: document.querySelector('#poolGrid'),
  empty: document.querySelector('#emptyState'),
  report: document.querySelector('#reportContent'),
  cohortPanel: document.querySelector('#cohortPanel'),
  cohortInsight: document.querySelector('#cohortInsight'),
  cohortNote: document.querySelector('#cohortNote'),
  cohortGrid: document.querySelector('#cohortGrid'),
  copyInsight: document.querySelector('#copyInsight'),
};

let mode = 'SAMPLE MODE';
let pools = [];
let selectedId = null;
let snapshot = null;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const num = nullableNumber;
const money = (value) => {
  const parsed = num(value);
  if (parsed === null) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: Math.abs(parsed) >= 100000 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(parsed) >= 100000 ? 2 : 0 }).format(parsed);
};
const compact = (value) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const ageLabel = (hours) => hours === null ? '—' : hours < 48 ? `${hours.toFixed(1)}h` : `${(hours / 24).toFixed(1)}d`;
const median = (values) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

async function fetchJson(path) {
  const response = await fetch(path, { headers: { accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

async function enrichTokenInfo(pool) {
  if (!pool.baseToken?.address || pool.tokenInfo) return pool;
  try {
    const payload = await fetchJson(`/api/token-info?address=${encodeURIComponent(pool.baseToken.address)}`);
    pool.tokenInfo = payload.data?.attributes ?? null;
  } catch {
    pool.tokenInfo = null;
  }
  return pool;
}

async function loadLivePools() {
  const params = new URLSearchParams({
    source: els.source.value,
    minLiquidity: els.liquidity.value,
    maxAgeHours: els.age.value,
  });
  const payload = await fetchJson(`/api/pools?${params}`);
  const includedById = includedIndex(payload.included ?? []);
  const normalized = (payload.data ?? []).map((item) => normalizePool(item, includedById));
  // Token Info carries holder distribution and safety fields. Enrich the
  // preliminary top 12 so the pools users see first have the richest evidence.
  const enrichmentTargets = [...normalized]
    .sort((a, b) => scorePool(b).score - scorePool(a).score)
    .slice(0, 12);
  await Promise.all(enrichmentTargets.map(enrichTokenInfo));
  return normalized;
}

function filteredPools() {
  const minLiquidity = Number(els.liquidity.value);
  const maxAge = Number(els.age.value);
  const query = els.search.value.trim().toLowerCase();
  const scored = pools.map((pool) => ({ pool, scored: scorePool(pool) }));
  const filtered = scored.filter(({ pool }) => {
    if ((pool.reserveUsd ?? 0) < minLiquidity) return false;
    if (pool.ageHours !== null && pool.ageHours > maxAge) return false;
    if (!query) return true;
    return [pool.name, pool.dexName, pool.address, pool.baseToken?.symbol, pool.baseToken?.address]
      .some((value) => String(value ?? '').toLowerCase().includes(query));
  });
  const sorters = {
    score: (a, b) => b.scored.score - a.scored.score,
    liquidity: (a, b) => (b.pool.reserveUsd ?? 0) - (a.pool.reserveUsd ?? 0),
    volume: (a, b) => Number(b.pool.volumeUsd?.h24 ?? 0) - Number(a.pool.volumeUsd?.h24 ?? 0),
    newest: (a, b) => (a.pool.ageHours ?? Infinity) - (b.pool.ageHours ?? Infinity),
  };
  return filtered.sort(sorters[els.sort.value] ?? sorters.score);
}

function renderSummary(rows) {
  els.summaryCount.textContent = `${rows.length} pools`;
  els.summaryLiquidity.textContent = money(median(rows.map(({ pool }) => pool.reserveUsd)));
  const score = median(rows.map(({ scored }) => scored.score));
  els.summaryScore.textContent = score === null ? '—' : `${Math.round(score)}/100`;
  els.summaryFragile.textContent = String(rows.filter(({ scored }) => scored.tone === 'fragile').length);
  els.summarySource.textContent = mode === 'LIVE MODE'
    ? 'Live Solana pool data from CoinGecko Onchain API. Scores are explanatory, not predictive.'
    : mode === 'LIVE SNAPSHOT'
      ? `Real CoinGecko snapshot generated ${snapshotAgeLabel()}. Refreshed every 30 minutes when the GitHub secret is configured.`
      : 'Clearly labelled fictional sample data. Add an API key to load live CoinGecko data.';
  els.modeBadge.textContent = mode;
  els.modeBadge.className = `mode-badge ${mode === 'SAMPLE MODE' ? 'sample' : 'live'}`;
}

function renderGrid(rows) {
  els.empty.hidden = rows.length > 0;
  els.grid.innerHTML = rows.map(({ pool, scored }) => `
    <button type="button" class="pool-card ${pool.id === selectedId ? 'selected' : ''}" data-pool-id="${escapeHtml(pool.id)}" aria-pressed="${pool.id === selectedId}">
      <div class="pool-card-top">
        <div>
          <div class="pool-name">${escapeHtml(pool.name)}</div>
          <div class="pool-meta">${escapeHtml(pool.dexName || 'Unknown DEX')} · ${ageLabel(pool.ageHours)} old · ${scored.confidence}% data confidence</div>
        </div>
        <div class="score-ring ${scored.tone}" style="--score:${scored.score}" aria-label="Survival score ${scored.score} out of 100"><span>${scored.score}</span></div>
      </div>
      <span class="risk-label ${scored.tone}">${scored.label}</span>
      <div class="metrics">
        <div class="metric"><span>Liquidity</span><strong>${money(pool.reserveUsd)}</strong></div>
        <div class="metric"><span>24h volume</span><strong>${money(pool.volumeUsd?.h24)}</strong></div>
        <div class="metric"><span>FDV</span><strong>${money(pool.fdvUsd)}</strong></div>
        <div class="metric"><span>24h buys</span><strong>${compact(pool.transactions?.h24?.buys)}</strong></div>
        <div class="metric"><span>24h sells</span><strong>${compact(pool.transactions?.h24?.sells)}</strong></div>
        <div class="metric"><span>Top 10 holders</span><strong>${pool.tokenInfo?.holders?.distribution_percentage?.top_10 != null ? `${Number(pool.tokenInfo.holders.distribution_percentage.top_10).toFixed(1)}%` : '—'}</strong></div>
      </div>
      <div class="flags">${scored.flags.slice(0, 3).map((flag) => `<span class="flag ${flag.tone}">${escapeHtml(flag.text)}</span>`).join('')}</div>
    </button>`).join('');
  els.grid.querySelectorAll('[data-pool-id]').forEach((card) => {
    card.addEventListener('click', () => selectPool(card.dataset.poolId, true));
  });
}

function drawSparkline(canvas, ohlcv) {
  if (!canvas || !Array.isArray(ohlcv) || ohlcv.length < 2) return;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 520;
  const height = 110;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const closes = ohlcv.map((candle) => Number(candle[4])).filter(Number.isFinite);
  const volumes = ohlcv.map((candle) => Number(candle[5])).filter(Number.isFinite);
  if (closes.length < 2) return;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || max || 1;
  const maxVolume = Math.max(...volumes, 1);
  ctx.clearRect(0, 0, width, height);
  ohlcv.forEach((candle, index) => {
    const x = 8 + index * ((width - 16) / Math.max(1, ohlcv.length - 1));
    const barHeight = (Number(candle[5]) / maxVolume) * 28;
    ctx.fillStyle = 'rgba(216,255,114,.28)';
    ctx.fillRect(x - 2, height - barHeight - 6, 4, barHeight);
  });
  ctx.beginPath();
  closes.forEach((close, index) => {
    const x = 8 + index * ((width - 16) / (closes.length - 1));
    const y = 12 + (1 - (close - min) / range) * 62;
    if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#d8ff72';
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

async function ensureOhlcv(pool) {
  if (pool.ohlcv || mode !== 'LIVE MODE' || !pool.address) return;
  try {
    const payload = await fetchJson(`/api/ohlcv?pool=${encodeURIComponent(pool.address)}&timeframe=minute&aggregate=15&limit=96`);
    pool.ohlcv = payload.data?.attributes?.ohlcv_list ?? null;
  } catch {
    pool.ohlcv = null;
  }
}

async function renderReport(row) {
  if (!row) {
    els.report.innerHTML = '<p class="eyebrow">POOL REPORT</p><h2>No pool selected</h2><p class="report-subtitle">Adjust the filters to see a report.</p>';
    return;
  }
  const { pool, scored } = row;
  const holders = pool.tokenInfo?.holders?.distribution_percentage;
  const holderHtml = holders ? `
    <h3>Holder distribution</h3>
    <div class="holder-bar" aria-label="Holder distribution">
      <i style="width:${Number(holders.top_10 || 0)}%"></i>
      <i style="width:${Number(holders['11_20'] || 0)}%"></i>
      <i style="width:${Number(holders['21_40'] || 0)}%"></i>
      <i style="width:${Number(holders.rest || 0)}%"></i>
    </div>
    <div class="legend"><span>Top 10 ${Number(holders.top_10 || 0).toFixed(1)}%</span><span>11–20 ${Number(holders['11_20'] || 0).toFixed(1)}%</span><span>21–40 ${Number(holders['21_40'] || 0).toFixed(1)}%</span><span>Rest ${Number(holders.rest || 0).toFixed(1)}%</span></div>` : '<p class="disclaimer">Holder distribution unavailable for this pool.</p>';

  els.report.innerHTML = `
    <p class="eyebrow">${mode} · POOL REPORT</p>
    <h2>${escapeHtml(pool.name)}</h2>
    <p class="report-subtitle">${escapeHtml(pool.dexName || 'Unknown DEX')} · ${escapeHtml(pool.address || '')}</p>
    <div class="report-score"><strong>${scored.score}</strong><span>/100<br>${scored.label} · ${scored.confidence}% data confidence</span></div>
    <div class="breakdown">
      ${scored.components.map((item) => `
        <div class="breakdown-row">
          <span>${escapeHtml(item.label)}<br><small>${escapeHtml(item.evidence)}</small></span>
          <strong>${item.ratio === null ? '—' : Math.round(item.ratio * 100)}</strong>
          <div class="bar"><i style="width:${item.ratio === null ? 0 : item.ratio * 100}%"></i></div>
        </div>`).join('')}
    </div>
    <div class="report-grid">
      <div><span>Liquidity</span><strong>${money(pool.reserveUsd)}</strong></div>
      <div><span>24h volume</span><strong>${money(pool.volumeUsd?.h24)}</strong></div>
      <div><span>FDV</span><strong>${money(pool.fdvUsd)}</strong></div>
      <div><span>Pool age</span><strong>${ageLabel(pool.ageHours)}</strong></div>
      <div><span>GT Score</span><strong>${pool.tokenInfo?.gt_score != null ? Number(pool.tokenInfo.gt_score).toFixed(0) : '—'}</strong></div>
      <div><span>Holders</span><strong>${compact(pool.tokenInfo?.holders?.count)}</strong></div>
    </div>
    ${holderHtml}
    <h3>Price & volume path</h3>
    <canvas class="sparkline" id="sparkline" aria-label="Pool price and volume sparkline"></canvas>
    <div class="flags">${scored.flags.map((flag) => `<span class="flag ${flag.tone}">${escapeHtml(flag.text)}</span>`).join('')}</div>
    <div class="report-actions">
      <button type="button" id="copyReport">Copy report</button>
      <button type="button" class="secondary" id="downloadReport">Download .md</button>
    </div>
    <p class="disclaimer">This score summarizes observable pool structure. It cannot detect every rug, exploit, wash-trading scheme or future liquidity removal.</p>`;

  await ensureOhlcv(pool);
  drawSparkline(document.querySelector('#sparkline'), pool.ohlcv);
  if (!pool.ohlcv) {
    const canvas = document.querySelector('#sparkline');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      ctx.font = '14px system-ui';
      ctx.fillText(mode !== 'SAMPLE MODE' ? (pool.ohlcv?.length === 1 ? 'Only one OHLCV candle so far — pool is very new' : 'OHLCV unavailable for this pool') : 'Sample price path unavailable', 16, 58);
    }
  }

  const reportText = buildReport(pool, scored, mode);
  document.querySelector('#copyReport')?.addEventListener('click', async (event) => {
    await navigator.clipboard.writeText(reportText);
    event.currentTarget.textContent = 'Copied';
  });
  document.querySelector('#downloadReport')?.addEventListener('click', () => {
    const blob = new Blob([reportText], { type: 'text/markdown' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${pool.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-survival-report.md`;
    link.click();
    URL.revokeObjectURL(link.href);
  });
}

async function selectPool(id, scroll = false) {
  selectedId = id;
  const rows = filteredPools();
  renderGrid(rows);
  await renderReport(rows.find(({ pool }) => pool.id === id) ?? rows[0]);
  if (scroll && window.innerWidth < 1050) document.querySelector('#report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function render() {
  const rows = filteredPools();
  if (!rows.some(({ pool }) => pool.id === selectedId)) selectedId = rows[0]?.pool.id ?? null;
  renderSummary(rows);
  renderGrid(rows);
  await renderReport(rows.find(({ pool }) => pool.id === selectedId) ?? rows[0]);
}

function snapshotAgeLabel() {
  if (!snapshot?.generated_at) return 'at an unknown time';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(snapshot.generated_at).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function snapshotPools() {
  const payload = snapshot?.sources?.[els.source.value] ?? { data: [], included: [] };
  const includedById = includedIndex(payload.included ?? []);
  return (payload.data ?? []).map((item) => {
    const pool = normalizePool(item, includedById);
    pool.tokenInfo = snapshot.token_info?.[pool.baseToken?.address] ?? null;
    pool.ohlcv = snapshot.ohlcv?.[pool.address] ?? null;
    return pool;
  });
}

function renderCohorts() {
  const cohorts = snapshot?.cohorts ?? [];
  els.cohortPanel.hidden = !cohorts.length;
  if (!cohorts.length) return;
  els.cohortInsight.textContent = snapshot.insight ?? '';
  els.cohortNote.textContent = `${snapshot.method_note ?? ''} Generated ${snapshot.generated_at} · Data by CoinGecko.`;
  els.cohortGrid.innerHTML = cohorts.map((cohort) => `
    <article class="cohort-card">
      <strong>${escapeHtml(cohort.label)}</strong>
      <span>${cohort.sample_size} sampled pools</span>
      <span>Median reserve: ${money(cohort.median_reserve_usd)}</span>
      <span>Reserve ≥ $25k: ${cohort.share_reserve_gte_25000 == null ? '—' : `${Math.round(cohort.share_reserve_gte_25000 * 100)}%`}</span>
      <span>Median 24h volume: ${money(cohort.median_volume_h24_usd)}</span>
    </article>`).join('');
}

async function loadSnapshot(force = false) {
  if (snapshot && !force) return snapshot;
  const response = await fetch(`./live-snapshot.json${force ? `?t=${Date.now()}` : ''}`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`snapshot ${response.status}`);
  snapshot = await response.json();
  return snapshot;
}


async function load(forceSnapshot = false) {
  els.refresh.disabled = true;
  els.status.textContent = 'Loading Solana pool data…';
  try {
    const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (isLocal) {
      const status = await fetchJson('/api/status').catch(() => ({ live: false }));
      if (status.live) {
        mode = 'LIVE MODE';
        pools = await loadLivePools();
        els.status.textContent = `Live data loaded · ${pools.length} pools returned · ${new Date().toLocaleTimeString()}`;
        renderCohorts();
        return;
      }
    }
    await loadSnapshot(forceSnapshot);
    mode = 'LIVE SNAPSHOT';
    pools = snapshotPools();
    els.status.textContent = `Real CoinGecko snapshot · generated ${snapshotAgeLabel()} · ${pools.length} pools in this source · Data by CoinGecko`;
  } catch (error) {
    mode = 'SAMPLE MODE';
    snapshot = null;
    pools = structuredClone(SAMPLE_POOLS);
    els.status.textContent = `Live snapshot unavailable (${error.message}). Showing clearly labelled sample data instead.`;
  } finally {
    els.refresh.disabled = false;
    renderCohorts();
    await render();
  }
}

[els.source, els.liquidity, els.age].forEach((control) => control.addEventListener('change', load));
els.sort.addEventListener('change', render);
els.search.addEventListener('input', render);
els.refresh.addEventListener('click', () => load(true));
els.copyInsight?.addEventListener('click', async (event) => { await navigator.clipboard.writeText(snapshot?.insight ?? ''); event.currentTarget.textContent = 'Copied'; });

load();
