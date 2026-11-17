# tools/build_font.py — 把站酷快乐体（ZCOOL KuaiLe, OFL）裁成只含项目用字的 woff2
# 用法：python tools/build_font.py
# 说明：原字体 1.5 MB，全量加载太重；按钮文案是中文 + 数字，按实际用字裁剪后约 100 KB。
#       字表来自 prototype/ 下的 html / js / css 源码，改了文案需要重新跑一次。
import re
import sys
import urllib.request
from pathlib import Path

try:
    from fontTools import subset
except ImportError:
    sys.exit("缺少 fonttools，请先运行：pip install fonttools brotli")

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "prototype"
OUT = SRC_DIR / "assets" / "fonts" / "ZCOOLKuaiLe-subset.woff2"
CACHE = Path(__file__).resolve().parent / "_cache"
URL = "https://fonts.gstatic.com/s/zcoolkuaile/v22/tssqApdaRQokwFjFJjvM6h2Wpg.ttf"

# 兜底字符：ASCII 可见字符 + 中文标点 + 常用符号，避免动态数字/符号缺字
EXTRA = (
    "".join(chr(c) for c in range(0x20, 0x7F))
    + "，。、：；？！“”‘’（）《》【】—…·×÷±¥￥%‰°"
    + "①②③④⑤⑥⑦⑧⑨⑩"
)


def collect_chars():
    chars = set(EXTRA)
    for p in sorted(SRC_DIR.glob("*")):
        if p.suffix not in {".html", ".js", ".css"}:
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        chars.update(ch for ch in text if ch.isprintable())
    return "".join(sorted(chars))


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    src = CACHE / "ZCOOLKuaiLe.ttf"
    if not src.exists():
        print(f"下载 {URL}")
        urllib.request.urlretrieve(URL, src)
    print(f"源字体：{src}（{src.stat().st_size / 1024:.0f} KB）")

    text = collect_chars()
    print(f"用字：{len(text)} 个")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    args = [
        str(src),
        f"--text={text}",
        "--flavor=woff2",
        f"--output-file={OUT}",
        "--layout-features=*",
        "--no-hinting",
        "--desubroutinize",
    ]
    subset.main(args)
    print(f"输出：{OUT}（{OUT.stat().st_size / 1024:.0f} KB）")


if __name__ == "__main__":
    main()
