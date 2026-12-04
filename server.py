#!/usr/bin/env python3
"""Local static server + CoinGecko proxy for Solana Pool Survival Radar.

The API key is read only from COINGECKO_API_KEY (or a local, gitignored .env).
It is never sent to the browser.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
SOLANA_ADDRESS = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
CACHE: dict[str, tuple[float, int, bytes]] = {}
CACHE_TTL_SECONDS = 30


def load_dotenv() -> None:
    env_file = ROOT / ".env"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()


def connector_helper() -> Path | None:
    raw = os.environ.get("COINGECKO_CONNECTOR_HELPER", "").strip()
    if not raw:
        return None
    path = Path(raw).expanduser()
    return path if path.is_file() else None


def api_config() -> tuple[str, str, str] | None:
    key = os.environ.get("COINGECKO_API_KEY", "").strip()
    if not key:
        return None
    plan = os.environ.get("COINGECKO_API_PLAN", "analyst").strip().lower()
    if plan == "demo":
        return key, "https://api.coingecko.com/api/v3", "x-cg-demo-api-key"
    # Analyst, Lite, Pro and Enterprise keys use the Pro API host/header.
    return key, "https://pro-api.coingecko.com/api/v3", "x-cg-pro-api-key"


def bounded_number(value: str | None, default: float, minimum: float, maximum: float) -> float:
    try:
        parsed = float(value) if value is not None else default
    except ValueError:
        parsed = default
    return min(maximum, max(minimum, parsed))


class Handler(SimpleHTTPRequestHandler):
    server_version = "PoolSurvivalRadar/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def log_message(self, format: str, *args) -> None:
        print(f"{self.address_string()} - {format % args}")

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def upstream(self, path: str, params: dict[str, str]) -> None:
        helper = connector_helper()
        if helper:
            command = None
            if path == "/onchain/pools/megafilter":
                command = [sys.executable, str(helper), "pools", "--source", "megafilter",
                           "--min-liquidity", params.get("reserve_in_usd_min", "0"),
                           "--max-age-hours", params.get("pool_created_hour_max", "100000")]
            elif path == "/onchain/networks/solana/new_pools":
                command = [sys.executable, str(helper), "pools", "--source", "new"]
            elif path == "/onchain/networks/solana/trending_pools":
                command = [sys.executable, str(helper), "pools", "--source", "trending"]
            elif path.startswith("/onchain/networks/solana/tokens/") and path.endswith("/info"):
                command = [sys.executable, str(helper), "token-info", "--address", path.split("/")[-2]]
            elif "/ohlcv/" in path:
                command = [sys.executable, str(helper), "ohlcv", "--pool", path.split("/")[-3]]
            if command:
                cache_key = "connector:" + " ".join(command[2:])
                cached = CACHE.get(cache_key)
                if cached and time.time() - cached[0] < CACHE_TTL_SECONDS:
                    _, status, body = cached
                else:
                    try:
                        completed = subprocess.run(command, capture_output=True, timeout=30, check=False)
                    except (OSError, subprocess.TimeoutExpired) as error:
                        self.send_json(502, {"error": f"CoinGecko connector helper failed: {error}"})
                        return
                    status = 200 if completed.returncode == 0 else 502
                    body = completed.stdout if status == 200 else json.dumps(
                        {"error": "CoinGecko connector helper request failed"}
                    ).encode("utf-8")
                    if status == 200:
                        CACHE[cache_key] = (time.time(), status, body)
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
        config = api_config()
        if not config:
            self.send_json(503, {"error": "COINGECKO_API_KEY is not configured"})
            return
        key, base_url, header = config
        query = urllib.parse.urlencode(params)
        url = f"{base_url}{path}?{query}" if query else f"{base_url}{path}"
        cached = CACHE.get(url)
        if cached and time.time() - cached[0] < CACHE_TTL_SECONDS:
            _, status, body = cached
        else:
            request = urllib.request.Request(
                url,
                headers={"accept": "application/json", header: key, "user-agent": "solana-pool-survival-radar/1.0"},
            )
            try:
                with urllib.request.urlopen(request, timeout=20) as response:
                    status = response.status
                    body = response.read()
            except urllib.error.HTTPError as error:
                status = error.code
                body = error.read()
            except (urllib.error.URLError, TimeoutError) as error:
                self.send_json(502, {"error": f"CoinGecko request failed: {error}"})
                return
            if status == 200:
                CACHE[url] = (time.time(), status, body)

        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 - stdlib handler API
        parsed = urllib.parse.urlparse(self.path)
        query = {key: values[0] for key, values in urllib.parse.parse_qs(parsed.query).items()}

        if parsed.path == "/api/status":
            config = api_config()
            helper = connector_helper()
            self.send_json(200, {
                "live": bool(config or helper),
                "plan": "connector" if helper else (os.environ.get("COINGECKO_API_PLAN", "analyst") if config else None),
                "network": "solana",
            })
            return

        if parsed.path == "/api/pools":
            source = query.get("source", "megafilter")
            min_liquidity = bounded_number(query.get("minLiquidity"), 25_000, 0, 10_000_000)
            max_age = bounded_number(query.get("maxAgeHours"), 168, 1, 100_000)
            include = "base_token,quote_token,dex,network"
            if source == "new":
                self.upstream("/onchain/networks/solana/new_pools", {"include": include, "page": "1"})
            elif source == "trending":
                self.upstream("/onchain/networks/solana/trending_pools", {
                    "include": include,
                    "page": "1",
                    "duration": "24h",
                })
            elif source == "megafilter":
                params = {
                    "networks": "solana",
                    "include": "base_token,quote_token,dex,network",
                    "page": "1",
                    "sort": "pool_created_at_desc",
                    "reserve_in_usd_min": str(min_liquidity),
                }
                if max_age < 100_000:
                    params["pool_created_hour_max"] = str(max_age)
                self.upstream("/onchain/pools/megafilter", params)
            else:
                self.send_json(400, {"error": "source must be megafilter, new, or trending"})
            return

        if parsed.path == "/api/token-info":
            address = query.get("address", "")
            if not SOLANA_ADDRESS.fullmatch(address):
                self.send_json(400, {"error": "Invalid Solana token address"})
                return
            self.upstream(f"/onchain/networks/solana/tokens/{address}/info", {})
            return

        if parsed.path == "/api/ohlcv":
            pool = query.get("pool", "")
            if not SOLANA_ADDRESS.fullmatch(pool):
                self.send_json(400, {"error": "Invalid Solana pool address"})
                return
            timeframe = query.get("timeframe", "minute")
            aggregate = query.get("aggregate", "15")
            allowed = {
                "second": {"1", "15", "30"},
                "minute": {"1", "5", "15"},
                "hour": {"1", "4", "12"},
                "day": {"1"},
            }
            if timeframe not in allowed or aggregate not in allowed[timeframe]:
                self.send_json(400, {"error": "Unsupported OHLCV timeframe/aggregate"})
                return
            limit = int(bounded_number(query.get("limit"), 96, 1, 1000))
            self.upstream(
                f"/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}",
                {"aggregate": aggregate, "limit": str(limit), "currency": "usd", "token": "base"},
            )
            return

        if parsed.path.startswith("/api/"):
            self.send_json(404, {"error": "Unknown API route"})
            return

        super().do_GET()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "4173"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"Solana Pool Survival Radar: http://127.0.0.1:{port}")
    print("Live mode" if api_config() or connector_helper() else "Sample mode (set COINGECKO_API_KEY for live data)")
    server.serve_forever()
