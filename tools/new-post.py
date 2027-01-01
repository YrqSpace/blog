#!/usr/bin/env python3
"""新建 TinkerLog 文章：front matter + 封面生成 + 封面上传图床。

最省事：双击工作区根目录的 new-post.bat，按提示输入标题和标签，写完自动打开编辑器。
默认封面是第一次生成的那版墨蓝底 + 米白大字 + 暖橙年轮；旧版纸感可以加 --style paper。

用法示例：
    py tools/new-post.py --title "把博客封面换成脚本生成" ^
        --slug script-cover --tags "Hugo,封面,折腾" ^
        --description "给新文章自动生成 front matter 和一张认得出是 TinkerLog 的封面。"

先只看看封面：
    py tools/new-post.py --title "标题" --dry-run --cover-out preview.jpg

默认只生成草稿；写完把 draft 改成 false（或生成时加 --publish）。
上传默认用旁边的本地克隆 ../hugo-pic-bed（git + SSH 推送到 YrqSpace/hugo-pic-bed）；
设了 GITHUB_TOKEN 时走 Contents API。封面按 YYYY/MM/YYYY-MM-DD-HHmm-cover.jpg 存放。
"""

from __future__ import annotations

import argparse
import base64
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError as exc:  # pragma: no cover
    sys.exit("缺少 Pillow，请先运行：py -m pip install pillow")

try:
    import jieba  # type: ignore

    jieba.setLogLevel(logging.WARNING)
except ImportError:  # 没装也能跑，只是中文断行会按单字处理
    jieba = None  # type: ignore

if not sys.stdout.isatty() and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


ROOT = Path(__file__).resolve().parents[1]
POSTS_DIR = ROOT / "content" / "posts"

DEFAULT_IMAGE_REPO = os.environ.get("TINK_IMAGE_REPO", "YrqSpace/hugo-pic-bed")
DEFAULT_IMAGE_BRANCH = os.environ.get("TINK_IMAGE_BRANCH", "main")
DEFAULT_IMAGE_BASE = os.environ.get(
    "TINK_IMAGE_BASE_URL", "https://image.tinkerlog.dpdns.org"
).rstrip("/")

TZ = timezone(timedelta(hours=8))
W, H = 1200, 675

# 和博客现有封面同一套底色：墨蓝、米白、暖橙；墨蓝底在浅色页面里稳得住，
# 米白字和暖色点缀在深色页面里又不会发灰。
INK_TOP = (21, 31, 46)
INK_BOTTOM = (12, 17, 26)
PAPER = (246, 240, 230)
ACCENT = (232, 139, 94)
ACCENT_SOFT = (244, 184, 112)
MUTED = (176, 188, 202)

BRAND = "TinkerLog / 折腾记录"

# 旧版 PS1 的纸感配色，默认封面照这套来，尽量和以前一模一样。
PAPER_BG = (244, 241, 234)
PAPER_SPINE = (36, 49, 60)
PAPER_TITLE = (30, 40, 47)
PAPER_BODY = (36, 49, 60)
PAPER_RULE = (185, 178, 164)
PAPER_ACCENT = (194, 100, 60)
PAPER_META = (110, 106, 96)
PAPER_BRAND = "Tinker Log / 折腾记录"

NO_LINE_START = set("，。、；：？！）】》」』”’…,.:;?!)]}%")
NO_LINE_END = set("（【《「『“‘([{")


# ---------------------------------------------------------------------------
# 字体与文字排版
# ---------------------------------------------------------------------------


