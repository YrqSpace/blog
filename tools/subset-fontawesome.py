#!/usr/bin/env python3
"""Generate a self-hosted, pruned Font Awesome Free subset for this blog.

The script scans the site's active source files for Font Awesome classes,
keeps only the matching icon rules plus the core/modifier rules the site
actually uses, and subsets the official WOFF2 fonts to those codepoints.

Usage (from the blog directory):
    py tools/subset-fontawesome.py

Requirements:
    py -m pip install fonttools brotli

Outputs (committed to the repository):
    static/fonts/fontawesome/fontawesome-subset.css
    static/fonts/fontawesome/fa-solid-900-subset.woff2
    static/fonts/fontawesome/fa-brands-400-subset.woff2
    static/fonts/fontawesome/fa-regular-400-subset.woff2  (only if used)

After adding a post/template that uses a new icon, rerun this script and
update the version query on `cdn.fontawesome` in hugo.yaml if needed.
"""

from __future__ import annotations

import argparse
import gzip
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

try:
    from fontTools import subset
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit("Missing fonttools. Run: py -m pip install fonttools brotli")


FA_VERSION = "7.3.0"
FA_BASE = f"https://fastly.jsdelivr.net/npm/@fortawesome/fontawesome-free@{FA_VERSION}"
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "static" / "fonts" / "fontawesome"
DEFAULT_CACHE = ROOT / "tools" / ".previews" / "fa-subset"

FONTS = {
    "solid": {
        "source": "fa-solid-900.woff2",
        "output": "fa-solid-900-subset.woff2",
        "family": "Font Awesome 7 Free",
        "weight": 900,
    },
    "brands": {
        "source": "fa-brands-400.woff2",
        "output": "fa-brands-400-subset.woff2",
        "family": "Font Awesome 7 Brands",
        "weight": 400,
    },
    "regular": {
        "source": "fa-regular-400.woff2",
        "output": "fa-regular-400-subset.woff2",
        "family": "Font Awesome 7 Free",
        "weight": 400,
    },
}

# Used directly in themes/solitude/assets/css/solitude/layout/shell.css
# (`.article-container a.headerlink::before { content: "\\f0c1";
# font-family: "FontAwesome"; }`). Keep this glyph and a compatible face.
LEGACY_FONT_FAMILY_GLYPH = 0xF0C1

SCAN_EXCLUDE_PREFIXES = (
    "tools/",
    ".github/",
    "public/",
    "resources/",
    "themes/solitude/examplesite/",
    "themes/solitude/static/",
    "static/fonts/fontawesome/",
)
SCAN_EXCLUDE_NAME_PREFIXES = (
    "readme",
    "license",
    "changelog",
    "contributing",
    "code_of_conduct",
    "security",
)
SCAN_EXCLUDE_SUFFIXES = (
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".avif",
    ".gif",
    ".ico",
    ".svg",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".eot",
    ".pdf",
    ".zip",
)

TOKEN_RE = re.compile(r"(?<![A-Za-z0-9_/.-])fa-([a-z0-9-]+)(?![A-Za-z0-9_.-])")
STYLE_RE = re.compile(r"(?<![A-Za-z0-9_-])(fas|far|fab|fa-solid|fa-regular|fa-brands)(?![A-Za-z0-9_-])")


