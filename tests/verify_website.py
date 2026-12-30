#!/usr/bin/env python3
"""
Hermetic Automated Acceptance & Verification Suite for Yearly (yearly.click)
=============================================================================
Authoritative Sources:
  - ORIGINAL_REQUEST.md
  - DISPATCH.md
  - internal-docs/legal/PRIVACY_POLICY.md
  - internal-docs/legal/TERMS_OF_SERVICE.md
  - explorer_survey_3/handoff.md & explorer_survey_1/handoff.md

Validates the static website in docs/:
  1. Required File Existence:
     - docs/index.html
     - docs/privacy.html
     - docs/terms.html
     - docs/support.html
     - docs/CNAME
  2. Custom Domain CNAME Content Fidelity:
     - docs/CNAME contains exactly 'yearly.click' (trimmed single line).
  3. Internal Link & Anchor Integrity:
     - Parses index.html, privacy.html, terms.html, and support.html.
     - Validates every internal relative link points to an existing file.
     - Validates every hash anchor (#id) resolves to a matching id or name in the target DOM.
     - Zero 404s, broken links, or missing anchor targets.
  4. Verbatim Legal & Regulatory Compliance:
     - docs/privacy.html: Verbatim Google Workspace APIs Limited Use statement,
       official policy hyperlink, and 5 core operational guarantees.
     - docs/privacy.html: FTC 16 CFR Part 255 affiliate disclosure.
     - docs/terms.html: FTC 16 CFR Part 255 affiliate disclosure with verbatim trigger phrase.
  5. Cross-Device Responsive Layout & Zero Overflow via Playwright:
     - Starts an in-process ephemeral HTTP server serving docs/.
     - Drives Playwright Chromium headless across 3 viewports:
         * Mobile: 375 x 667
         * Tablet: 768 x 1024
         * Desktop: 1280 x 800
     - Asserts document.documentElement.scrollWidth <= window.innerWidth on all 4 pages.
     - Asserts zero unhandled console errors or page errors.
  6. Social Preview Card & Metadata Integrity:
     - Parses index.html, privacy.html, terms.html, support.html, and quiz/index.html.
     - Verifies og:image and twitter:image point to local 1200x630 PNG assets under 1 MB.
     - Verifies twitter:card="summary_large_image", og:image:type="image/png",
       matching og:image:width="1200" / og:image:height="630", and non-empty
       og:image:alt and twitter:image:alt attributes.
  7. No Internal Markdown Files in docs/:
     - Recursively scans docs/ and fails if any .md file exists under the GitHub Pages root.
"""

import argparse
import http.server
import os
import re
import socketserver
import struct
import sys
import threading
import time
import zlib
from pathlib import Path
from typing import List, Optional, Tuple
from urllib.parse import urlparse

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = WORKSPACE_ROOT / "docs"

REQUIRED_FILES = [
    "index.html",
    "privacy.html",
    "terms.html",
    "support.html",
    "quiz/index.html",
    "assets/styles.css",
    "CNAME",
]

PAGES_TO_VERIFY = [
    "index.html",
    "privacy.html",
    "terms.html",
    "support.html",
    "quiz/index.html",
]

SOCIAL_PAGES_TO_VERIFY = [
    "index.html",
    "privacy.html",
    "terms.html",
    "support.html",
    "quiz/index.html",
]

SOCIAL_SITE_ORIGIN = "https://yearly.click/"
EXPECTED_OG_IMAGE_WIDTH = 1200
EXPECTED_OG_IMAGE_HEIGHT = 630
MAX_OG_IMAGE_BYTES = 1024 * 1024  # 1 MB

VIEWPORTS = [
    {"name": "mobile", "width": 375, "height": 667},
    {"name": "tablet", "width": 768, "height": 1024},
    {"name": "lg", "width": 1024, "height": 768},
    {"name": "desktop", "width": 1280, "height": 800},
]

TITLE_MIN_LEN = 30
TITLE_MAX_LEN = 60
DESCRIPTION_MIN_LEN = 120
DESCRIPTION_MAX_LEN = 160

# Legal verbatim specifications
GOOGLE_LIMITED_USE_POLICY_URL = "https://developers.google.com/terms/api-services-user-data-policy"

GOOGLE_LIMITED_USE_STATEMENT = (
    "The use of raw or derived user data received from Workspace APIs "
    "will adhere to the Google User Data Policy, including the Limited Use requirements"
)

GOOGLE_NEGATIVE_COVENANTS = [
    (
        "Principle of Least Privilege",
        "request only the narrowest, most granular permissions",
        "celebration detection and calendar reminder features",
    ),
    (
        "Prohibited AI/ML Model Training",
        "never used to develop, train, improve, or fine-tune",
        "artificial intelligence (AI) and/or machine learning (ML) models",
    ),
    (
        "Prohibited Transfer to Third-Party AI/ML Services",
        "never transferred or sold to third parties",
        "external AI platforms for model training or profiling purposes",
    ),
    (
        "No Prohibited Uses & No Advertising",
        "never used for serving advertisements",
        "credit scoring, data broking, or commercial cold messaging",
    ),
    (
        "No Human Access",
        "No human is permitted to read your Google Calendar data",
        "explicit affirmative consent",
    ),
]

FTC_TRIGGER_PHRASE = "affiliate commission or referral fee at no extra cost to you"
FTC_CITATION = "FTC 16 CFR Part 255"


def read_png_dimensions(image_path: Path) -> Tuple[int, int]:
    """Reads actual (width, height) from a PNG file's IHDR chunk using stdlib only."""
    with image_path.open("rb") as f:
        header = f.read(24)
    if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
        raise ValueError(f"{image_path.name} is not a valid PNG image")
    width, height = struct.unpack(">II", header[16:24])
    return width, height