def find_font() -> tuple[Path, bool]:
    """返回 (字体文件, 是否可变字体)。可用 TINK_FONT 指定。"""
    candidates = [
        os.environ.get("TINK_FONT", ""),
        r"C:\Windows\Fonts\NotoSansSC-VF.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    ]
    for raw in candidates:
        if raw and Path(raw).is_file():
            p = Path(raw)
            return p, "NotoSansSC-VF" in p.name or "Variable" in p.name
    raise SystemExit("找不到中文字体，请设置环境变量 TINK_FONT 指向一个 .ttf/.ttc/.otf 字体")


FONT_PATH, FONT_VARIABLE = find_font()
FONT_CACHE: dict[tuple[int, int], ImageFont.FreeTypeFont] = {}


def get_font(size: int, weight: int = 600) -> ImageFont.FreeTypeFont:
    key = (size, weight)
    if key not in FONT_CACHE:
        font = ImageFont.truetype(str(FONT_PATH), size)
        if FONT_VARIABLE:
            font.set_variation_by_axes([max(100, min(900, weight))])
        FONT_CACHE[key] = font
    return FONT_CACHE[key]


PAPER_FONT_BOLD = Path(r"C:\Windows\Fonts\msyhbd.ttc")
PAPER_FONT_REGULAR = Path(r"C:\Windows\Fonts\msyh.ttc")
PAPER_FONT_CACHE: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def get_paper_font(size: int, bold: bool) -> ImageFont.FreeTypeFont:
    """旧封面用的是微软雅黑粗体/常规体；这台机器没有就退回 Noto。"""
    key = (size, bold)
    if key not in PAPER_FONT_CACHE:
        path = PAPER_FONT_BOLD if bold else PAPER_FONT_REGULAR
        if path.is_file():
            font = ImageFont.truetype(str(path), size)
        else:
            font = get_font(size, 700 if bold else 400)
        PAPER_FONT_CACHE[key] = font
    return PAPER_FONT_CACHE[key]


def text_width(text: str, font: ImageFont.FreeTypeFont) -> float:
    return font.getlength(text)


def draw_top(draw: ImageDraw.ImageDraw, x: float, y: float, text: str, font, fill) -> float:
    """按字形实际顶部对齐绘制，返回字形高度。"""
    bbox = draw.textbbox((0, 0), text, font=font)
    draw.text((x - bbox[0], y - bbox[1]), text, font=font, fill=fill)
    return bbox[3] - bbox[1]


def tracked_width(text: str, font, tracking: float) -> float:
    return sum(text_width(ch, font) for ch in text) + tracking * max(0, len(text) - 1)


def draw_tracked(draw, x: float, y: float, text: str, font, fill, tracking: float) -> None:
    # 同一个 baseline，别按每个字自己的 bbox 顶对齐，不然 i / g 会上下跳。
    baseline_y = y - draw.textbbox((0, 0), "T国", font=font)[1]
    for ch in text:
        bbox = draw.textbbox((0, 0), ch, font=font)
        draw.text((x - bbox[0], baseline_y), ch, font=font, fill=fill)
        x += text_width(ch, font) + tracking


def tokenize_title(text: str) -> list[str]:
    """有 jieba 就按词切，中文标题不会把“反馈”“脚本”这类词拆到两行；
    没装时退回逐字切，英文单词和数字仍然保持完整。
    """
    text = re.sub(r"\s+", " ", text.strip())
    if jieba is not None:
        words: list[str] = []
        for word in jieba.cut(text, cut_all=False, HMM=False):
            if not word:
                continue
            for part in re.split(r"(\s+)", word):
                if part:
                    words.append(" " if part.isspace() else part)
        return _merge_short_words(words)
    return re.findall(r"[A-Za-z0-9][A-Za-z0-9._+#'/-]*| +|.", text)


def _is_cjk_word(word: str) -> bool:
    return bool(word) and all("\u4e00" <= ch <= "\u9fff" for ch in word)


def _merge_short_words(words: list[str]) -> list[str]:
    """jieba 对网络词、否定词的切分有时过碎（白/嫖、不/绑/卡）。

    把连续的单字 CJK 片段合成一个不可拆的词块；常见的介词/否定词跟后一个词
    也绑在一起，避免出现“把 / 博客”这种开头短、下一行长的断行。
    """
    prefix = set("不没无别把被让给对向往从到用在于和与及或而但就都也更最很太才只又再还却可会能要想去来")
    out: list[str] = []
    i = 0
    while i < len(words):
        w = words[i]
        if len(w) == 1 and _is_cjk_word(w) and w in prefix and i + 1 < len(words):
            nxt = words[i + 1]
            if len(nxt) == 1 and _is_cjk_word(nxt):
                pass  # 后面是一串单字，交给下面的 run 分支整体合并
            else:
                if nxt.isspace() or nxt in NO_LINE_START or nxt in NO_LINE_END:
                    out.append(w)
                    i += 1
                    continue
                out.append(w + nxt)
                i += 2
                continue
        if len(w) == 1 and _is_cjk_word(w):
            j = i
            while j < len(words) and len(words[j]) == 1 and _is_cjk_word(words[j]):
                j += 1
            run = words[i:j]
            if len(run) <= 4:
                chunk = "".join(run)
                if len(chunk) == 1 and j == len(words) and out and _is_cjk_word(out[-1][-1]):
                    out[-1] += chunk
                else:
                    out.append(chunk)
            else:
                out.extend("".join(run[k : k + 2]) for k in range(0, len(run), 2))
            i = j
            continue
        out.append(w)
        i += 1
    return out


def wrap_title(text: str, font, max_width: float) -> list[str]:
    tokens = tokenize_title(text)
    wrapped = _greedy_wrap(tokens, font, max_width)
    if len(wrapped) <= 1:
        return wrapped

    # 先保证不超宽、行数最少；再把每行可用宽度收窄到“刚好还是这么多行”，
    # 让各行长短尽量接近，避免出现第一行塞满、第二行只剩两三个字的尴尬断行。
    target_lines = len(wrapped)
    longest_token = max((text_width(t, font) for t in tokens if not t.isspace()), default=0)
    lo, hi = longest_token, max_width
    for _ in range(24):
        mid = (lo + hi) / 2
        trial = _greedy_wrap(tokens, font, mid)
        if len(trial) <= target_lines:
            hi = mid
        else:
            lo = mid
    balanced = _greedy_wrap(tokens, font, hi)
    return balanced if len(balanced) == target_lines else wrapped


def _greedy_wrap(tokens: list[str], font, max_width: float) -> list[str]:
    lines: list[str] = []
    cur: list[str] = []

    def flush() -> None:
        nonlocal cur
        line = "".join(cur).rstrip()
        carry: list[str] = []
        while line and line[-1] in NO_LINE_END:
            carry.insert(0, line[-1])
            line = line[:-1].rstrip()
        if line:
            lines.append(line)
        cur = carry

    for token in tokens:
        if token.isspace():
            if cur and cur[-1] != " ":
                cur.append(" ")
            continue
        candidate = "".join(cur) + token
        if cur and text_width(candidate.rstrip(), font) > max_width:
            if token in NO_LINE_START:
                cur.append(token)
                continue
            flush()
        if not cur and token == " ":
            continue
        cur.append(token)
    if cur:
        lines.append("".join(cur).rstrip())
    return [line for line in lines if line]


def fit_title(title: str, draw: ImageDraw.ImageDraw) -> tuple[ImageFont.FreeTypeFont, list[str], int, int]:
    """选能放进标题区的最大字号；返回字体、行、行高、整块高度。"""
    max_height = 374
    for size in range(98, 37, -2):
        font = get_font(size, 900)
        lines = wrap_title(title, font, 880)
        line_height = round(size * 1.2)
        ref = draw.textbbox((0, 0), "国Ag", font=font)
        glyph_h = ref[3] - ref[1]
        block_h = line_height * (len(lines) - 1) + glyph_h
        if block_h <= max_height:
            return font, lines, line_height, block_h
    # 极长标题的最后兜底：缩到最小字号，宁可多一行也别溢出页脚。
    font = get_font(36, 900)
    lines = wrap_title(title, font, 880)
    line_height = round(36 * 1.2)
    ref = draw.textbbox((0, 0), "国Ag", font=font)
    return font, lines, line_height, line_height * (len(lines) - 1) + (ref[3] - ref[1])


# ---------------------------------------------------------------------------
# 封面绘制
# ---------------------------------------------------------------------------


def vertical_gradient(top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    strip = Image.new("RGB", (1, H))
    px = strip.load()
    for y in range(H):
        t = y / (H - 1)
        px[0, y] = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom))
    return strip.resize((W, H), Image.Resampling.BICUBIC)


