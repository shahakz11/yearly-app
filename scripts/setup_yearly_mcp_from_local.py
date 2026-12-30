#!/usr/bin/env python3
"""One-command deploy & Stitch Loop sync for Yearly's Cloud Run MCP server.

Mirrors FootyArcade's Cloud Run MCP setup on GCP project `famous-continuum-5c43l`
(`europe-west3`):
1. Collects existing local credentials (without printing secrets):
   - `private/ga-service-account.json` -> `GA_SERVICE_ACCOUNT_JSON` (GA4 561171728)
   - `~/.clasprc.json` -> `CLASPRC_JSON` (Google Apps Script & Cloud Logging)
   - Optional `private/cws_credentials.json` -> `CWS_*` (Chrome Web Store API)
   - Optional GitHub token from `GITHUB_TOKEN` or `git credential fill` -> `GITHUB_TOKEN`
2. Deploys (or updates) `yearly-ops-mcp` on Google Cloud Run.
3. Optionally syncs `CLASPRC_JSON` (and `CWS_*` when available) to GitHub Actions
   repository secrets so `.github/workflows/deploy.yml` auto-deploys on PR merge.
4. Registers all Yearly MCP connections and `.stitch/skills/*.md` in Stitch Loop.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import secrets
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRIVATE_DIR = ROOT / "private"
MCP_DIR = ROOT / "mcp_servers" / "yearly_ops_mcp"
GA_SA_PATH = PRIVATE_DIR / "ga-service-account.json"
CWS_CRED_PATH = PRIVATE_DIR / "cws_credentials.json"
MCP_AUTH_CACHE_PATH = PRIVATE_DIR / "yearly_mcp_auth.json"
CLASPRC_PATH = Path.home() / ".clasprc.json"
CLASP_JSON_PATH = ROOT / ".clasp.json"

DEFAULT_GCP_PROJECT = "yearly-app-prod-23354"
DEFAULT_GCP_PROJECT_NUMBER = "729862306327"
DEFAULT_GCP_REGION = "europe-west3"
DEFAULT_SERVICE_NAME = "yearly-ops-mcp"
DEFAULT_GITHUB_REPO = "shahakz11/yearly-app"
DEFAULT_CWS_EXTENSION_ID = "lhifmijfheppabhbjphipdeafeklnpnn"


def get_gcloud_access_token() -> str:
    proc = subprocess.run(
        ["gcloud", "auth", "print-access-token"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        raise RuntimeError(proc.stderr.strip() or "Failed to get gcloud access token")
    return proc.stdout.strip()


def package_mcp_tarball(source_dir: Path, out_path: Path) -> None:
    exclude_names = {
        ".git",
        ".DS_Store",
        "README.md",
        "Dockerfile",
        "test_mcp_server.mjs",
    }

    def _filter(tarinfo: tarfile.TarInfo) -> tarfile.TarInfo | None:
        parts = Path(tarinfo.name).parts
        if any(p in exclude_names or p.startswith(".env") for p in parts):
            return None
        if ".cache" in parts:
            return None
        return tarinfo

    with tarfile.open(out_path, "w:gz") as tar:
        for child in sorted(source_dir.iterdir()):
            if child.name in exclude_names or child.name.startswith(".env"):
                continue
            tar.add(child, arcname=child.name, filter=_filter)


def upload_source_via_cloud_run_api(
    *,
    project: str,
    region: str,
    service: str,
    tar_path: Path,
    token: str,
) -> dict[str, str]:
    """Upload app.tar.gz through Cloud Run v2 `projects.locations.sourceUploads.upload`."""
    boundary = f"yearly_mcp_boundary_{secrets.token_hex(12)}"
    meta_bytes = json.dumps({"service": service}).encode("utf-8")
    tar_bytes = tar_path.read_bytes()

    body = b"".join(
        [
            f"--{boundary}\r\n".encode("ascii"),
            b"Content-Type: application/json; charset=UTF-8\r\n\r\n",
            meta_bytes,
            f"\r\n--{boundary}\r\n".encode("ascii"),
            b"Content-Type: application/gzip\r\n\r\n",
            tar_bytes,
            f"\r\n--{boundary}--\r\n".encode("ascii"),
        ]
    )

    upload_url = (
        f"https://{region}-run.googleapis.com/upload/v2/projects/{project}"
        f"/locations/{region}:uploadSource?uploadType=multipart"
    )
    req = urllib.request.Request(
        upload_url,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/related; boundary={boundary}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        err_body = err.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Cloud Run uploadSource failed (HTTP {err.code}): {err_body}") from err

    src = data.get("cloudStorageSource") or {}
    if not src.get("bucket") or not src.get("object") or not src.get("generation"):
        raise RuntimeError(f"Unexpected uploadSource response: {data}")
    return {
        "bucket": str(src["bucket"]),
        "object": str(src["object"]),
        "generation": str(src["generation"]),
    }


def deploy_cloud_run_starter_tier(
    *,
    project: str,
    project_number: str,
    region: str,
    service: str,
    source_dir: Path,
    env_vars: dict[str, str],
) -> str:
    """Deploy a Node.js 22 source tarball directly to Cloud Run Starter Tier via Run v2 API."""
    token = get_gcloud_access_token()

    with tempfile.TemporaryDirectory() as tmpdir:
        tar_path = Path(tmpdir) / "app.tar.gz"
        print(f"📦 Packaging {source_dir.name} (including node_modules) -> app.tar.gz...")
        package_mcp_tarball(source_dir, tar_path)

        print(f"☁️  Uploading source archive via Cloud Run uploadSource ({project}/{region})...")
        cloud_storage_source = upload_source_via_cloud_run_api(
            project=project,
            region=region,
            service=service,
            tar_path=tar_path,
            token=token,
        )

    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    service_spec = {
        "ingress": "INGRESS_TRAFFIC_ALL",
        "launchStage": "GA",
        "scaling": {"maxInstanceCount": 1},
        "template": {
            "labels": {"managed-by": "antigravity"},
            "timeout": "300s",
            "serviceAccount": f"{project_number}-compute@developer.gserviceaccount.com",
            "executionEnvironment": "EXECUTION_ENVIRONMENT_GEN2",
            "maxInstanceRequestConcurrency": 80,
            "containers": [
                {
                    "image": "scratch",
                    "baseImageUri": f"{region}-docker.pkg.dev/serverless-runtimes/google-22/runtimes/nodejs22",
                    "sourceCode": {
                        "cloudStorageSource": cloud_storage_source
                    },
                    "ports": [{"name": "http1", "containerPort": 8080}],
                    "resources": {"limits": {"cpu": "1000m", "memory": "512Mi"}, "cpuIdle": True},
                    "startupProbe": {
                        "timeoutSeconds": 240,
                        "periodSeconds": 240,
                        "failureThreshold": 1,
                        "tcpSocket": {"port": 8080},
                    },
                    "env": [{"name": k, "value": v} for k, v in sorted(env_vars.items())],
                }
            ],
        },
    }

    base_api = f"https://run.googleapis.com/v2/projects/{project}/locations/{region}/services"
    service_url_api = f"{base_api}/{service}"

    # Check if service already exists
    exists = False
    try:
        req = urllib.request.Request(service_url_api, headers=headers)
        with urllib.request.urlopen(req, timeout=15):
            exists = True
    except urllib.error.HTTPError as err:
        if err.code != 404:
            raise

    if exists:
        print(f"🚀 Updating existing Cloud Run service {service}...")
        req = urllib.request.Request(
            service_url_api,
            data=json.dumps(service_spec).encode("utf-8"),
            headers=headers,
            method="PATCH",
        )
    else:
        print(f"🚀 Creating Cloud Run service {service} in {project}/{region}...")
        req = urllib.request.Request(
            f"{base_api}?serviceId={service}",
            data=json.dumps(service_spec).encode("utf-8"),
            headers=headers,
            method="POST",
        )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            op = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Cloud Run API error (HTTP {err.code}): {body}") from err

    op_name = op.get("name")
    if op_name:
        op_url = f"https://run.googleapis.com/v2/{op_name}"
        for _ in range(90):
            time.sleep(2)
            with urllib.request.urlopen(
                urllib.request.Request(op_url, headers=headers), timeout=15
            ) as r:
                status = json.loads(r.read().decode("utf-8"))
            if status.get("done"):
                if status.get("error"):
                    raise RuntimeError(f"Cloud Run deployment failed: {status['error']}")
                break

    # Grant unauthenticated invoker (MCP endpoints enforce MCP_AUTH_TOKEN Bearer auth)
    iam = subprocess.run(
        [
            "gcloud",
            "run",
            "services",
            "add-iam-policy-binding",
            service,
            f"--project={project}",
            f"--region={region}",
            "--member=allUsers",
            "--role=roles/run.invoker",
            "--quiet",
        ],
        capture_output=True,
        text=True,
    )
    if iam.returncode != 0:
        print(f"⚠️  Could not set allUsers invoker IAM binding: {iam.stderr.strip()}")

    return resolve_service_url(project, region, service)


def load_or_create_mcp_auth_token(cache_path: Path = MCP_AUTH_CACHE_PATH) -> str:
    env_tok = os.getenv("MCP_AUTH_TOKEN", "").strip()
    if env_tok:
        return env_tok
    if cache_path.exists():
        try:
            data = json.loads(cache_path.read_text(encoding="utf-8"))
            tok = str(data.get("mcp_auth_token") or "").strip()
            if tok:
                return tok
        except Exception:
            pass
    tok = secrets.token_urlsafe(32)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps({"mcp_auth_token": tok}, indent=2) + "\n", encoding="utf-8")
    os.chmod(cache_path, 0o600)
    return tok


def get_github_token() -> str:
    env_tok = os.getenv("GITHUB_TOKEN", "").strip() or os.getenv("GH_TOKEN", "").strip()
    if env_tok:
        return env_tok
    proc = subprocess.run(
        ["git", "credential", "fill"],
        input="protocol=https\nhost=github.com\n\n",
        capture_output=True,
        text=True,
    )
    for line in proc.stdout.splitlines():
        if line.startswith("password="):
            return line.split("=", 1)[1].strip()
    return ""


def collect_cloud_run_env_vars() -> dict[str, str]:
    env_vars: dict[str, str] = {
        "MCP_AUTH_TOKEN": load_or_create_mcp_auth_token(),
        "GA4_PROPERTY_ID": os.getenv("GA4_PROPERTY_ID", "561171728"),
        "GA4_MEASUREMENT_ID": os.getenv("GA4_MEASUREMENT_ID", "G-2KK154DBE3"),
        "CWS_EXTENSION_ID": os.getenv("CWS_EXTENSION_ID", DEFAULT_CWS_EXTENSION_ID),
        "GITHUB_REPO": os.getenv("GITHUB_REPO", DEFAULT_GITHUB_REPO),
    }

    if GA_SA_PATH.exists():
        env_vars["GA_SERVICE_ACCOUNT_JSON"] = json.dumps(
            json.loads(GA_SA_PATH.read_text(encoding="utf-8")), separators=(",", ":")
        )
        print("✅ Found private/ga-service-account.json (GA4 Data & Admin API enabled)")
    else:
        print("⚠️  private/ga-service-account.json not found — GA4 tools will wait for credentials")

    if CLASPRC_PATH.exists():
        env_vars["CLASPRC_JSON"] = json.dumps(
            json.loads(CLASPRC_PATH.read_text(encoding="utf-8")), separators=(",", ":")
        )
        print("✅ Found ~/.clasprc.json (GAS Ops, Deployments & Cloud Logging enabled)")
    else:
        print("⚠️  ~/.clasprc.json not found — run `npm run gas:login` to enable GAS tools")

    gas_script_id = os.getenv("GAS_SCRIPT_ID", "").strip()
    if not gas_script_id and CLASP_JSON_PATH.exists():
        try:
            clasp_cfg = json.loads(CLASP_JSON_PATH.read_text(encoding="utf-8"))
            gas_script_id = str(clasp_cfg.get("scriptId") or "").strip()
        except Exception:
            gas_script_id = ""
    if gas_script_id:
        env_vars["GAS_SCRIPT_ID"] = gas_script_id
        print("✅ Found GAS_SCRIPT_ID (automated deploy.yml clasp deploys enabled)")
    else:
        print("⚠️  GAS_SCRIPT_ID not found in env or .clasp.json — deploy-gas will skip until configured")

    if CWS_CRED_PATH.exists():
        cws = json.loads(CWS_CRED_PATH.read_text(encoding="utf-8"))
        for src_key, env_key in (
            ("client_id", "CWS_CLIENT_ID"),
            ("client_secret", "CWS_CLIENT_SECRET"),
            ("refresh_token", "CWS_REFRESH_TOKEN"),
            ("extension_id", "CWS_EXTENSION_ID"),
        ):
            val = str(cws.get(src_key) or "").strip()
            if val:
                env_vars[env_key] = val
        print("✅ Found private/cws_credentials.json (Chrome Web Store API upload/publish enabled)")
    else:
        print(
            "ℹ️  private/cws_credentials.json not found — public CWS listing tool works now; "
            "run `python3 scripts/connect_cws.py` to enable CWS upload/publish API"
        )

    gh_tok = get_github_token()
    if gh_tok:
        env_vars["GITHUB_TOKEN"] = gh_tok
        print("✅ Found GitHub token (CI/CD ops & gated deploy.yml dispatch enabled)")
    else:
        print("⚠️  No GitHub token found — workflow dispatch & secret checks will be disabled")

    return env_vars


def write_env_yaml(env_vars: dict[str, str], path: Path) -> None:
    lines = [f"{k}: {json.dumps(v)}" for k, v in env_vars.items()]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.chmod(path, 0o600)


def sync_github_actions_secrets(env_vars: dict[str, str], repo: str = DEFAULT_GITHUB_REPO) -> None:
    gh_token = env_vars.get("GITHUB_TOKEN", "")
    if not gh_token:
        print("⚠️  Skipping GitHub Actions secret sync (no GITHUB_TOKEN available).")
        return

    try:
        from nacl import encoding as nacl_encoding, public as nacl_public
    except ImportError:
        print(
            "⚠️  PyNaCl (`nacl`) not installed in this Python interpreter — "
            "skipping automatic GitHub Actions secret sync."
        )
        return

    headers = {
        "Authorization": f"Bearer {gh_token}",
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
    }
    key_req = urllib.request.Request(
        f"https://api.github.com/repos/{repo}/actions/secrets/public-key", headers=headers
    )
    with urllib.request.urlopen(key_req, timeout=15) as r:
        pub = json.loads(r.read().decode("utf-8"))

    public_key = nacl_public.PublicKey(pub["key"].encode("utf-8"), nacl_encoding.Base64Encoder())
    sealed_box = nacl_public.SealedBox(public_key)

    to_sync: dict[str, str] = {}
    if env_vars.get("CLASPRC_JSON"):
        to_sync["CLASPRC_JSON"] = env_vars["CLASPRC_JSON"]
    if env_vars.get("GAS_SCRIPT_ID"):
        to_sync["GAS_SCRIPT_ID"] = env_vars["GAS_SCRIPT_ID"]
    if all(env_vars.get(k) for k in ("CWS_CLIENT_ID", "CWS_CLIENT_SECRET", "CWS_REFRESH_TOKEN")):
        to_sync["CWS_CLIENT_ID"] = env_vars["CWS_CLIENT_ID"]
        to_sync["CWS_CLIENT_SECRET"] = env_vars["CWS_CLIENT_SECRET"]
        to_sync["CWS_REFRESH_TOKEN"] = env_vars["CWS_REFRESH_TOKEN"]
        to_sync["CWS_EXTENSION_ID"] = env_vars.get("CWS_EXTENSION_ID", DEFAULT_CWS_EXTENSION_ID)

    for name, value in to_sync.items():
        encrypted = base64.b64encode(sealed_box.encrypt(value.encode("utf-8"))).decode("utf-8")
        body = json.dumps({"encrypted_value": encrypted, "key_id": pub["key_id"]}).encode("utf-8")
        req = urllib.request.Request(
            f"https://api.github.com/repos/{repo}/actions/secrets/{name}",
            data=body,
            headers=headers,
            method="PUT",
        )
        with urllib.request.urlopen(req, timeout=15):
            print(f"✅ Synced GitHub Actions secret: {name}")


def resolve_service_url(project: str, region: str, service: str) -> str:
    proc = subprocess.run(
        [
            "gcloud",
            "run",
            "services",
            "describe",
            service,
            f"--project={project}",
            f"--region={region}",
            "--format=value(status.url)",
            "--quiet",
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or "Failed to describe Cloud Run service")
    return proc.stdout.strip()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Deploy yearly-ops-mcp to Cloud Run and sync MCPs + skills to Stitch Loop."
    )
    parser.add_argument("--project", default=DEFAULT_GCP_PROJECT, help="GCP project ID.")
    parser.add_argument("--region", default=DEFAULT_GCP_REGION, help="Cloud Run region.")
    parser.add_argument("--service", default=DEFAULT_SERVICE_NAME, help="Cloud Run service name.")
    parser.add_argument("--service-url", default="", help="Override Cloud Run service HTTPS URL.")
    parser.add_argument(
        "--update-env-only",
        action="store_true",
        help="Update env vars on existing Cloud Run service without rebuilding source.",
    )
    parser.add_argument("--skip-cloud-run", action="store_true", help="Skip Cloud Run deploy/update.")
    parser.add_argument(
        "--sync-github-secrets",
        action="store_true",
        help="Also sync CLASPRC_JSON and CWS_* secrets to GitHub Actions.",
    )
    parser.add_argument("--skip-stitch", action="store_true", help="Skip Stitch Loop sync.")
    parser.add_argument("--dry-run", action="store_true", help="Preview actions without mutating.")
    args = parser.parse_args()

    env_vars = collect_cloud_run_env_vars()
    auth_token = env_vars["MCP_AUTH_TOKEN"]
    service_url = args.service_url.strip()

    if not args.skip_cloud_run:
        if args.dry_run:
            print(
                f"[dry-run] Would deploy/update Cloud Run {args.service} ({args.project}/{args.region}) "
                f"with env keys: {', '.join(sorted(env_vars))}"
            )
        else:
            if args.update_env_only:
                with tempfile.TemporaryDirectory() as tmpdir:
                    env_yaml = Path(tmpdir) / "env.yaml"
                    write_env_yaml(env_vars, env_yaml)
                    cmd = [
                        "gcloud",
                        "run",
                        "services",
                        "update",
                        args.service,
                        f"--project={args.project}",
                        f"--region={args.region}",
                        f"--env-vars-file={env_yaml}",
                        "--quiet",
                    ]
                    print(
                        f"🚀 Updating env vars on Cloud Run service {args.service} in {args.project}/{args.region}..."
                    )
                    res = subprocess.run(cmd, cwd=str(ROOT))
                    if res.returncode != 0:
                        return res.returncode
                if not service_url:
                    service_url = resolve_service_url(args.project, args.region, args.service)
            else:
                with tempfile.TemporaryDirectory() as tmpdir:
                    env_yaml = Path(tmpdir) / "env.yaml"
                    write_env_yaml(env_vars, env_yaml)
                    cmd = [
                        "gcloud",
                        "run",
                        "deploy",
                        args.service,
                        f"--project={args.project}",
                        f"--region={args.region}",
                        f"--source={MCP_DIR}",
                        "--allow-unauthenticated",
                        "--min-instances=0",
                        "--max-instances=1",
                        "--memory=512Mi",
                        "--cpu=1",
                        "--cpu-throttling",
                        "--no-cpu-boost",
                        f"--env-vars-file={env_yaml}",
                        "--quiet",
                    ]
                    print(
                        f"🚀 Deploying Cloud Run service {args.service} to {args.project}/{args.region} (Always-Free scale-to-zero config)..."
                    )
                    res = subprocess.run(cmd, cwd=str(ROOT))
                    if res.returncode != 0:
                        return res.returncode
                if not service_url:
                    service_url = resolve_service_url(args.project, args.region, args.service)
            print(f"🌐 Cloud Run URL: {service_url}")

    if args.sync_github_secrets and not args.dry_run:
        sync_github_actions_secrets(env_vars)

    if not args.skip_stitch:
        if not service_url:
            if args.dry_run:
                service_url = f"https://{args.service}-dryrun.europe-west3.run.app"
            else:
                service_url = resolve_service_url(args.project, args.region, args.service)
        sync_cmd = [
            sys.executable,
            str(ROOT / "scripts" / "sync_stitch_mcp_and_skills.py"),
            "--service-url",
            service_url,
            "--auth-token",
            auth_token,
        ]
        if args.dry_run:
            sync_cmd.append("--dry-run")
        print("🔗 Registering Yearly MCPs and skills in Stitch Loop...")
        res = subprocess.run(sync_cmd, cwd=str(ROOT))
        if res.returncode != 0:
            return res.returncode

    print("\n🎉 Yearly Ops MCP + Stitch Loop setup complete!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
