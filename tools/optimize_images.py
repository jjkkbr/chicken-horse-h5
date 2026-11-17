# tools/optimize_images.py — 把 assets/img 下的手工素材压成 WebP
# 用法：python tools/optimize_images.py
# 说明：精灵图（chars / props / bg / skins）由 build_assets.py 生成，不在这里处理。
#       转换成功后会删除原 PNG，原文件仍保留在 git 历史里。
import os
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("缺少 Pillow，请先运行：pip install pillow")

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "prototype" / "assets"

# (源文件, 输出文件, 最大宽, 最大高, 质量[, 是否裁白边[, 是否暖化白底]])
# 尺寸按页面实际展示尺寸 ×2（DPR2）留足余量，再大就是浪费流量。
TARGETS = [
    ("img/kv-new.png", "img/kv-new.webp", 1024, 1536, 80),        # 首页头图，满屏铺底
    ("img/haoyou-logo-lockup.png", "img/haoyou-logo-lockup.webp", 800, 800, 88),  # 页脚品牌，展示宽 300
    ("img/frame.png", "img/frame.webp", 256, 256, 90),            # 商店头像框
    ("img/prizes/jd50.png", "img/prizes/jd50.webp", 256, 256, 88),
    ("img/prizes/jd20.png", "img/prizes/jd20.webp", 256, 256, 88),
    ("img/prizes/figure.png", "img/prizes/figure.webp", 256, 256, 88),
    ("img/prizes/gamepad.png", "img/prizes/gamepad.webp", 256, 256, 88),
    ("img/prizes/popcorn.png", "img/prizes/popcorn.webp", 256, 256, 88),
    ("img/prizes/skin_zebra.png", "img/prizes/skin_zebra.webp", 256, 256, 88),
    ("img/prizes/cloud.png", "img/prizes/cloud.webp", 256, 256, 88),
    ("img/prizes/qb10.png", "img/prizes/qb10.webp", 256, 256, 88),
    # 排行榜奖励切图：原图留白很多，需要先按透明通道裁边
    ("img/prizes/phone.png", "img/prizes/phone.webp", 256, 256, 88, True),
    ("img/prizes/film_camera.png", "img/prizes/film_camera.webp", 256, 256, 88, True),
    ("img/prizes/none.png", "img/prizes/none.webp", 256, 256, 88, True),
    # 坑王榜奖励整块图：750 宽即 375 CSS 宽 @2x，不再缩放，只转格式
    # 这张图自带白底，卡面是米白 #FDF8EF，所以顺手把白底暖化成同一个色，图才不会像贴了个白方块
    ("img/rank-reward.png", "img/rank-reward.webp", 750, 830, 88, False, True),
    # 预约主 CTA：设计切图（含鸡头探头），@2x 293×243 对应 146×122 CSS，不缩放只转格式
    ("img/btn-cta-chicken.png", "img/btn-cta-chicken.webp", 293, 243, 90),
]


def kb(path):
    return os.path.getsize(path) / 1024


def trim_alpha(im, pad_ratio=0.04):
    """按透明通道裁掉四周空白，再补一点内边距，避免奖品在格子里显小。"""
    if "A" not in im.getbands():
        return im
    bbox = im.getchannel("A").getbbox()
    if not bbox:
        return im
    im = im.crop(bbox)
    pad = max(4, int(max(im.size) * pad_ratio))
    canvas = Image.new("RGBA", (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0))
    canvas.paste(im, (pad, pad))
    return canvas


def warm_whites(im, target=(253, 248, 239), lo=236, hi=252):
    """把「近白的中性像素」按亮度比例推向米白卡面色。

    用于自带白底的设计整块图（如坑王榜奖励）：卡面是米白时，图里的纯白会在图外
    露出一个白方块。只处理近中性色（三通道差 ≤ 8），彩色图形和浅灰阴影不动；
    用线性混色而不是减固定值，避免浅灰被染出偏色。
    """
    im = im.convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            m, M = min(r, g, b), max(r, g, b)
            if M - m > 8 or m < lo:
                continue
            k = min(1.0, (m - lo) / (hi - lo))
            px[x, y] = (
                round(r + (target[0] - r) * k),
                round(g + (target[1] - g) * k),
                round(b + (target[2] - b) * k),
                a,
            )
    return im


def optimize(src_rel, out_rel, max_w, max_h, quality, trim=False, warm=False):
    src, out = ASSETS / src_rel, ASSETS / out_rel
    if not src.exists():
        if out.exists():
            print(f"  跳过  {src_rel}（已优化，输出 {out_rel} 存在）")
            return 0, 0
        print(f"  缺失  {src_rel}")
        return 0, 0

    im = Image.open(src)
    im.load()
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
    if trim:
        im = trim_alpha(im)
    if warm:
        im = warm_whites(im)

    before = im.size
    # thumbnail 只缩小不放大，保持比例
    im.thumbnail((max_w, max_h), Image.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=quality, method=6)

    old_kb, new_kb = kb(src), kb(out)
    src.unlink()
    ratio = (1 - new_kb / old_kb) * 100 if old_kb else 0
    size_txt = f"{before[0]}×{before[1]} → {im.size[0]}×{im.size[1]}" if before != im.size else f"{before[0]}×{before[1]}"
    print(f"  {src_rel:<32} {old_kb:>7.1f} KB → {new_kb:>6.1f} KB  −{ratio:4.1f}%  {size_txt}")
    return old_kb, new_kb


def report_unused():
    """列出 assets/img 下没有被代码引用的文件，方便清理。"""
    sources = list((ROOT / "prototype").glob("*.js")) + list((ROOT / "prototype").glob("*.html")) + list((ROOT / "prototype").glob("*.css"))
    sources.append(ASSETS / "manifest.js")   # 精灵图 / 皮肤清单
    text = "".join(p.read_text(encoding="utf-8", errors="ignore") for p in sources if p.exists())
    unused = []
    for f in sorted((ASSETS / "img").rglob("*")):
        if f.is_file() and f.name not in text:
            unused.append(str(f.relative_to(ASSETS)).replace("\\", "/"))
    if unused:
        print("\n未被引用的图片（可考虑删除）：")
        for u in unused:
            print("  -", u)


def main():
    print("压缩 assets/img：")
    old_total = new_total = 0
    for t in TARGETS:
        o, n = optimize(*t)
        old_total += o
        new_total += n
    if old_total:
        print(f"\n合计 {old_total:,.0f} KB → {new_total:,.0f} KB，减少 {old_total - new_total:,.0f} KB（{(1 - new_total / old_total) * 100:.0f}%）")
    report_unused()


if __name__ == "__main__":
    main()
