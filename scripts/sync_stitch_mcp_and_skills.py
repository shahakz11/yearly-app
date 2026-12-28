#!/usr/bin/env python3
"""Sync Yearly's remote MCP servers and Stitch Loop skills to Stitch Loop.

Reads workspace ID from ``.stitch.json`` (or ``--workspace``), registers Yearly's
5 Cloud Run MCP endpoints (GA4 Analytics, GAS, Chrome Web Store, Google Workspace
Marketplace Readiness, GitHub CI/CD Ops) plus companion public MCPs
(Google Developer Knowledge, SEO AEO GEO Audit), and upserts all Markdown skills
in ``.stitch/skills/*.md``.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STITCH_JSON_PATH = ROOT / ".stitch.json"
SKILLS_DIR = ROOT / ".stitch" / "skills"

FRONTMATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n(.*)\Z", re.DOTALL)


def load_workspace_id(explicit: str | None = None) -> str:
    """Resolve Stitch workspace ID from CLI arg, env var, or .stitch.json."""
    if explicit and explicit.strip():
        return explicit.strip()
    env_ws = os.getenv("STITCH_WORKSPACE", "").strip()
    if env_ws:
        return env_ws
    if STITCH_JSON_PATH.exists():
        data = json.loads(STITCH_JSON_PATH.read_text(encoding="utf-8"))
        ws = str(data.get("workspace") or "").strip()
        if ws:
            return ws
    raise ValueError(
        "Could not determine Stitch workspace ID. Pass --workspace, set STITCH_WORKSPACE, "
        "or configure .stitch.json."
    )


def parse_skill_markdown(path: Path) -> dict[str, str]:
    """Parse YAML frontmatter (id, description) and body content from a skill Markdown file."""
    raw = path.read_text(encoding="utf-8").strip()
    match = FRONTMATTER_RE.match(raw)
    if not match:
        raise ValueError(f"Skill file {path} is missing YAML frontmatter (--- ... ---).")

    frontmatter_block, body = match.group(1), match.group(2).strip()
    meta: dict[str, str] = {}
    for line in frontmatter_block.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or ":" not in stripped:
            continue
        key, value = stripped.split(":", 1)
        meta[key.strip()] = value.strip().strip('"').strip("'")

    skill_id = meta.get("id") or path.stem
    description = meta.get("description", "")
    if not body:
        raise ValueError(f"Skill file {path} has empty markdown content.")

    payload: dict[str, str] = {"id": skill_id, "content": body}
    if description:
        payload["description"] = description
    return payload


def build_mcp_connection_payloads(
    service_url: str,
    auth_token: str | None = None,
    *,
    include_companion_mcps: bool = True,
) -> list[dict]:
    """Build Stitch Loop `stitch create connection` payloads for Yearly MCPs."""
    base = service_url.strip().rstrip("/")
    if not base.startswith(("https://", "http://")):
        raise ValueError(f"service_url must start with https:// or http:// (got {service_url!r})")

    token = (auth_token or "").strip()
    if token:
        auth_fields: dict = {
            "authType": "API_KEY",
            "authHeaders": [
                {
                    "key": "X-API-Key",
                    "value": token,
                    "purpose": "AUTH_HEADER_PURPOSE_CREDENTIAL",
                }
            ],
        }
    else:
        auth_fields = {"authType": "NONE"}

    connections = [
        {
            "providerId": "yearly-analytics-mcp",
            "displayName": "Yearly GA4 Analytics & Site Audit MCP",
            "type": "MCP_REMOTE",
            "category": "ANALYTICS_DATA",
            "serverUri": f"{base}/analytics/mcp",
            **auth_fields,
        },
        {
            "providerId": "yearly-gas-mcp",
            "displayName": "Yearly Google Apps Script Ops & Deploy MCP",
            "type": "MCP_REMOTE",
            "category": "DEV_TOOLS_IT",
            "serverUri": f"{base}/gas/mcp",
            **auth_fields,
        },
        {
            "providerId": "yearly-cws-mcp",
            "displayName": "Yearly Chrome Web Store Release MCP",
            "type": "MCP_REMOTE",
            "category": "DEV_TOOLS_IT",
            "serverUri": f"{base}/cws/mcp",
            **auth_fields,
        },
        {
            "providerId": "yearly-gwm-mcp",
            "displayName": "Yearly Workspace Marketplace Listing MCP",
            "type": "MCP_REMOTE",
            "category": "MARKETING",
            "serverUri": f"{base}/gwm/mcp",
            **auth_fields,
        },
        {
            "providerId": "yearly-github-ops-mcp",
            "displayName": "Yearly GitHub CI/CD & Health Ops MCP",
            "type": "MCP_REMOTE",
            "category": "DEV_TOOLS_IT",
            "serverUri": f"{base}/ops/mcp",
            **auth_fields,
        },
    ]

    if include_companion_mcps:
        connections.extend(
            [
                {
                    "providerId": "developer-knowledge-mcp",
                    "displayName": "Google Developer Knowledge MCP",
                    "type": "MCP_REMOTE",
                    "category": "KNOWLEDGE_DOCS",
                    "serverUri": "https://developerknowledge.googleapis.com/mcp",
                    "authType": "NONE",
                },
                {
                    "providerId": "seo-aeo-geo-mcp",
                    "displayName": "SEO AEO GEO Audit MCP",
                    "type": "MCP_REMOTE",
                    "category": "MARKETING",
                    "serverUri": "https://seoaeogeo.app/mcp",
                    "authType": "NONE",
                },
            ]
        )

    return connections


def resolve_stitch_cmd(stitch_bin: str = "stitch") -> list[str]:
    """Resolve the stitch CLI command, falling back to npx -y @google/stitch."""
    if shutil.which(stitch_bin):
        return [stitch_bin]
    if stitch_bin == "stitch" and shutil.which("npx"):
        return ["npx", "-y", "@google/stitch"]
    return [stitch_bin]


def run_stitch_create(
    resource: str,
    payload: dict,
    *,
    workspace: str,
    dry_run: bool = False,
    stitch_bin: str = "stitch",
) -> tuple[int, str]:
    """Invoke `stitch create <resource> --json ...` and return (returncode, output)."""
    cmd = [
        *resolve_stitch_cmd(stitch_bin),
        "create",
        resource,
        "--workspace",
        workspace,
        "--json",
        json.dumps(payload),
    ]
    if dry_run:
        cmd.append("--dry-run")
    proc = subprocess.run(cmd, capture_output=True, text=True, cwd=str(ROOT))
    output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
    return proc.returncode, output


def load_all_skills(skills_dir: Path = SKILLS_DIR) -> list[dict[str, str]]:
    """Load and parse all skill Markdown files in .stitch/skills/."""
    if not skills_dir.exists():
        return []
    return [parse_skill_markdown(p) for p in sorted(skills_dir.glob("*.md"))]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Sync Yearly MCP connections and Stitch Loop skills."
    )
    parser.add_argument(
        "--workspace",
        default=None,
        help="Stitch Loop workspace ID (defaults to STITCH_WORKSPACE or .stitch.json).",
    )
    parser.add_argument(
        "--service-url",
        default=os.getenv("YEARLY_OPS_MCP_URL", ""),
        help="Base HTTPS URL of the deployed yearly-ops-mcp Cloud Run service.",
    )
    parser.add_argument(
        "--auth-token",
        default=os.getenv("MCP_AUTH_TOKEN", ""),
        help="Bearer token configured as MCP_AUTH_TOKEN on the Cloud Run service.",
    )
    parser.add_argument(
        "--only-mcps",
        action="store_true",
        help="Only sync the MCP connections.",
    )
    parser.add_argument(
        "--only-skills",
        action="store_true",
        help="Only sync the .stitch/skills/*.md workspace skills.",
    )
    parser.add_argument(
        "--no-companion-mcps",
        action="store_true",
        help="Skip registering companion public MCPs (developer-knowledge-mcp, seo-aeo-geo-mcp).",
    )
    parser.add_argument(
        "--stitch-bin",
        default=os.getenv("STITCH_BIN", "stitch"),
        help="Path to the stitch CLI executable (default: stitch).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate payloads with --dry-run without mutating Stitch Loop.",
    )
    args = parser.parse_args()

    workspace = load_workspace_id(args.workspace)
    sync_mcps = not args.only_skills
    sync_skills = not args.only_mcps
    failures = 0

    if sync_mcps:
        if not args.service_url:
            print(
                "Error: --service-url (or YEARLY_OPS_MCP_URL) is required when syncing MCPs.",
                file=sys.stderr,
            )
            return 2
        payloads = build_mcp_connection_payloads(
            args.service_url,
            args.auth_token,
            include_companion_mcps=not args.no_companion_mcps,
        )
        for payload in payloads:
            pid = payload["providerId"]
            code, out = run_stitch_create(
                "connection",
                payload,
                workspace=workspace,
                dry_run=args.dry_run,
                stitch_bin=args.stitch_bin,
            )
            if code == 0:
                print(f"✅ Synced MCP connection: {pid} -> {payload['serverUri']}")
            else:
                failures += 1
                print(f"❌ Failed MCP connection {pid} (exit {code}):\n{out}", file=sys.stderr)

    if sync_skills:
        skills = load_all_skills()
        for skill in skills:
            sid = skill["id"]
            code, out = run_stitch_create(
                "skill",
                skill,
                workspace=workspace,
                dry_run=args.dry_run,
                stitch_bin=args.stitch_bin,
            )
            if code == 0:
                print(f"✅ Synced Stitch skill: {sid}")
            else:
                failures += 1
                print(f"❌ Failed Stitch skill {sid} (exit {code}):\n{out}", file=sys.stderr)

    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
