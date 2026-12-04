#!/usr/bin/env python3
"""Build a public, near-live CoinGecko snapshot for GitHub Pages.

The API key is read only from COINGECKO_API_KEY in CI, or data is fetched
through a local secure connector helper. The key is never written to disk.
"""
import json
import os
import statistics
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "live-snapshot.json"
BASE = "https://pro-api.coingecko.com/api/v3"
INCLUDE = "base_token,quote_token,dex,network"


def api_get(path, params=None):
    key = os.environ.get("COINGECKO_API_KEY")
    if not key:
        raise RuntimeError("COINGECKO_API_KEY is not set")
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "x-cg-pro-api-key": key},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def helper_get(args):
    helper = os.environ.get("COINGECKO_CONNECTOR_HELPER")
    if not helper:
        raise RuntimeError("Set COINGECKO_API_KEY or COINGECKO_CONNECTOR_HELPER")
    result = subprocess.run(
        [sys.executable, helper, *args],
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    return json.loads(result.stdout)


def fetch_pools(source, min_liquidity=0, min_age=0, max_age=100000, page=1):
    if os.environ.get("COINGECKO_API_KEY"):
        if source == "new":
            return api_get("/onchain/networks/solana/new_pools", {"include": INCLUDE, "page": page})
        if source == "trending":
            return api_get(
                "/onchain/networks/solana/trending_pools",
                {"include": INCLUDE, "page": page, "duration": "24h"},
            )
        params = {
            "networks": "solana",
            "include": INCLUDE,
            "page": page,
            "sort": "pool_created_at_desc",
            "reserve_in_usd_min": min_liquidity,
        }
        if max_age < 100000:
            params["pool_created_hour_max"] = max_age
        if min_age > 0:
            params["pool_created_hour_min"] = min_age
        return api_get("/onchain/pools/megafilter", params)
    return helper_get(
        [
            "pools",
            "--source",
            source,
            "--min-liquidity",
            str(min_liquidity),
            "--min-age-hours",
            str(min_age),
            "--max-age-hours",
            str(max_age),
            "--page",
            str(page),
        ]
    )


def fetch_token_info(address):
    if os.environ.get("COINGECKO_API_KEY"):
        return api_get(f"/onchain/networks/solana/tokens/{address}/info")
    return helper_get(["token-info", "--address", address])


def fetch_ohlcv(pool):
    if os.environ.get("COINGECKO_API_KEY"):
        return api_get(
            f"/onchain/networks/solana/pools/{pool}/ohlcv/minute",
            {"aggregate": 15, "limit": 96, "currency": "usd", "token": "base"},
        )
    return helper_get(["ohlcv", "--pool", pool])


def included_map(payload):
    return {item.get("id"): item for item in payload.get("included", []) if isinstance(item, dict)}


def base_token_address(row, included):
    ref = (((row.get("relationships") or {}).get("base_token") or {}).get("data") or {})
    item = included.get(ref.get("id")) or {}
    return (item.get("attributes") or {}).get("address")


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def cohort_stats(label, min_age, max_age):
    rows = []
    seen = set()
    for page in range(1, 6):
        payload = fetch_pools("megafilter", min_liquidity=0, min_age=min_age, max_age=max_age, page=page)
        for row in payload.get("data", []):
            if row.get("id") not in seen:
                seen.add(row.get("id"))
                rows.append(row)
    reserves = [number((r.get("attributes") or {}).get("reserve_in_usd")) for r in rows]
    reserves = [value for value in reserves if value is not None]
    volumes = [
        number(((r.get("attributes") or {}).get("volume_usd") or {}).get("h24"))
        for r in rows
    ]
    volumes = [value for value in volumes if value is not None]
    return {
        "label": label,
        "min_age_hours": min_age,
        "max_age_hours": max_age,
        "sample_size": len(rows),
        "median_reserve_usd": statistics.median(reserves) if reserves else None,
        "share_reserve_gte_25000": (
            sum(value >= 25000 for value in reserves) / len(reserves) if reserves else None
        ),
        "median_volume_h24_usd": statistics.median(volumes) if volumes else None,
    }


def money(value):
    if value is None:
        return "n/a"
    if abs(value) >= 1000:
        return f"${value / 1000:.1f}k"
    return f"${value:.0f}"


def build_insight(cohorts):
    young, mid, older = cohorts[0], cohorts[2], cohorts[-1]
    return (
        f"Liquidity evaporates fast on Solana: median 24h volume was "
        f"{money(young['median_volume_h24_usd'])} for sampled pools under 24h, but "
        f"{money(mid['median_volume_h24_usd'])} at 3-7d and {money(older['median_volume_h24_usd'])} at 7-30d. "
        f"Only {young['share_reserve_gte_25000']:.0%} of the youngest sample held at least $25k reserve, "
        f"versus {older['share_reserve_gte_25000']:.0%} of the 7-30d sample. "
        "Age-cohort sample proxy, not a tracked survival rate."
    )

def main():
    sources = {
        "megafilter": fetch_pools("megafilter", min_liquidity=1000, max_age=720),
        "new": fetch_pools("new"),
        "trending": fetch_pools("trending"),
    }

    token_addresses = []
    pool_rows = []
    for payload in sources.values():
        included = included_map(payload)
        for row in payload.get("data", []):
            pool_rows.append(row)
            address = base_token_address(row, included)
            if address and address not in token_addresses:
                token_addresses.append(address)

    token_info = {}
    for address in token_addresses[:18]:
        try:
            payload = fetch_token_info(address)
            attrs = ((payload.get("data") or {}).get("attributes") or {})
            if attrs:
                token_info[address] = attrs
        except Exception as error:  # keep snapshot build resilient
            print(f"token-info skipped for {address}: {error}", file=sys.stderr)

    ohlcv = {}
    ranked_pools = sorted(
        pool_rows,
        key=lambda row: number((row.get("attributes") or {}).get("reserve_in_usd")) or 0,
        reverse=True,
    )
    seen_pools = set()
    for row in ranked_pools:
        address = (row.get("attributes") or {}).get("address")
        if not address or address in seen_pools:
            continue
        seen_pools.add(address)
        if len(ohlcv) >= 12:
            break
        try:
            payload = fetch_ohlcv(address)
            candles = (((payload.get("data") or {}).get("attributes") or {}).get("ohlcv_list") or [])
            if candles:
                ohlcv[address] = candles
        except Exception as error:
            print(f"ohlcv skipped for {address}: {error}", file=sys.stderr)

    cohorts = [
        cohort_stats("0-24h", 0, 24),
        cohort_stats("1-3d", 24, 72),
        cohort_stats("3-7d", 72, 168),
        cohort_stats("7-30d", 168, 720),
    ]

    snapshot = {
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "network": "solana",
        "source": "CoinGecko Onchain API",
        "refresh_cadence_minutes": 30,
        "sources": sources,
        "token_info": token_info,
        "ohlcv": ohlcv,
        "cohorts": cohorts,
        "insight": build_insight(cohorts),
        "method_note": (
            "Cohorts are the newest 100 Megafilter pools returned in each age bucket. "
            "This is an age-cohort liquidity profile/proxy, not a tracked survival rate."
        ),
    }
    OUT.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {OUT} at {snapshot['generated_at']} "
        f"({sum(len(p.get('data', [])) for p in sources.values())} source rows, "
        f"{len(token_info)} token-info, {len(ohlcv)} ohlcv)"
    )
    print(snapshot["insight"])


if __name__ == "__main__":
    main()
