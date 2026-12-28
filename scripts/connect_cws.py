#!/usr/bin/env python3
"""One-time interactive OAuth flow for Chrome Web Store API credentials.

Uses `private/client_secret.json` (Desktop OAuth client in `yearly-app-prod-23354`)
to request `https://www.googleapis.com/auth/chromewebstore`, saves the resulting
refresh token to `private/cws_credentials.json` (gitignored, chmod 600), and
optionally syncs it straight to Cloud Run (`yearly-ops-mcp`) and GitHub Actions
secrets (`CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`, `CWS_EXTENSION_ID`).
"""

from __future__ import annotations

import argparse
import http.server
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLIENT_SECRET_PATH = ROOT / "private" / "client_secret.json"
CWS_CRED_PATH = ROOT / "private" / "cws_credentials.json"
DEFAULT_EXTENSION_ID = "lhifmijfheppabhbjphipdeafeklnpnn"
SCOPES = [
    "https://www.googleapis.com/auth/chromewebstore",
    "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/script.processes",
]
SCOPE = " ".join(SCOPES)


def main() -> int:
    parser = argparse.ArgumentParser(description="Authorize Chrome Web Store API for Yearly.")
    parser.add_argument("--extension-id", default=DEFAULT_EXTENSION_ID)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument(
        "--sync",
        action="store_true",
        help="Immediately sync credentials to Cloud Run and GitHub Actions secrets.",
    )
    args = parser.parse_args()

    if not CLIENT_SECRET_PATH.exists():
        print(f"Error: {CLIENT_SECRET_PATH} not found.", file=sys.stderr)
        return 1

    raw = json.loads(CLIENT_SECRET_PATH.read_text(encoding="utf-8"))
    cfg = raw.get("installed") or raw.get("web") or raw
    client_id = cfg["client_id"]
    client_secret = cfg["client_secret"]
    redirect_uri = f"http://localhost:{args.port}/callback"

    auth_url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": SCOPE,
            "access_type": "offline",
            "prompt": "consent",
        }
    )

    code_holder: dict[str, str] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            if "code" in qs:
                code_holder["code"] = qs["code"][0]
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(
                    b"<h2>Chrome Web Store authorized for Yearly!</h2>"
                    b"<p>You can close this tab and return to your terminal.</p>"
                )
            else:
                code_holder["error"] = qs.get("error", ["unknown"])[0]
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b"Authorization failed.")

        def log_message(self, format, *a):  # noqa: A002
            return

    server = http.server.HTTPServer(("127.0.0.1", args.port), Handler)
    print(f"🌐 Opening browser to authorize Chrome Web Store API:\n{auth_url}\n")
    webbrowser.open(auth_url)
    server.handle_request()
    server.server_close()

    if "code" not in code_holder:
        print(f"❌ Authorization failed: {code_holder.get('error', 'no code')}", file=sys.stderr)
        return 1

    token_data = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "code": code_holder["code"],
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://oauth2.googleapis.com/token", data=token_data, method="POST"
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        tokens = json.loads(resp.read().decode("utf-8"))

    refresh_token = tokens.get("refresh_token")
    if not refresh_token:
        print("❌ Google did not return a refresh_token. Revoke prior grant and retry.", file=sys.stderr)
        return 1

    payload = {
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
        "extension_id": args.extension_id,
    }
    CWS_CRED_PATH.parent.mkdir(parents=True, exist_ok=True)
    CWS_CRED_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.chmod(CWS_CRED_PATH, 0o600)
    print(f"✅ Saved Chrome Web Store OAuth credentials to {CWS_CRED_PATH}")

    if args.sync:
        res = subprocess.run(
            [
                sys.executable,
                str(ROOT / "scripts" / "setup_yearly_mcp_from_local.py"),
                "--update-env-only",
                "--sync-github-secrets",
                "--skip-stitch",
            ],
            cwd=str(ROOT),
        )
        return res.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
