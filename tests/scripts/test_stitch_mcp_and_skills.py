"""Unit tests for Yearly Stitch Loop MCP & skill sync scripts."""

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from sync_stitch_mcp_and_skills import (  # noqa: E402
    build_mcp_connection_payloads,
    load_all_skills,
    load_workspace_id,
)


def test_load_workspace_id_from_stitch_json():
    ws = load_workspace_id()
    assert ws == "2669ad0a-a0fd-4a29-8ded-1e3feecc4e0b"


def test_build_mcp_connection_payloads_contains_all_yearly_mcps():
    payloads = build_mcp_connection_payloads(
        "https://yearly-ops-mcp-test.europe-west3.run.app/",
        auth_token="secret-token",
    )
    by_id = {p["providerId"]: p for p in payloads}
    assert set(by_id) == {
        "yearly-analytics-mcp",
        "yearly-gas-mcp",
        "yearly-cws-mcp",
        "yearly-gwm-mcp",
        "yearly-github-ops-mcp",
        "developer-knowledge-mcp",
        "seo-aeo-geo-mcp",
    }
    assert by_id["yearly-analytics-mcp"]["serverUri"].endswith("/analytics/mcp")
    assert by_id["yearly-analytics-mcp"]["authType"] == "API_KEY"
    assert by_id["yearly-analytics-mcp"]["authHeaders"][0]["key"] == "X-API-Key"
    assert by_id["yearly-analytics-mcp"]["authHeaders"][0]["value"] == "secret-token"
    assert by_id["developer-knowledge-mcp"]["authType"] == "NONE"


def test_load_all_skills_parses_frontmatter():
    skills = load_all_skills()
    ids = {s["id"] for s in skills}
    assert {"yearly-ops-and-analytics", "yearly-release-and-deploy", "yearly-growth-and-seo"} <= ids
    for skill in skills:
        assert skill.get("description")
        assert len(skill.get("content", "")) > 100