def fetch(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        return
    print(f"Downloading {url}")
    request = urllib.request.Request(url, headers={"User-Agent": "tink-blog-fontawesome-subsetter"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response, dest.open("wb") as out:
            shutil.copyfileobj(response, out)
    except Exception as error:
        sys.exit(f"Failed to download {url}: {error}")


def tracked_files() -> list[str]:
    try:
        raw = subprocess.check_output(
            ["git", "-C", str(ROOT), "-c", "core.quotepath=false", "ls-files", "-z"]
        )
        return [item for item in raw.decode("utf-8").split("\0") if item]
    except Exception:
        return [
            str(path.relative_to(ROOT)).replace("\\", "/")
            for path in ROOT.rglob("*")
            if path.is_file()
        ]


def active_sources() -> list[tuple[str, str]]:
    sources: list[tuple[str, str]] = []
    for rel in tracked_files():
        low = rel.lower()
        if low.startswith(SCAN_EXCLUDE_PREFIXES):
            continue
        path = ROOT / rel
        if not path.is_file() or path.stat().st_size > 2_000_000:
            continue
        if low.endswith(SCAN_EXCLUDE_SUFFIXES):
            continue
        if Path(rel).name.lower().startswith(SCAN_EXCLUDE_NAME_PREFIXES):
            continue
        if low.endswith((".min.js", ".min.css")) and "themes/" in low:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        sources.append((rel, text))
    return sources


def split_top_level(css: str) -> list[str]:
    rules: list[str] = []
    depth = 0
    start = 0
    quote = None
    escaped = False
    for index, char in enumerate(css):
        if quote:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = None
            continue
        if char in "\"'":
            quote = char
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                rules.append(css[start : index + 1].strip())
                start = index + 1
    if css[start:].strip():
        rules.append(css[start:].strip())
    return rules


def css_unescape(value: str) -> str:
    result: list[str] = []
    index = 0
    while index < len(value):
        char = value[index]
        if char != "\\":
            result.append(char)
            index += 1
            continue
        index += 1
        if index >= len(value):
            break
        match = re.match(r"[0-9a-fA-F]{1,6}", value[index:])
        if match:
            result.append(chr(int(match.group(0), 16)))
            index += len(match.group(0))
            if index < len(value) and value[index] in " \t\r\n\f":
                index += 1
        else:
            result.append(value[index])
            index += 1
    return "".join(result)


def rule_selector(rule: str) -> str:
    return rule.split("{", 1)[0].strip()


def is_core_rule(rule: str) -> bool:
    if rule.startswith("@font-face") or rule.startswith("@keyframes") or rule.startswith("@media"):
        return False
    selector = rule_selector(rule)
    if "--_fa-family" in rule and "display:var(--fa-display" in rule:
        return True
    if ":before" in selector and "content:var(--fa" in rule:
        return True
    if selector.startswith("@supports") and "content:var(--fa" in rule:
        return True
    if selector.startswith(":host,:root"):
        return True
    return selector in {
        ".fa-brands,.fa-classic.fa-brands,.fab",
        ".far",
        ".fa-regular,.far",
        ".fas",
        ".fa-classic,.fas",
        ".fa-solid",
    }


def class_used(selector: str, name: str) -> bool:
    return re.search(rf"\.fa-{re.escape(name)}(?![A-Za-z0-9-])", selector) is not None


def subset_font(source: Path, destination: Path, unicodes: set[int]) -> None:
    options = subset.Options()
    options.flavor = "woff2"
    options.with_zopfli = False
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.recalc_timestamp = False
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=sorted(unicodes))
    subsetter.subset(font)
    destination.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(font, str(destination), options)
    font.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    args = parser.parse_args()
    cache: Path = args.cache_dir.resolve()

    # 1. Which Font Awesome classes does the active site use?
    sources = active_sources()
    tokens: set[str] = set()
    style_tokens: set[str] = set()
    for _, text in sources:
        tokens.update(match.group(1) for match in TOKEN_RE.finditer(text))
        style_tokens.update(match.group(1) for match in STYLE_RE.finditer(text))

    # 2. Load upstream CSS and fonts from cache (downloading on first run).
    fetch(f"{FA_BASE}/css/all.min.css", cache / "all.min.css")
    for spec in FONTS.values():
        fetch(f"{FA_BASE}/webfonts/{spec['source']}", cache / spec["source"])
    css_source = (cache / "all.min.css").read_text(encoding="utf-8")
    rules = split_top_level(css_source)

    icon_rules: list[tuple[list[str], str, str]] = []
    other_rules: list[str] = []
    for rule in rules:
        match = re.match(r'^([^{}]+)\{--fa:"((?:\\.|[^"\\])*)"\}$', rule)
        if match:
            names = re.findall(r"\.fa-([a-z0-9-]+)", match.group(1))
            icon_rules.append((names, css_unescape(match.group(2)), rule))
        else:
            other_rules.append(rule)

    icon_by_name: dict[str, set[str]] = {}
    for names, glyph, _ in icon_rules:
        for name in names:
            icon_by_name.setdefault(name, set()).add(glyph)

    used_icon_names = sorted(token for token in tokens if token in icon_by_name)
    modifier_names = sorted(token for token in tokens if token not in icon_by_name)
    core_rules = [rule for rule in other_rules if is_core_rule(rule)]

    # Each non-icon token must correspond to a core class or a utility rule.
    for name in modifier_names:
        matched = class_used(css_source, name)
        if not matched:
            sys.exit(f"Unknown Font Awesome class token: fa-{name}")

    # 3. Pick the icon rules, core rules, and only the utility rules in use.
    selected: set[str] = set(core_rules)
    for names, _, rule in icon_rules:
        if any(name in used_icon_names for name in names):
            selected.add(rule)

    for name in modifier_names:
        for rule in other_rules:
            if rule in selected or is_core_rule(rule):
                continue
            selector = rule_selector(rule)
            if class_used(selector, name):
                selected.add(rule)

    animation_names: set[str] = set()
    for rule in list(selected):
        animation_names.update(re.findall(r"animation-name:([a-zA-Z0-9_-]+)", rule))
    for rule in other_rules:
        selector = rule_selector(rule)
        for name in animation_names:
            if selector == f"@keyframes {name}":
                selected.add(rule)
        if selector.startswith("@media (prefers-reduced-motion"):
            if any(class_used(rule, modifier) for modifier in modifier_names):
                selected.add(rule)

    ordered_selected = [rule for rule in rules if rule in selected]

    # 4. Work out the glyph codepoints for each required font style.
    fonts_dir = OUT_DIR
    fonts_dir.mkdir(parents=True, exist_ok=True)
    cmaps: dict[str, set[int]] = {}
    original_cmaps: dict[str, set[int]] = {}
    for style, spec in FONTS.items():
        source_font = cache / spec["source"]
        with TTFont(source_font) as font:
            original_cmaps[style] = set((font.getBestCmap() or {}).keys())

    used_codepoints: set[int] = set()
    for name in used_icon_names:
        for glyph in icon_by_name[name]:
            used_codepoints.update(ord(char) for char in glyph)

    needed_styles: list[str] = []
    if used_codepoints & original_cmaps["solid"]:
        needed_styles.append("solid")
    if used_codepoints & original_cmaps["brands"]:
        needed_styles.append("brands")
    if style_tokens & {"far", "fa-regular"} and used_codepoints & original_cmaps["regular"]:
        needed_styles.append("regular")

    codepoints_by_style: dict[str, set[int]] = {}
    for style in needed_styles:
        codepoints = used_codepoints & original_cmaps[style]
        if style == "solid":
            codepoints = set(codepoints) | {LEGACY_FONT_FAMILY_GLYPH}
        codepoints_by_style[style] = codepoints
        destination = fonts_dir / FONTS[style]["output"]
        subset_font(cache / FONTS[style]["source"], destination, codepoints)
        cmaps[style] = codepoints

    # Ensure every used icon is actually present in one of the generated fonts.
    generated_coverage: set[int] = set()
    for codepoints in codepoints_by_style.values():
        generated_coverage |= codepoints
    missing = used_codepoints - generated_coverage
    if missing:
        sys.exit("Missing glyphs in generated subsets: " + ", ".join(f"U+{cp:04X}" for cp in sorted(missing)))

    # 5. Write the minimal CSS: original selected rules + local @font-face rules.
    header = (
        "/*!\n"
        f" * Font Awesome Free {FA_VERSION} — self-hosted subset for this site.\n"
        f" * {len(used_icon_names)} icon classes, {len(used_codepoints)} glyphs.\n"
        " * Generated by tools/subset-fontawesome.py; do not edit by hand.\n"
        " * License: https://fontawesome.com/license/free (Icons CC BY 4.0, Fonts SIL OFL 1.1, Code MIT)\n"
        " */\n"
    )
    css_parts = [header]
    for rule in ordered_selected:
        if rule.startswith("@font-face"):
            continue
        css_parts.append(rule)
        css_parts.append("\n")

    face_rules: list[str] = []
    for style in ("brands", "regular", "solid"):
        if style not in codepoints_by_style:
            continue
        spec = FONTS[style]
        face_rules.append(
            "@font-face{"
            f'font-family:"{spec["family"]}";font-style:normal;font-weight:{spec["weight"]};'
            f'font-display:swap;src:url("/fonts/fontawesome/{spec["output"]}") format("woff2")'
            "}"
        )
    if "solid" in codepoints_by_style:
        face_rules.append(
            "@font-face{"
            f'font-family:"FontAwesome";font-display:swap;'
            f'src:url("/fonts/fontawesome/{FONTS["solid"]["output"]}") format("woff2")'
            "}"
        )
    css_parts.extend(rule + "\n" for rule in face_rules)
    output_css = "".join(css_parts)
    css_path = fonts_dir / "fontawesome-subset.css"
    css_path.write_text(output_css, encoding="utf-8", newline="\n")

    # 6. Human-readable report.
    print(f"Style classes seen: {', '.join(sorted(style_tokens))}")
    print(f"Used icon classes: {len(used_icon_names)} ({len(used_codepoints)} glyphs)")
    print(f"Modifier/utility classes: {', '.join('fa-' + name for name in modifier_names) or '(none)'}")
    print(f"CSS: {len(output_css.encode('utf-8'))} bytes raw, {len(gzip.compress(output_css.encode('utf-8'), 9))} bytes gzip")
    for style in needed_styles:
        destination = fonts_dir / FONTS[style]["output"]
        print(f"{style}: {len(codepoints_by_style[style])} glyphs, {destination.stat().st_size} bytes -> {destination.name}")
    print(f"Wrote {css_path.relative_to(ROOT)} and {len(needed_styles)} font files")


if __name__ == "__main__":
    main()