def _get_meta_content(soup: BeautifulSoup, attr_name: str, attr_value: str) -> str:
    """Returns trimmed content attribute of a matching <meta> tag, or empty string."""
    tag = soup.find("meta", attrs={attr_name: attr_value})
    if not tag:
        return ""
    return (tag.get("content") or "").strip()


def normalize_text(text: str) -> str:
    """Collapses whitespace and normalizes punctuation for reliable text comparison."""
    if not text:
        return ""
    # Replace non-breaking spaces, trademark symbols, and common unicode quotes/dashes
    text = text.replace("\u00a0", " ").replace("\u2122", "").replace("\u201c", '"').replace("\u201d", '"')
    text = text.replace("\u2018", "'").replace("\u2019", "'").replace("\u2014", "--")
    # Collapse multiple whitespaces
    text = re.sub(r"\s+", " ", text).strip()
    # Normalize space before punctuation introduced by HTML tag boundaries (e.g. "Policy , including" -> "Policy, including")
    text = re.sub(r"\s+([,.:;?!])", r"\1", text)
    return text


class WebsiteVerifier:
    def __init__(self, docs_dir: Path, forbid_markdown: bool = True):
        self.docs_dir = docs_dir
        self.forbid_markdown = forbid_markdown
        self.failures: List[str] = []
        self.warnings: List[str] = []
        self.passed_checks = 0
        self.total_checks = 0

    def record_pass(self, description: str):
        self.passed_checks += 1
        self.total_checks += 1
        print(f"  ✓ {description}")

    def record_fail(self, description: str, error_detail: str):
        self.total_checks += 1
        msg = f"{description}: {error_detail}"
        self.failures.append(msg)
        print(f"  ✗ {msg}")

    # =========================================================================
    # CHECK 1: File Existence
    # =========================================================================
    def check_file_existence(self):
        print("\n[CHECK 1] Required File Existence in docs/")
        for filename in REQUIRED_FILES:
            filepath = self.docs_dir / filename
            if filepath.is_file():
                size = filepath.stat().st_size
                if size > 0:
                    self.record_pass(f"docs/{filename} exists ({size} bytes)")
                else:
                    self.record_fail(f"docs/{filename}", "File is empty (0 bytes)")
            else:
                self.record_fail(f"docs/{filename}", "File does not exist")

    # =========================================================================
    # CHECK 2: CNAME Exact Content
    # =========================================================================
    def check_cname_content(self):
        print("\n[CHECK 2] CNAME Content Exact Fidelity")
        cname_path = self.docs_dir / "CNAME"
        if not cname_path.is_file():
            self.record_fail("docs/CNAME", "File does not exist, cannot verify content")
            return

        try:
            raw_content = cname_path.read_text(encoding="utf-8")
            trimmed = raw_content.strip()
            lines = [line.strip() for line in raw_content.splitlines() if line.strip()]

            if len(lines) > 1:
                self.record_fail(
                    "docs/CNAME content",
                    f"Expected single-line domain, found multiple lines: {lines}",
                )
            elif trimmed == "yearly.click":
                self.record_pass("docs/CNAME contains exactly 'yearly.click'")
            else:
                self.record_fail(
                    "docs/CNAME content",
                    f"Expected 'yearly.click', got '{trimmed}'",
                )
        except Exception as e:
            self.record_fail("docs/CNAME read error", str(e))

    # =========================================================================
    # CHECK 3: Verbatim Legal Disclosures
    # =========================================================================
    def check_legal_disclosures(self):
        print("\n[CHECK 3] Legal & Regulatory Verbatim Disclosures")

        # 3A: docs/privacy.html Google Limited Use Statement & Covenants
        privacy_path = self.docs_dir / "privacy.html"
        if not privacy_path.is_file():
            self.record_fail("docs/privacy.html", "File does not exist for legal verification")
        else:
            try:
                content = privacy_path.read_text(encoding="utf-8")
                soup = BeautifulSoup(content, "html.parser")
                norm_page_text = normalize_text(soup.get_text(separator=" "))

                # Core Limited Use Statement
                if normalize_text(GOOGLE_LIMITED_USE_STATEMENT).lower() in norm_page_text.lower():
                    self.record_pass("privacy.html: Google Limited Use core statement matched verbatim")
                else:
                    self.record_fail(
                        "privacy.html: Google Limited Use statement",
                        f"Expected verbatim phrase: '{GOOGLE_LIMITED_USE_STATEMENT}'",
                    )

                # Hyperlink to Google policy
                links = [a.get("href", "").strip() for a in soup.find_all("a", href=True)]
                if any(href.rstrip("/") == GOOGLE_LIMITED_USE_POLICY_URL.rstrip("/") for href in links):
                    self.record_pass(
                        f"privacy.html: Hyperlink to official policy URL verified ({GOOGLE_LIMITED_USE_POLICY_URL})"
                    )
                else:
                    self.record_fail(
                        "privacy.html: Google Policy URL link",
                        f"Missing required link to {GOOGLE_LIMITED_USE_POLICY_URL}",
                    )

                # 5 Operational Guarantees / Negative Covenants
                for covenant_name, phrase_a, phrase_b in GOOGLE_NEGATIVE_COVENANTS:
                    matched_a = phrase_a.lower() in norm_page_text.lower()
                    matched_b = phrase_b.lower() in norm_page_text.lower() if phrase_b else True
                    if matched_a and matched_b:
                        self.record_pass(f"privacy.html: Negative covenant '{covenant_name}' verified")
                    else:
                        missing = []
                        if not matched_a:
                            missing.append(f"'{phrase_a}'")
                        if not matched_b:
                            missing.append(f"'{phrase_b}'")
                        self.record_fail(
                            f"privacy.html: Covenant '{covenant_name}'",
                            f"Missing required phrasing: {', '.join(missing)}",
                        )

                # FTC Disclosure in privacy.html
                if FTC_CITATION.lower() in norm_page_text.lower():
                    self.record_pass(f"privacy.html: '{FTC_CITATION}' citation present")
                else:
                    self.record_fail(
                        "privacy.html: FTC Disclosure",
                        f"Missing '{FTC_CITATION}' citation",
                    )

                if FTC_TRIGGER_PHRASE.lower() in norm_page_text.lower():
                    self.record_pass(
                        f"privacy.html: Verbatim FTC trigger phrase present ('{FTC_TRIGGER_PHRASE}')"
                    )
                else:
                    self.record_fail(
                        "privacy.html: FTC Trigger Phrase",
                        f"Missing verbatim phrase: '{FTC_TRIGGER_PHRASE}'",
                    )

            except Exception as e:
                self.record_fail("privacy.html legal parse error", str(e))

        # 3B: docs/terms.html FTC 16 CFR Part 255 Affiliate Disclosure
        terms_path = self.docs_dir / "terms.html"
        if not terms_path.is_file():
            self.record_fail("docs/terms.html", "File does not exist for legal verification")
        else:
            try:
                content = terms_path.read_text(encoding="utf-8")
                soup = BeautifulSoup(content, "html.parser")
                norm_page_text = normalize_text(soup.get_text(separator=" "))

                if FTC_CITATION.lower() in norm_page_text.lower():
                    self.record_pass(f"terms.html: '{FTC_CITATION}' citation present")
                else:
                    self.record_fail(
                        "terms.html: FTC Disclosure",
                        f"Missing '{FTC_CITATION}' citation",
                    )

                if FTC_TRIGGER_PHRASE.lower() in norm_page_text.lower():
                    self.record_pass(
                        f"terms.html: Verbatim FTC trigger phrase present ('{FTC_TRIGGER_PHRASE}')"
                    )
                else:
                    self.record_fail(
                        "terms.html: FTC Trigger Phrase",
                        f"Missing verbatim phrase: '{FTC_TRIGGER_PHRASE}'",
                    )

            except Exception as e:
                self.record_fail("terms.html legal parse error", str(e))

    # =========================================================================
    # CHECK 4: Internal Link & Anchor Integrity (0 Broken Links)
    # =========================================================================
    def check_link_integrity(self):
        print(f"\n[CHECK 4] Internal Link & Anchor Integrity Across All {len(PAGES_TO_VERIFY)} Pages")
        docs_root = self.docs_dir.resolve()
        parsed_soups = {}

        # Pre-load soups for fast target anchor inspection
        for page_name in PAGES_TO_VERIFY:
            page_path = docs_root / page_name
            if page_path.is_file():
                try:
                    parsed_soups[page_name] = BeautifulSoup(
                        page_path.read_text(encoding="utf-8"), "html.parser"
                    )
                except Exception as e:
                    self.record_fail(f"{page_name} HTML parse", str(e))

        if not parsed_soups:
            self.record_fail("Link Integrity", "No HTML files found to parse")
            return

        for source_page, soup in parsed_soups.items():
            anchors = soup.find_all("a", href=True)
            link_count = len(anchors)
            broken_on_page = 0

            for a in anchors:
                href = a["href"].strip()
                if not href or href == "#":
                    continue

                # Skip non-HTTP protocols
                if href.startswith(("mailto:", "tel:", "javascript:")):
                    continue

                # Skip external links (syntactic check)
                if href.startswith(("http://", "https://", "//")):
                    continue

                # Handle same-page anchor link: #section-id
                if href.startswith("#"):
                    anchor_id = href[1:]
                    if anchor_id and anchor_id.lower() != "top":
                        target_element = soup.find(id=anchor_id) or soup.find(attrs={"name": anchor_id})
                        if not target_element:
                            broken_on_page += 1
                            self.record_fail(
                                f"{source_page}: broken internal anchor '{href}'",
                                f"No element with id='{anchor_id}' or name='{anchor_id}' in {source_page}",
                            )
                    continue

                # Handle root-relative and relative page links (with optional anchor)
                # Examples: '/', '/#how-it-works', '/quiz/', 'quiz/', '../support.html', 'privacy.html#google-limited-use'
                parsed_url = urlparse(href)
                raw_path = parsed_url.path
                target_anchor = parsed_url.fragment

                if raw_path.startswith("/"):
                    clean_path = raw_path.lstrip("/")
                    target_file_path = (docs_root / (clean_path or "index.html")).resolve()
                else:
                    source_dir = (docs_root / source_page).parent
                    if raw_path in ("", "."):
                        target_file_path = (docs_root / source_page).resolve()
                    else:
                        target_file_path = (source_dir / raw_path).resolve()

                if target_file_path.is_dir():
                    target_file_path = (target_file_path / "index.html").resolve()

                # Verify file exists within docs directory
                try:
                    target_file_name = target_file_path.relative_to(docs_root).as_posix()
                except ValueError:
                    broken_on_page += 1
                    self.record_fail(
                        f"{source_page}: link escapes docs/ root '{href}'",
                        f"Resolved path {target_file_path} is outside {docs_root}",
                    )
                    continue

                if not target_file_path.is_file():
                    broken_on_page += 1
                    self.record_fail(
                        f"{source_page}: broken relative link '{href}'",
                        f"Target file does not exist: docs/{target_file_name}",
                    )
                    continue

                # Verify target anchor if specified
                if target_anchor and target_anchor.lower() != "top":
                    target_soup = parsed_soups.get(target_file_name)
                    if not target_soup and target_file_path.suffix in [".html", ".htm"]:
                        try:
                            target_soup = BeautifulSoup(
                                target_file_path.read_text(encoding="utf-8"), "html.parser"
                            )
                            parsed_soups[target_file_name] = target_soup
                        except Exception:
                            pass

                    if target_soup:
                        target_elem = target_soup.find(id=target_anchor) or target_soup.find(
                            attrs={"name": target_anchor}
                        )
                        if not target_elem:
                            broken_on_page += 1
                            self.record_fail(
                                f"{source_page}: broken cross-page anchor in '{href}'",
                                f"No element with id='{target_anchor}' in docs/{target_file_name}",
                            )

            if broken_on_page == 0:
                self.record_pass(f"{source_page}: All {link_count} links & anchors verified intact")

    # =========================================================================
    # CHECK 4B: Page Metadata, Canonical Home Links & Quiz Navigation
    # =========================================================================
    def check_metadata_and_canonical_links(self):
        print(f"\n[CHECK 4B] Page Metadata, Canonical '/' Links & Quiz Navigation Across All {len(PAGES_TO_VERIFY)} Pages")
        for page_name in PAGES_TO_VERIFY:
            page_path = self.docs_dir / page_name
            if not page_path.is_file():
                self.record_fail(f"{page_name} metadata", f"File does not exist: docs/{page_name}")
                continue

            try:
                soup = BeautifulSoup(page_path.read_text(encoding="utf-8"), "html.parser")
            except Exception as e:
                self.record_fail(f"{page_name} metadata parse", str(e))
                continue

            # Title length check (30-60 chars)
            title_tag = soup.find("title")
            title_text = normalize_text(title_tag.get_text()) if title_tag else ""
            if TITLE_MIN_LEN <= len(title_text) <= TITLE_MAX_LEN:
                self.record_pass(f"{page_name}: <title> length OK ({len(title_text)} chars)")
            else:
                self.record_fail(
                    f"{page_name}: <title> length out of range",
                    f"Got {len(title_text)} chars ('{title_text}'); expected {TITLE_MIN_LEN}-{TITLE_MAX_LEN} chars",
                )

            # Meta description length check (120-160 chars)
            desc_tag = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
            desc_text = normalize_text(desc_tag.get("content", "")) if desc_tag else ""
            if DESCRIPTION_MIN_LEN <= len(desc_text) <= DESCRIPTION_MAX_LEN:
                self.record_pass(f"{page_name}: meta description length OK ({len(desc_text)} chars)")
            else:
                self.record_fail(
                    f"{page_name}: meta description length out of range",
                    f"Got {len(desc_text)} chars; expected {DESCRIPTION_MIN_LEN}-{DESCRIPTION_MAX_LEN} chars",
                )

            # Canonical '/' home links (no internal index.html references)
            hrefs = [a.get("href", "").strip() for a in soup.find_all("a", href=True)]
            non_canonical = [
                h for h in hrefs
                if not h.startswith(("http://", "https://", "//", "mailto:", "tel:", "javascript:"))
                and urlparse(h).path.rstrip("/").endswith("index.html")
            ]
            if not non_canonical:
                self.record_pass(f"{page_name}: Zero non-canonical index.html internal links")
            else:
                self.record_fail(
                    f"{page_name}: non-canonical index.html link(s) found",
                    f"Replace with '/' or '/#...': {non_canonical[:5]}",
                )

            if page_name != "index.html":
                if "/" in hrefs:
                    self.record_pass(f"{page_name}: Canonical '/' home link present")
                else:
                    self.record_fail(
                        f"{page_name}: missing canonical '/' home link",
                        "Expected at least one <a href=\"/\"> link",
                    )

            if page_name != "quiz/index.html":
                if any(h in ("/quiz/", "quiz/") for h in hrefs):
                    self.record_pass(f"{page_name}: Memory Quiz (/quiz/) link present in navigation")
                else:
                    self.record_fail(
                        f"{page_name}: missing /quiz/ navigation link",
                        "Expected at least one link to '/quiz/' or 'quiz/'",
                    )

    # =========================================================================
    # CHECK 5: Social Preview Card & Metadata Integrity (All 5 Pages)
    # =========================================================================
    def check_social_metadata(self):
        print("\n[CHECK 5] Social Preview Card & Metadata Integrity Across All 5 Pages")
        for page_name in SOCIAL_PAGES_TO_VERIFY:
            page_path = self.docs_dir / page_name
            if not page_path.is_file():
                self.record_fail(
                    f"Social metadata for {page_name}",
                    f"File does not exist: docs/{page_name}",
                )
                continue

            try:
                soup = BeautifulSoup(page_path.read_text(encoding="utf-8"), "html.parser")
            except Exception as e:
                self.record_fail(f"{page_name} social metadata HTML parse", str(e))
                continue

            page_errors = []

            og_image = _get_meta_content(soup, "property", "og:image")
            og_image_type = _get_meta_content(soup, "property", "og:image:type")
            og_image_width = _get_meta_content(soup, "property", "og:image:width")
            og_image_height = _get_meta_content(soup, "property", "og:image:height")
            og_image_alt = _get_meta_content(soup, "property", "og:image:alt")

            twitter_card = _get_meta_content(soup, "name", "twitter:card")
            twitter_image = _get_meta_content(soup, "name", "twitter:image")
            twitter_image_alt = _get_meta_content(soup, "name", "twitter:image:alt")

            if twitter_card != "summary_large_image":
                page_errors.append(
                    f"twitter:card expected 'summary_large_image', got '{twitter_card}'"
                )

            if og_image_type != "image/png":
                page_errors.append(
                    f"og:image:type expected 'image/png', got '{og_image_type}'"
                )

            if not og_image_alt:
                page_errors.append("missing or empty og:image:alt")

            if not twitter_image_alt:
                page_errors.append("missing or empty twitter:image:alt")

            if not og_image.startswith(f"{SOCIAL_SITE_ORIGIN}assets/"):
                page_errors.append(
                    f"og:image must be an absolute URL under {SOCIAL_SITE_ORIGIN}assets/, got '{og_image}'"
                )

            if not twitter_image.startswith(f"{SOCIAL_SITE_ORIGIN}assets/"):
                page_errors.append(
                    f"twitter:image must be an absolute URL under {SOCIAL_SITE_ORIGIN}assets/, got '{twitter_image}'"
                )
            elif og_image and twitter_image != og_image:
                page_errors.append(
                    f"twitter:image ('{twitter_image}') does not match og:image ('{og_image}')"
                )

            actual_dims = None
            asset_size = 0
            if og_image.startswith(SOCIAL_SITE_ORIGIN):
                rel_asset = og_image[len(SOCIAL_SITE_ORIGIN):]
                asset_path = (self.docs_dir / rel_asset).resolve()
                docs_root = self.docs_dir.resolve()
                try:
                    asset_path.relative_to(docs_root)
                except ValueError:
                    page_errors.append(f"og:image resolves outside docs/: '{og_image}'")
                    asset_path = None

                if asset_path is not None:
                    if not asset_path.is_file():
                        page_errors.append(f"og:image asset does not exist: docs/{rel_asset}")
                    else:
                        asset_size = asset_path.stat().st_size
                        if asset_size == 0 or asset_size > MAX_OG_IMAGE_BYTES:
                            page_errors.append(
                                f"og:image asset docs/{rel_asset} size {asset_size} bytes "
                                f"(must be > 0 and <= {MAX_OG_IMAGE_BYTES} bytes)"
                            )
                        try:
                            actual_dims = read_png_dimensions(asset_path)
                        except ValueError as err:
                            page_errors.append(str(err))

            if actual_dims is not None:
                actual_w, actual_h = actual_dims
                if (actual_w, actual_h) != (EXPECTED_OG_IMAGE_WIDTH, EXPECTED_OG_IMAGE_HEIGHT):
                    page_errors.append(
                        f"og:image actual dimensions {actual_w}x{actual_h} "
                        f"(expected {EXPECTED_OG_IMAGE_WIDTH}x{EXPECTED_OG_IMAGE_HEIGHT})"
                    )
                if og_image_width != str(actual_w):
                    page_errors.append(
                        f"og:image:width expected '{actual_w}', got '{og_image_width}'"
                    )
                if og_image_height != str(actual_h):
                    page_errors.append(
                        f"og:image:height expected '{actual_h}', got '{og_image_height}'"
                    )
            else:
                if og_image_width != str(EXPECTED_OG_IMAGE_WIDTH):
                    page_errors.append(
                        f"og:image:width expected '{EXPECTED_OG_IMAGE_WIDTH}', got '{og_image_width}'"
                    )
                if og_image_height != str(EXPECTED_OG_IMAGE_HEIGHT):
                    page_errors.append(
                        f"og:image:height expected '{EXPECTED_OG_IMAGE_HEIGHT}', got '{og_image_height}'"
                    )

            if page_errors:
                for err in page_errors:
                    self.record_fail(f"{page_name} social metadata", err)
            else:
                self.record_pass(
                    f"{page_name}: social card verified ({og_image}, "
                    f"{EXPECTED_OG_IMAGE_WIDTH}x{EXPECTED_OG_IMAGE_HEIGHT}, {asset_size} bytes, "
                    f"summary_large_image, alt text present)"
                )

    # =========================================================================
    # CHECK 6: Playwright Multi-Viewport Responsive & Overflow Audit
    # =========================================================================
    def check_responsive_layout(self):
        print("\n[CHECK 6] Playwright Headless Chromium Responsive & Overflow Audit")

        # Start ephemeral local HTTP server serving dynamically from self.docs_dir
        serve_dir = str(self.docs_dir)

        class QuietDocsHTTPHandler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=serve_dir, **kwargs)

            def log_message(self, format, *args):
                pass

        server = socketserver.TCPServer(("127.0.0.1", 0), QuietDocsHTTPHandler)
        port = server.server_address[1]
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        base_url = f"http://127.0.0.1:{port}"

        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context()

                for page_name in PAGES_TO_VERIFY:
                    page_path = self.docs_dir / page_name
                    if not page_path.is_file():
                        self.record_fail(
                            f"Responsive layout for {page_name}",
                            f"Cannot test: docs/{page_name} does not exist",
                        )
                        continue

                    for vp in VIEWPORTS:
                        vp_label = f"{page_name} @ {vp['name']} ({vp['width']}x{vp['height']})"
                        console_errors = []
                        page_errors = []

                        page = context.new_page()
                        page.set_viewport_size({"width": vp["width"], "height": vp["height"]})

                        page.on(
                            "console",
                            lambda msg: console_errors.append(msg.text)
                            if msg.type == "error"
                            else None,
                        )
                        page.on("pageerror", lambda exc: page_errors.append(str(exc)))

                        target_url = f"{base_url}/{page_name}"
                        try:
                            response = page.goto(target_url, wait_until="load", timeout=4000)
                            try:
                                page.wait_for_load_state("networkidle", timeout=1000)
                            except Exception:
                                pass

                            if not response or response.status != 200:
                                status = response.status if response else "No response"
                                self.record_fail(
                                    vp_label,
                                    f"HTTP status {status} (expected 200)",
                                )
                                page.close()
                                continue

                            # JavaScript evaluation for horizontal overflow
                            overflow_data = page.evaluate("""() => {
                                const winWidth = window.innerWidth;
                                const docWidth = document.documentElement.scrollWidth;
                                const bodyWidth = document.body ? document.body.scrollWidth : 0;
                                
                                // Tolerance of 1px for browser sub-pixel rounding
                                const hasOverflow = (docWidth > winWidth + 1) || (bodyWidth > winWidth + 1);
                                
                                let offenders = [];
                                if (hasOverflow) {
                                    const all = document.querySelectorAll('*');
                                    for (const el of all) {
                                        const r = el.getBoundingClientRect();
                                        if (r.right > winWidth + 1) {
                                            offenders.push({
                                                tag: el.tagName.toLowerCase(),
                                                id: el.id || '',
                                                className: (typeof el.className === 'string' ? el.className.slice(0, 50) : ''),
                                                right: Math.round(r.right),
                                                limit: winWidth
                                            });
                                        }
                                    }
                                }
                                return {
                                    winWidth,
                                    docWidth,
                                    bodyWidth,
                                    hasOverflow,
                                    offenders: offenders.slice(0, 3)
                                };
                            }""")

                            if overflow_data["hasOverflow"]:
                                self.record_fail(
                                    vp_label,
                                    f"Horizontal overflow! docWidth={overflow_data['docWidth']}px, "
                                    f"bodyWidth={overflow_data['bodyWidth']}px > windowWidth={overflow_data['winWidth']}px. "
                                    f"Offending elements: {overflow_data['offenders']}",
                                )
                            else:
                                self.record_pass(
                                    f"{vp_label}: 0 horizontal overflow (docWidth={overflow_data['docWidth']}px <= {overflow_data['winWidth']}px)"
                                )

                            # Uncaught JS exceptions are always failures
                            if page_errors:
                                self.record_fail(
                                    f"{vp_label} page errors",
                                    f"Uncaught JavaScript exceptions: {page_errors[:2]}",
                                )

                            # Filter benign external network connection errors in offline/sandboxed mode
                            real_console_errors = [
                                err for err in console_errors
                                if not any(ign in err for ign in ["net::ERR_", "favicon.ico", "Failed to load resource"])
                            ]
                            if real_console_errors:
                                self.record_fail(
                                    f"{vp_label} console errors",
                                    f"Encountered {len(real_console_errors)} error(s): {real_console_errors[:2]}",
                                )

                        except Exception as e:
                            self.record_fail(vp_label, f"Playwright navigation failed: {e}")
                        finally:
                            page.close()

                context.close()
                browser.close()

        except Exception as e:
            self.record_fail("Playwright Suite Execution", str(e))
        finally:
            server.shutdown()

    # =========================================================================
    # CHECK 7: Compiled Tailwind CSS & Zero Play CDN
    # =========================================================================
    def check_compiled_tailwind_css(self):
        print(f"\n[CHECK 7] Compiled Tailwind CSS & Zero Play CDN Across All {len(PAGES_TO_VERIFY)} Pages")
        for page_name in PAGES_TO_VERIFY:
            page_path = self.docs_dir / page_name
            if not page_path.is_file():
                self.record_fail(
                    f"{page_name} Tailwind CSS check",
                    f"File does not exist: docs/{page_name}",
                )
                continue

            raw_html = page_path.read_text(encoding="utf-8")
            if re.search(r"cdn\.tailwindcss\.com|tailwind\.config", raw_html, re.I):
                self.record_fail(
                    f"{page_name}: Tailwind Play CDN or inline tailwind.config found",
                    "Remove cdn.tailwindcss.com and inline tailwind.config; use compiled assets/styles.css",
                )
            else:
                self.record_pass(f"{page_name}: Zero cdn.tailwindcss.com or tailwind.config references")

            expected_href = "../assets/styles.css" if "/" in page_name else "assets/styles.css"
            soup = BeautifulSoup(raw_html, "html.parser")
            stylesheet_links = soup.find_all(
                "link",
                rel=lambda v: v and "stylesheet" in (v if isinstance(v, list) else [v]),
            )
            hrefs = [link.get("href", "").strip() for link in stylesheet_links]
            if len(stylesheet_links) == 1 and hrefs == [expected_href]:
                self.record_pass(
                    f"{page_name}: Links to exactly 1 compiled stylesheet '{expected_href}'"
                )
            else:
                self.record_fail(
                    f"{page_name}: expected exactly 1 stylesheet link '{expected_href}'",
                    f"Found {len(stylesheet_links)} stylesheet link(s): {hrefs}",
                )

    # =========================================================================
    # CHECK 8: No Internal Markdown Files in docs/
    # =========================================================================
    def check_no_markdown_files(self):
        print("\n[CHECK 8] No Markdown (.md) Files Published Under docs/")
        markdown_files = sorted(
            str(path.relative_to(self.docs_dir).as_posix())
            for path in self.docs_dir.rglob("*")
            if path.is_file() and path.suffix.lower() == ".md"
        )
        if markdown_files:
            self.record_fail(
                "docs/ contains Markdown files",
                f"Move internal Markdown files out of docs/ (found {len(markdown_files)}): {', '.join(markdown_files)}",
            )
        else:
            self.record_pass("Zero Markdown (.md) files found under docs/")

    # =========================================================================
    # Runner & Summary
    # =========================================================================
    def run_all(self) -> int:
        start_time = time.time()
        print("=" * 75)
        print("  YEARLY STATIC WEBSITE (yearly.click) ACCEPTANCE VERIFICATION")
        print(f"  Target Root: {self.docs_dir}")
        print("=" * 75)

        self.check_file_existence()
        self.check_cname_content()
        self.check_legal_disclosures()
        self.check_link_integrity()
        self.check_metadata_and_canonical_links()
        self.check_social_metadata()
        self.check_responsive_layout()
        self.check_compiled_tailwind_css()
        if self.forbid_markdown:
            self.check_no_markdown_files()

        elapsed = time.time() - start_time

        print("\n" + "=" * 75)
        print(f"  VERIFICATION SUMMARY (Completed in {elapsed:.2f}s)")
        print(f"  Checks: {self.passed_checks}/{self.total_checks} passed")
        print("=" * 75)

        if not self.failures:
            print("\n🎉 ALL ACCEPTANCE CRITERIA PASSED! (GREEN STATE)")
            print("Website is ready for deployment and compliance review.")
            return 0
        else:
            print(f"\n❌ {len(self.failures)} FAILURE(S) DETECTED (EXPECTED RED STATE):")
            for idx, failure in enumerate(self.failures, 1):
                print(f"  {idx}. {failure}")
            print("\nStatus: RED (Implementation pending or in progress)")
            return 1