def add_soft_glow(base: Image.Image, box: tuple[int, int, int, int], color, blur: float) -> Image.Image:
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse(box, fill=color)
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(base, layer)


def fit_paper_title(title: str) -> tuple[ImageFont.FreeTypeFont, list[str], int, int]:
    """旧版封面是 88px 起、最多三行、不够就缩字号；这里沿用同一套尺度。"""
    for size in range(88, 41, -6):
        font = get_paper_font(size, True)
        lines = wrap_title(title, font, 1000)
        line_height = round(size * 1.32)
        if len(lines) <= 3:
            return font, lines, line_height, line_height * len(lines)
    # 极长标题兜底：再缩一点，宁可多一行也不叠到页脚。
    size = 36
    font = get_paper_font(size, True)
    lines = wrap_title(title, font, 1000)
    line_height = round(size * 1.32)
    return font, lines, line_height, line_height * len(lines)


def make_cover_paper(title: str, label: str, date_text: str, out_path: Path) -> Path:
    """复刻旧版 new-post.ps1 的纸感封面：纸底、深竖条、大标题、赭色线、标签和日期。"""
    img = Image.new("RGB", (W, H), PAPER_BG)
    draw = ImageDraw.Draw(img)

    # 左侧深竖条
    draw.rectangle((0, 0, 15, H - 1), fill=PAPER_SPINE)

    # 顶部小标题（逐字加字距）和细线
    kicker_font = get_paper_font(24, True)
    draw_tracked(draw, 96, 80, PAPER_BRAND, kicker_font, PAPER_BODY, 3.0)
    draw.line((96, 128, 292, 128), fill=PAPER_RULE, width=2)

    # 标题：大字号粗体，深色；位置按旧版的 GDI 行盒偏移对齐
    font, lines, line_height, block_h = fit_paper_title(title)
    old_top = ((H - 40) - block_h) / 2
    visible_top = int(old_top + 16)
    for i, line in enumerate(lines):
        draw_top(draw, 112, visible_top + i * line_height, line, font, PAPER_TITLE)

    # 标题下方赭色强调线
    accent_y = int(old_top + block_h + 8) - 2
    draw.rectangle((96, accent_y, 168, accent_y + 3), fill=PAPER_ACCENT)

    # 底部：橙色小方块 + 标签；日期右对齐
    meta_font = get_paper_font(21, False)
    draw.rectangle((96, 596, 105, 605), fill=PAPER_ACCENT)
    draw_top(draw, 118, 594, label[:32], meta_font, PAPER_META)
    date_right = W - 96 - text_width(date_text, meta_font)
    draw_top(draw, date_right, 594, date_text, meta_font, PAPER_META)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "JPEG", quality=92, optimize=True, progressive=True, subsampling=0)
    return out_path