def _write_minimal_png(path: Path, width: int, height: int) -> None:
    """Writes a minimal valid PNG of the given dimensions for self-test fixtures."""
    def _chunk(chunk_type: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + chunk_type
            + data
            + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    # 1 filter byte + 3 RGB bytes per pixel per row, compressed cleanly with zlib
    raw_scanlines = b"\x00" + (b"\x00" * (width * 3))
    compressed = zlib.compress(raw_scanlines * height, level=9)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", compressed)
        + _chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png_bytes)


def run_self_test() -> int:
    """Self-test harness verifying that WebsiteVerifier properly validates a compliant site."""
    import tempfile
    print("Running WebsiteVerifier self-test against compliant fixture...")
    with tempfile.TemporaryDirectory() as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        (tmp_dir / "CNAME").write_text("yearly.click\n", encoding="utf-8")
        (tmp_dir / "assets").mkdir(parents=True, exist_ok=True)
        (tmp_dir / "assets" / "styles.css").write_text("body{margin:0}\n", encoding="utf-8")
        _write_minimal_png(tmp_dir / "assets" / "og-card-default.png", 1200, 630)
        _write_minimal_png(tmp_dir / "assets" / "og-card-quiz.png", 1200, 630)

        def _social_head(image_file: str, alt_text: str) -> str:
            url = f"https://yearly.click/assets/{image_file}"
            return (
                f'  <meta property="og:image" content="{url}">\n'
                f'  <meta property="og:image:type" content="image/png">\n'
                f'  <meta property="og:image:width" content="1200">\n'
                f'  <meta property="og:image:height" content="630">\n'
                f'  <meta property="og:image:alt" content="{alt_text}">\n'
                f'  <meta name="twitter:card" content="summary_large_image">\n'
                f'  <meta name="twitter:image" content="{url}">\n'
                f'  <meta name="twitter:image:alt" content="{alt_text}">'
            )

        # privacy.html fixture
        (tmp_dir / "privacy.html").write_text(
            f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Privacy Policy — Yearly for Google Calendar</title>
  <meta name="description" content="Privacy Policy for Yearly, the Google Calendar gifting assistant. Learn how we protect your data under Google Limited Use, GDPR, and CCPA.">
{_social_head("og-card-default.png", "Yearly Privacy Policy preview card")}
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body style="margin: 0; padding: 20px; font-family: sans-serif; box-sizing: border-box;">
  <nav><a href="/">Home</a> | <a href="/#how-it-works">How It Works</a> | <a href="/quiz/">Memory Quiz</a> | <a href="terms.html">Terms</a> | <a href="support.html">Support</a></nav>
  <h1>Privacy Policy</h1>
  <div id="google-limited-use">
    <h3>Google API Services User Data Policy Compliance</h3>
    <p>&ldquo;The use of raw or derived user data received from Workspace APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google User Data Policy</a>, including the Limited Use requirements.&rdquo;</p>
    <ul>
      <li><strong>Principle of Least Privilege:</strong> We request only the narrowest, most granular permissions required to execute user-facing celebration detection and calendar reminder features.</li>
      <li><strong>Prohibited AI/ML Model Training:</strong> Raw and aggregated/anonymized Google Workspace™ user data is <strong>never</strong> used to develop, train, improve, or fine-tune generalized or foundation artificial intelligence (AI) and/or machine learning (ML) models.</li>
      <li><strong>Prohibited Transfer to Third-Party AI/ML Services:</strong> Google Workspace™ user data received via Google™ APIs is never transferred or sold to third parties or external AI platforms for model training or profiling purposes.</li>
      <li><strong>No Prohibited Uses &amp; No Advertising:</strong> Google™ user data is never used for serving advertisements (including personalized, re-targeted, or interest-based ads), credit scoring, data broking, or commercial cold messaging.</li>
      <li><strong>No Human Access:</strong> No human is permitted to read your Google Calendar™ data unless we have obtained your explicit affirmative consent for technical support, it is required for security audits/investigations, to comply with applicable law, or where data is fully aggregated and anonymized for internal operations.</li>
    </ul>
  </div>
  <div id="affiliate">
    <h3>FTC 16 CFR Part 255</h3>
    <p>Yearly may receive an affiliate commission or referral fee at no extra cost to you.</p>
  </div>
</body>
</html>""",
            encoding="utf-8",
        )

        # terms.html fixture
        (tmp_dir / "terms.html").write_text(
            f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Terms of Service — Yearly for Google Calendar</title>
  <meta name="description" content="Terms of Service for Yearly, the Google Calendar gifting assistant. Review usage terms, FTC affiliate disclosures, and FloristOne fulfillment.">
{_social_head("og-card-default.png", "Yearly Terms of Service preview card")}
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body style="margin: 0; padding: 20px; font-family: sans-serif; box-sizing: border-box;">
  <nav><a href="/">Home</a> | <a href="/quiz/">Memory Quiz</a> | <a href="privacy.html">Privacy</a> | <a href="support.html">Support</a></nav>
  <h1>Terms of Service</h1>
  <div id="disclosure">
    <h3>Affiliate and Commercial Disclosure (FTC 16 CFR Part 255)</h3>
    <p>When you make a purchase through merchant links, Yearly may receive an affiliate commission or referral fee at no extra cost to you.</p>
  </div>
</body>
</html>""",
            encoding="utf-8",
        )

        # support.html fixture
        (tmp_dir / "support.html").write_text(
            f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Support &amp; FAQ — Yearly for Google Calendar</title>
  <meta name="description" content="Yearly Help Center with 12 FAQs on Google Calendar permissions, FloristOne bouquet checkout, and privacy protections. Contact support@yearly.click.">
{_social_head("og-card-default.png", "Yearly Support and FAQ preview card")}
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body style="margin: 0; padding: 20px; font-family: sans-serif; box-sizing: border-box;">
  <nav><a href="/">Home</a> | <a href="/quiz/">Memory Quiz</a> | <a href="privacy.html">Privacy</a> | <a href="terms.html">Terms</a></nav>
  <h1>Support &amp; FAQ</h1>
  <p id="contact">For inquiries, contact support@yearly.click</p>
</body>
</html>""",
            encoding="utf-8",
        )

        # quiz/index.html fixture
        (tmp_dir / "quiz").mkdir(parents=True, exist_ok=True)
        (tmp_dir / "quiz" / "index.html").write_text(
            f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Milestone Memory Quiz — Yearly for Google Calendar</title>
  <meta name="description" content="Take the 60-second Milestone Memory Quiz to test your birthday recall, diagnose panic risk, and see if your Google Calendar reminders are ready.">
{_social_head("og-card-quiz.png", "Yearly Milestone Memory Quiz preview card")}
  <link rel="stylesheet" href="../assets/styles.css">
</head>
<body style="margin: 0; padding: 20px; font-family: sans-serif; box-sizing: border-box;">
  <nav><a href="/">Home</a> | <a href="/#how-it-works">How It Works</a> | <a href="../support.html">Support</a></nav>
  <h1>Milestone Memory Quiz</h1>
</body>
</html>""",
            encoding="utf-8",
        )

        # index.html fixture
        (tmp_dir / "index.html").write_text(
            f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Yearly — Birthday Reminders &amp; Gifts for Google Calendar</title>
  <meta name="description" content="Never forget a birthday or anniversary. Yearly adds smart milestone reminders to Google Calendar and lets you send curated flower bouquets in one click.">
{_social_head("og-card-default.png", "Yearly home preview card")}
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body style="margin: 0; padding: 20px; font-family: sans-serif; box-sizing: border-box;">
  <nav>
    <a href="/">Home</a> |
    <a href="quiz/">Memory Quiz</a> |
    <a href="privacy.html#google-limited-use">Privacy Policy</a> |
    <a href="terms.html#disclosure">Terms</a> |
    <a href="support.html#contact">Support</a>
  </nav>
  <h1>Yearly</h1>
  <section id="how-it-works"><p>Never miss a milestone. Thoughtful gifts in one click.</p></section>
</body>
</html>""",
            encoding="utf-8",
        )

        parsed = parse_args(["--root", str(tmp_dir), "--forbid-markdown"])
        if parsed.root != tmp_dir or not parsed.forbid_markdown:
            print("❌ Self-test failed: CLI argument parsing for --root / --forbid-markdown returned unexpected values.")
            return 1

        verifier = WebsiteVerifier(parsed.root, forbid_markdown=parsed.forbid_markdown)
        clean_rc = verifier.run_all()
        if clean_rc != 0:
            return clean_rc

        # Verify --forbid-markdown fails when any .md file is present under the target root
        print("\n[SELF-TEST] Verifying --forbid-markdown fails when a Markdown file is present...")
        leaked_md = tmp_dir / "internal-notes.md"
        leaked_md.write_text("# Internal notes\n", encoding="utf-8")
        dirty_verifier = WebsiteVerifier(tmp_dir, forbid_markdown=True)
        dirty_verifier.check_no_markdown_files()
        if not dirty_verifier.failures or not any("internal-notes.md" in f for f in dirty_verifier.failures):
            print("❌ Self-test failed: --forbid-markdown did not fail when internal-notes.md was present.")
            return 1
        print("  ✓ --forbid-markdown properly failed on fixture containing internal-notes.md")
        return 0


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Automated acceptance & verification suite for the Yearly static website."
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run the built-in self-test against a synthetic compliant fixture.",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DOCS_DIR,
        help="Target directory to audit (defaults to docs/).",
    )
    parser.add_argument(
        "--forbid-markdown",
        action="store_true",
        help="Fail if any Markdown (.md) file exists under the target directory (also enforced by default).",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None):
    args = parse_args(argv)
    if args.self_test:
        sys.exit(run_self_test())

    verifier = WebsiteVerifier(args.root, forbid_markdown=True)
    sys.exit(verifier.run_all())


if __name__ == "__main__":
    main()