def make_cover_ink(title: str, label: str, date_text: str, out_path: Path) -> Path:
    """1200×675 的 TinkerLog 封面：墨蓝底、米白标题、暖橙点缀、细线年轮。"""
    img = vertical_gradient(INK_TOP, INK_BOTTOM).convert("RGBA")

    # 左上偏冷、右下偏暖的柔光：浅色主题的蓝和深色主题的金都在里面，但都很克制。
    img = add_soft_glow(img, (-430, -360, 520, 560), (54, 94, 152, 96), 190)
    img = add_soft_glow(img, (610, 70, 1450, 900), (185, 100, 54, 86), 210)
    img = add_soft_glow(img, (-260, 430, 620, 1040), (75, 61, 103, 48), 190)

    # 右侧年轮：低透明度，标题短的时候能看见，标题长的时候也不抢字。
    deco = Image.new("RGBA", img.size, (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    cx, cy = 1022, 350
    for i, radius in enumerate((106, 170, 234, 298, 362, 426)):
        alpha = 44 - i * 6
        color = (ACCENT_SOFT[0], ACCENT_SOFT[1], ACCENT_SOFT[2], max(10, alpha))
        dd.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=color, width=1)
    dd.ellipse((cx - 58, cy - 58, cx + 58, cy + 58), fill=(232, 139, 94, 26))
    dd.ellipse((cx - 58, cy - 58, cx + 58, cy + 58), outline=(244, 184, 112, 60), width=1)
    img = Image.alpha_composite(img, deco)

    draw = ImageDraw.Draw(img)

    # 最左边一条细书脊，和旧封面的左侧竖条呼应。
    spine = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(spine)
    for y in range(H):
        t = y / (H - 1)
        c = tuple(round(a + (b - a) * t) for a, b in zip(ACCENT_SOFT, ACCENT))
        sd.line((0, y, 9, y), fill=(*c, 235))
    img = Image.alpha_composite(img, spine)
    draw = ImageDraw.Draw(img)

    # 顶部品牌
    x0 = 88
    header_y = 72
    header_font = get_font(24, 650)
    draw_tracked(draw, x0, header_y, BRAND, header_font, PAPER, 2.2)
    rule_y = 128
    draw.line((x0, rule_y, x0 + 230, rule_y), fill=(*PAPER, 70), width=1)
    draw.ellipse((x0 + 242 - 3, rule_y - 3, x0 + 242 + 3, rule_y + 3), fill=(*ACCENT, 235))

    # 标题：自动选字号和换行，整块在页眉与页脚之间垂直居中。
    font, lines, line_height, block_h = fit_title(title, draw)
    area_top, area_bottom = 170, 542
    top = area_top + max(0, (area_bottom - area_top - block_h) // 2)
    y = top
    for line in lines:
        draw_top(draw, x0, y, line, font, PAPER)
        y += line_height
    underline_y = top + block_h + 28
    draw.rounded_rectangle((x0, underline_y, x0 + 66, underline_y + 6), radius=3, fill=(*ACCENT, 255))
    draw.ellipse((x0 + 80 - 3, underline_y + 3 - 3, x0 + 80 + 3, underline_y + 3 + 3), fill=(*ACCENT_SOFT, 230))

    # 底部：标签 + 日期
    foot_y = 596
    draw.rounded_rectangle((x0, foot_y + 7, x0 + 8, foot_y + 15), radius=2, fill=(*ACCENT, 255))
    foot_font = get_font(23, 500)
    draw_tracked(draw, x0 + 20, foot_y, label[:36], foot_font, MUTED, 0.6)
    date_font = get_font(23, 500)
    draw_tracked_right(draw, W - x0, foot_y, date_text, date_font, MUTED, 1.1)

    # 极轻的纸感颗粒，压一压渐变色带；不改变整体明暗。
    noise = Image.effect_noise((W, H), 16).convert("L")
    grain = Image.merge(
        "RGBA",
        (
            noise,
            noise,
            noise,
            Image.new("L", (W, H), 8),
        ),
    )
    img = Image.alpha_composite(img, grain).convert("RGB")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    quality = 91
    while quality >= 80:
        img.save(out_path, "JPEG", quality=quality, optimize=True, progressive=True, subsampling=1)
        if out_path.stat().st_size <= 170_000:
            break
        quality -= 2
    return out_path


def make_cover(title: str, label: str, date_text: str, out_path: Path, style: str = "ink") -> Path:
    if style == "ink":
        return make_cover_ink(title, label, date_text, out_path)
    return make_cover_paper(title, label, date_text, out_path)


def make_cover_variants(original: Path) -> list[Path]:
    """首页用 srcset 加载 480/800/1200 宽的 WebP；原 JPG 保留给文章封面和 OG。"""
    outputs: list[Path] = []
    with Image.open(original) as image:
        source = image.convert("RGB")
        for width, quality in ((480, 82), (800, 84), (1200, 86)):
            height = round(source.height * width / source.width)
            out = original.with_name(f"{original.stem}-{width}.webp")
            source.resize((width, height), Image.Resampling.LANCZOS).save(
                out, "WEBP", quality=quality, method=6
            )
            outputs.append(out)
    return outputs


def draw_tracked_right(draw, right: float, y: float, text: str, font, fill, tracking: float) -> None:
    x = right - tracked_width(text, font, tracking)
    draw_tracked(draw, x, y, text, font, fill, tracking)


# ---------------------------------------------------------------------------
# 图床上传
# ---------------------------------------------------------------------------


def run_git(args: list[str], cwd: str | None = None) -> subprocess.CompletedProcess:
    env = os.environ.copy()
    env.setdefault("GIT_TERMINAL_PROMPT", "0")
    proc = subprocess.run(
        ["git", *args],
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"git {' '.join(args[:3])} 失败：{msg[-500:]}")
    return proc


def api_get(url: str, token: str | None = None, timeout: int = 20) -> tuple[int, bytes]:
    headers = {
        "User-Agent": "TinkerLog-new-post",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except HTTPError as exc:
        return exc.code, exc.read()
    except URLError as exc:
        raise RuntimeError(f"连不上 GitHub：{exc.reason}") from exc


def upload_with_api(files: list[tuple[Path, str]], message: str, repo: str, branch: str, token: str) -> None:
    for local, remote_path in files:
        payload = {
            "message": message,
            "content": base64.b64encode(local.read_bytes()).decode("ascii"),
            "branch": branch,
        }
        url = f"https://api.github.com/repos/{repo}/contents/{quote(remote_path)}"
        headers = {
            "User-Agent": "TinkerLog-new-post",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        req = Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="PUT")
        try:
            with urlopen(req, timeout=45) as resp:
                if resp.status not in (200, 201):
                    raise RuntimeError(f"GitHub API 返回 {resp.status}")
                status = resp.status
                body = resp.read()
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")
            raise RuntimeError(f"图床上传失败（{remote_path}，HTTP {exc.code}）：{detail[:300]}") from exc
        if status not in (200, 201):
            raise RuntimeError(f"图床上传返回异常：{remote_path} {status} {body[:200]!r}")


def upload_with_git(files: list[tuple[Path, str]], message: str, repo: str, branch: str) -> None:
    """推一张图到图床，不依赖 PAT；走本机现有的 SSH key。

    优先用旁边的本地克隆（TINK_IMAGE_DIR，默认 ../hugo-pic-bed）；没有才临时浅克隆。
    """
    git_url = os.environ.get("TINK_IMAGE_GIT_URL", f"git@github.com:{repo}.git")
    local_bed = Path(os.environ.get("TINK_IMAGE_DIR", str(ROOT.parent / "hugo-pic-bed")))
    if local_bed.is_dir() and (local_bed / ".git").exists():
        inside = run_git(["-C", str(local_bed), "rev-parse", "--is-inside-work-tree"])
        remote = run_git(["-C", str(local_bed), "remote", "get-url", "origin"])
        if inside.stdout.strip() == "true" and repo.lower() in remote.stdout.strip().lower():
            _push_from_checkout(local_bed, files, message, branch)
            return
    with tempfile.TemporaryDirectory(prefix="tink-pic-bed-", ignore_cleanup_errors=True) as tmp:
        run_git(["clone", "--depth", "1", "--branch", branch, "--single-branch", git_url, tmp])
        _push_from_checkout(Path(tmp), files, message, branch)


def _push_from_checkout(checkout: Path, files: list[tuple[Path, str]], message: str, branch: str) -> None:
    for _, remote_path in files:
        if (checkout / remote_path).exists():
            raise RuntimeError(f"图床里已经有同名封面：{remote_path}（换一分钟再生成）")
    status = run_git(["-C", str(checkout), "status", "--porcelain"])
    if not status.stdout.strip():
        # 本地是干净的才同步远端；同步失败不拦上传，最后 push 会给出真实的错误。
        pull = subprocess.run(
            ["git", "-C", str(checkout), "pull", "--ff-only", "origin", branch],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if pull.returncode != 0:
            print("提示：图床本地克隆没能 fast-forward，继续尝试直接推送。", file=sys.stderr)
    for local, remote_path in files:
        dest = checkout / remote_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(local, dest)
    run_git(["-C", str(checkout), "add", "--", *[remote_path for _, remote_path in files]])
    run_git(["-C", str(checkout), "commit", "-m", message])
    run_git(["-C", str(checkout), "push", "origin", branch])


def verify_image_in_repo(remote_path: str, repo: str, branch: str, expected_size: int, token: str | None) -> None:
    """通过 GitHub API 确认文件已经进仓，且大小和本地一致。

    不在上传后立刻请求公开域名：Worker 会把上游的 404 也缓存掉，
    上线后的首次公开访问留给需要的人，由 --verify-url 延迟后再做。
    """
    url = f"https://api.github.com/repos/{repo}/contents/{quote(remote_path)}?ref={quote(branch)}"
    last = ""
    for _ in range(10):
        status, body = api_get(url, token)
        last = f"HTTP {status}"
        if status == 200:
            try:
                meta = json.loads(body)
            except json.JSONDecodeError:
                meta = {}
            if int(meta.get("size", -1)) == expected_size:
                return
            last = f"文件大小 {meta.get('size')}，期望 {expected_size}"
        time.sleep(1.5)
    raise RuntimeError(f"图床文件校验失败：{last}")


def verify_public_url(base_url: str, remote_path: str, expected_size: int, timeout: float, delay: float) -> None:
    """谨慎的线上检查：先等一会儿，再用独一无二的 query 访问，避免把 404 留给正式地址。"""
    if delay > 0:
        time.sleep(delay)
    deadline = time.monotonic() + timeout
    url = f"{base_url}/{quote(remote_path)}"
    last = ""
    attempt = 0
    while time.monotonic() < deadline:
        attempt += 1
        probe = f"{url}?probe={int(time.time() * 1000)}-{attempt}"
        try:
            status, body = api_get(probe)
            last = f"HTTP {status}，{len(body)} 字节"
            if status == 200 and len(body) == expected_size:
                return
        except RuntimeError as exc:
            last = str(exc)
        time.sleep(2)
    raise RuntimeError(f"线上地址校验失败：{last}（{url}）")


# ---------------------------------------------------------------------------
# 文章生成
# ---------------------------------------------------------------------------


def slugify(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    slug = re.sub(r"-{2,}", "-", slug)
    return slug[:80].strip("-")


def folder_name(title: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", title)
    name = re.sub(r"\s+", " ", name).strip().rstrip(".")
    return name[:90].strip() or "untitled"


def parse_tags(raw: str) -> list[str]:
    seen: set[str] = set()
    tags: list[str] = []
    for item in re.split(r"[,，、;；]+", raw or ""):
        tag = re.sub(r"\s+", " ", item).strip()
        if tag and tag not in seen:
            seen.add(tag)
            tags.append(tag)
    return tags


def yaml_string(value: str) -> str:
    """JSON 字符串就是合法的 YAML 双引号标量，还能避开冒号、#、引号这些坑。"""
    return json.dumps(value, ensure_ascii=False)


def build_front_matter(
    title: str,
    description: str,
    date: datetime,
    draft: bool,
    tags: list[str],
    cover: str,
    slug: str,
) -> str:
    lines = ["---", f"title: {yaml_string(title)}"]
    if description.strip():
        lines.append(f"description: {yaml_string(description.strip())}")
    lines.append(f"date: {date.isoformat(timespec='seconds')}")
    lines.append(f"draft: {'true' if draft else 'false'}")
    if tags:
        lines.append("tags:")
        lines.extend(f"    - {yaml_string(tag)}" for tag in tags)
    lines.append(f"cover: {yaml_string(cover)}")
    lines.append(f"slug: {yaml_string(slug)}")
    lines.append("---")
    return "\n".join(lines) + "\n\n"


def parse_date(raw: str | None) -> datetime:
    if not raw:
        return datetime.now(TZ).replace(microsecond=0)
    text = raw.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(text, fmt)
            return dt.replace(tzinfo=TZ)
        except ValueError:
            continue
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt.replace(tzinfo=TZ) if dt.tzinfo is None else dt.astimezone(TZ)
    except ValueError as exc:
        raise SystemExit(f"看不懂日期：{raw}（示例：2027-01-01 或 2027-01-01 08:30）") from exc


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="生成 Hugo 文章（YAML front matter + 封面），并把封面推到图床。默认封面是墨蓝底、米白大字、暖橙年轮的版本。",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "双击根目录的 new-post.bat 会进入交互模式（问标题和标签，生成后打开编辑器）。\n"
            "例子：\n"
            "  py tools/new-post.py --title \"把博客封面换成脚本生成\" --slug script-cover "
            "--tags \"Hugo,封面,折腾\"\n"
            "  py tools/new-post.py --title \"标题\" --dry-run --cover-out preview.jpg\n"
            "  py tools/new-post.py --title \"标题\" --style paper\n"
            "  py tools/new-post.py --title \"已经写完的文章\" --slug done --publish\n\n"
            "上传：默认推到旁边的本地图床克隆 ../hugo-pic-bed（git + SSH）；\n"
            "设了 GITHUB_TOKEN 则走 GitHub Contents API，可用 --api 强制方式。\n"
        ),
    )
    p.add_argument("--title", help="文章标题；不带参数或加 --interactive 时会提问")
    p.add_argument("-i", "--interactive", action="store_true", help="像旧版 new-post.ps1 一样，提示输入标题/标签，生成后打开编辑器")
    p.add_argument("--style", choices=("paper", "ink"), default="ink", help="封面样式：ink=墨蓝米白版（默认），paper=旧版纸感")
    p.add_argument("--slug", help="URL 里的英文 slug；不写就尽量从标题提取，提不出用日期")
    p.add_argument("--description", "--desc", dest="description", default="", help="文章摘要，可空")
    p.add_argument("--tags", default="", help="标签，用逗号分隔，例如：Hugo,折腾,封面")
    p.add_argument("--date", help="发布时间，如 2027-01-01 或 2027-01-01 08:30；默认现在")
    p.add_argument("--folder", help="content/posts 下的文件夹名；默认等于标题")
    p.add_argument("--publish", action="store_true", help="直接写成 draft: false（默认是草稿）")
    p.add_argument("--force", action="store_true", help="同名文章已存在时直接覆盖")
    p.add_argument("--no-open", action="store_true", help="交互模式下生成后不自动打开编辑器")
    p.add_argument("--dry-run", action="store_true", help="只生成封面，不上传也不写文章")
    p.add_argument("--cover-out", help="本地封面保存到哪里（不写则临时生成，文章写完后删除）")
    p.add_argument("--out-dir", help="文章输出根目录（默认 content/posts），测试时用")
    p.add_argument("--image-repo", default=DEFAULT_IMAGE_REPO, help="图床仓库 owner/repo")
    p.add_argument("--image-branch", default=DEFAULT_IMAGE_BRANCH, help="图床分支")
    p.add_argument("--image-base-url", default=DEFAULT_IMAGE_BASE, help="图片服务域名，不带结尾斜杠")
    p.add_argument("--api", choices=("auto", "git", "token"), default="auto", help="上传方式，默认自动")
    p.add_argument("--no-verify", action="store_true", help="只上传，不校验线上地址（不推荐）")
    p.add_argument("--verify-delay", type=float, default=45.0, help="上传后等几秒再访问公开域名（默认 45）")
    p.add_argument("--verify-timeout", type=float, default=90.0, help="线上地址校验最长等几秒（默认 90）")
    return p


def ask(prompt: str, default: str = "") -> str:
    try:
        answer = input(f"{prompt}：").strip()
    except EOFError:
        return default
    return answer or default


def open_editor(path: Path) -> None:
    code = shutil.which("code")
    try:
        if code:
            subprocess.Popen(f'"{code}" "{path}"', shell=True)
        else:
            subprocess.Popen(["notepad.exe", str(path)])
    except OSError as exc:
        print(f"没能自动打开编辑器：{exc}")


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    interactive = args.interactive or (args.title is None and sys.stdin.isatty())
    if args.title is None and not interactive:
        parser.error("缺 --title；想一步步输入就用 --interactive，或者双击 new-post.bat")

    if interactive:
        print("\n=== 新建文章 ===")
        raw_title = args.title or ask("标题")
        if not raw_title.strip():
            print("标题为空，退出。")
            return 1
        raw_tags = args.tags or ask("标签（逗号分隔，回车默认 折腾）", "折腾")
    else:
        raw_title = args.title or ""
        raw_tags = args.tags

    title = re.sub(r"\s+", " ", raw_title).strip()
    if not title:
        raise SystemExit("标题不能为空")
    tags = parse_tags(raw_tags) or (["折腾"] if interactive else [])
    label = tags[0] if tags else "折腾"
    dt = parse_date(args.date)

    slug = (args.slug or "").strip().strip("/")
    if not slug:
        slug = slugify(title) or f"post-{dt:%Y%m%d-%H%M}"
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", slug).strip("-").lower()
    if not slug:
        slug = f"post-{dt:%Y%m%d-%H%M}"

    folder = args.folder or folder_name(title)
    posts_dir = Path(args.out_dir) if args.out_dir else POSTS_DIR
    post_dir = posts_dir / folder
    post_file = post_dir / "index.md"

    if not args.dry_run and post_file.exists():
        if interactive and not args.force:
            answer = ask(f"同名文章已存在：{post_file}\n继续覆盖（已有正文会被替换）？(y/N)")
            if answer.lower() not in ("y", "yes"):
                print("已取消。")
                return 0
        elif not args.force:
            raise SystemExit(f"文章已经存在，不覆盖：{post_file}（要覆盖加 --force）")

    stamp = dt.strftime("%Y-%m-%d-%H%M")
    remote_path = f"{dt:%Y/%m}/{stamp}-cover.jpg"
    cover_url = f"{args.image_base_url.rstrip('/')}/{remote_path}"

    preview_root = ROOT / "tools" / ".previews"
    preview_root.mkdir(parents=True, exist_ok=True)
    tmp = None if args.cover_out else tempfile.mkdtemp(prefix="run-", dir=preview_root)
    try:
        local_cover = Path(args.cover_out) if args.cover_out else Path(tmp) / f"{stamp}-cover.jpg"
        local_cover = local_cover.resolve()
        make_cover(title, label, dt.strftime("%Y.%m.%d"), local_cover, args.style)
        variants = make_cover_variants(local_cover)
        upload_files = [(local_cover, remote_path)] + [
            (variant, f"{dt:%Y/%m}/{variant.name}") for variant in variants
        ]
        size = local_cover.stat().st_size
        print(f"封面已生成：{local_cover}（{size / 1024:.1f} KB，另附 3 个 WebP 缩略图）")

        if args.dry_run:
            print("dry-run：没有上传，也没有写文章。")
            return 0

        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
        mode = args.api
        if mode == "auto":
            mode = "token" if token else "git"
        message = f"cover: {title}"
        try:
            if mode == "token":
                if not token:
                    raise RuntimeError("用了 --api token，但没有设置 GITHUB_TOKEN")
                upload_with_api(upload_files, message, args.image_repo, args.image_branch, token)
            else:
                print("正在通过 git 推送封面到图床…")
                upload_with_git(upload_files, message, args.image_repo, args.image_branch)
        except RuntimeError as exc:
            raise SystemExit(f"[上传失败] {exc}") from exc
        print(f"已上传：{cover_url}")

        try:
            for index, (local_file, remote_file) in enumerate(upload_files):
                verify_image_in_repo(
                    remote_file, args.image_repo, args.image_branch, local_file.stat().st_size, token
                )
            print("已确认原图和 3 个 WebP 缩略图都进入图床仓库，大小一致。")
            if not args.no_verify:
                if args.verify_delay > 0:
                    print(f"等 {args.verify_delay:g} 秒让 CDN 跟上，再校验公开域名…")
                for index, (local_file, remote_file) in enumerate(upload_files):
                    verify_public_url(
                        args.image_base_url.rstrip("/"),
                        remote_file,
                        local_file.stat().st_size,
                        args.verify_timeout,
                        args.verify_delay if index == 0 else 0,
                    )
                print("原图和缩略图的线上地址都可访问，大小一致。")
        except RuntimeError as exc:
            raise SystemExit(
                f"[校验失败] {exc}\n图片已推到仓库，但文章没有写入，避免写进失效封面。"
            ) from exc

        post_dir.mkdir(parents=True, exist_ok=True)
        front_matter = build_front_matter(
            title=title,
            description=args.description,
            date=dt,
            draft=not args.publish,
            tags=tags,
            cover=cover_url,
            slug=slug,
        )
        post_file.write_text(front_matter, encoding="utf-8", newline="\n")
        print(f"文章已生成：{post_file}")
        print("状态：" + ("已发布" if args.publish else "草稿（写完把 draft 改为 false）"))
        if interactive:
            print("\n可以开始写了。写完记得跑 上传.bat。")
            if not args.no_open:
                open_editor(post_file)
        return 0
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("\n取消", file=sys.stderr)
        raise SystemExit(130)
