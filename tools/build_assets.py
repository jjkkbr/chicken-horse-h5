# -*- coding: utf-8 -*-
"""把官方素材压缩成 H5 可用资源：
- 角色逐帧 PNG → 每个动作一张横向雪碧图（WebP），并输出 manifest.json
- KV / Logo / 关卡背景 / 换皮立绘 → 压缩 WebP
运行：python build_assets.py
"""
import glob
import json
import os

from PIL import Image

SRC = r"D:\10.21\AI比赛《超级鸡马》H5 活动素材"
OUT = os.path.join(os.path.dirname(__file__), "..", "prototype", "assets")
CHAR_H = 120          # 雪碧图单帧高度（px）
MAX_FRAMES = 12       # 单个动作最多保留帧数（均匀抽帧）

# 角色 id → (目录, 中文名, {动作: 文件前缀})
CHARS = {
    "chicken": ("小鸡", "小鸡", {"idle": "Chicken_Idle", "run": "Chicken_Run", "jump": "Chicken_JumpGoingUp",
                                "win": "Chicken_Victory", "die": "Chicken_DeathShock"}),
    "horse": ("小马", "小马", {"idle": "Horse_Idle", "run": "Horse_Run", "jump": "Horse_JumpingUp",
                             "win": "Horse_Victory", "die": "Horse_DeadShock"}),
    "sheep": ("小羊", "小羊", {"idle": "Sheep_Idle", "run": "Sheep_Run", "jump": "SheepGoingUp",
                             "win": "Sheep_Victory", "die": "Sheep_Death_Shock"}),
    "bunny": ("兔子", "兔子", {"idle": "Bunny_Idle", "run": "Bunny_Run", "jump": "Bunny_JumpGoingUp",
                             "win": "Bunny_Victory", "die": "Bunny_DeathShock"}),
    "raccoon": ("浣熊", "浣熊", {"idle": "Raccoon_Idle", "run": "Raccoon_run", "jump": "Raccoon_JumpUp",
                               "win": "Raccoon_Victory", "die": "Raccoon_DeadShock"}),
    "elephant": ("小象", "小象", {"idle": "Elephant_Idle", "run": "Elephant_Run", "jump": "Elephant_GoingUp",
                                "win": "Elephant_Victory", "die": "Elephant_Death_Shock"}),
    "hippo": ("河马", "河马", {"idle": "Hippo_Idle", "run": "Hippo_Run", "jump": "Hippo_JumpGoingUp",
                             "win": "Hippo_Victory", "die": "Hippo_DeathShock"}),
    "snake": ("蛇", "蛇", {"idle": "Snake_Idle", "run": "Snake_Run", "jump": "Snake_JumpGoingUp",
                         "win": "Snake_Victory", "die": "Snake_DeathShock"}),
}
FPS = {"idle": 8, "run": 14, "jump": 10, "win": 12, "die": 12}


def frames_for(folder, prefix):
    files = sorted(glob.glob(os.path.join(SRC, "小动物立绘", folder, f"Copy of {prefix}.*.png")))
    if not files:
        raise FileNotFoundError(f"{folder}/{prefix}")
    if len(files) > MAX_FRAMES:
        step = len(files) / MAX_FRAMES
        files = [files[int(i * step)] for i in range(MAX_FRAMES)]
    return files


def build_chars(manifest):
    os.makedirs(os.path.join(OUT, "chars"), exist_ok=True)
    for cid, (folder, name, anims) in CHARS.items():
        files = {a: frames_for(folder, pre) for a, pre in anims.items()}
        imgs = {a: [Image.open(f).convert("RGBA") for f in fs] for a, fs in files.items()}
        size = imgs["idle"][0].size
        # 所有帧画布对齐到同一尺寸，再求并集包围盒，保证脚底位置一致
        box = None
        for lst in imgs.values():
            for i, im in enumerate(lst):
                if im.size != size:
                    canvas = Image.new("RGBA", size)
                    canvas.paste(im, ((size[0] - im.size[0]) // 2, size[1] - im.size[1]))
                    lst[i] = im = canvas
                b = im.getbbox()
                if b:
                    box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
        bw, bh = box[2] - box[0], box[3] - box[1]
        fw = round(bw * CHAR_H / bh)
        entry = {"name": name, "w": fw, "h": CHAR_H, "anims": {}}
        # idle 首帧的实际身体宽度，用于游戏里碰撞盒
        ib = imgs["idle"][0].getbbox()
        entry["bodyW"] = round((ib[2] - ib[0]) * CHAR_H / bh)
        entry["bodyH"] = round((ib[3] - ib[1]) * CHAR_H / bh)
        for a, lst in imgs.items():
            sheet = Image.new("RGBA", (fw * len(lst), CHAR_H))
            for i, im in enumerate(lst):
                sheet.paste(im.crop(box).resize((fw, CHAR_H), Image.LANCZOS), (i * fw, 0))
            rel = f"chars/{cid}_{a}.webp"
            sheet.save(os.path.join(OUT, rel), "WEBP", quality=85, method=6)
            entry["anims"][a] = {"src": "assets/" + rel, "frames": len(lst), "fps": FPS[a]}
        manifest["chars"][cid] = entry
        print("char", cid, entry["w"], entry["h"], {a: v["frames"] for a, v in entry["anims"].items()})


def save_webp(src_rel, out_rel, width=None, quality=80):
    im = Image.open(os.path.join(SRC, src_rel))
    im = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
    if width and im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    path = os.path.join(OUT, out_rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, "WEBP", quality=quality, method=6)
    return "assets/" + out_rel.replace("\\", "/")


def build_misc(manifest):
    m = manifest
    m["kv"] = save_webp(r"原画宣传图\火山爆炸（派对版）\1200-1600无文案无logo.png", "img/kv.webp", 750, 78)
    m["poster"] = save_webp(r"原画宣传图\火山爆炸（派对版）\800-1000无文案无logo.jpg", "img/poster_bg.webp", 600, 80)
    m["logo"] = save_webp(r"logo\彩色.png", "img/logo.webp", 600, 90)
    m["bgs"] = {}
    for key, f in [("sky", "BlankLevelBackGrounds_0005_BlueSkyClouds.png"), ("farm", "BlankLevelBackGrounds_0001_Farm.png"),
                   ("sunset", "BlankLevelBackGrounds_0004_SunSet.png"), ("night", "BlankLevelBackGrounds_0000_StarryNight.png")]:
        m["bgs"][key] = save_webp(os.path.join("游戏背景", f), f"bg/{key}.webp", 1000, 75)
    m["skins"] = {}
    for key, f in [("redpanda", "Copy of RedPanda_Raccoon_Idle.001.png"), ("robot", "Copy of Robot_Monkey_Dance.000.png"),
                   ("zebra", "Copy of zebra_Horse_JumpingUp.000.png"), ("arara", "Copy of Arara_Chicken_JumpGoingUp.001.png"),
                   ("ram", "Copy of Ram_Sheep_Victory.000.png"), ("mammoth", "Copy of Mamooth_Elephant_Idle.000.png")]:
        im = Image.open(os.path.join(SRC, "小动物立绘", "动物替换皮肤", f)).convert("RGBA")
        im = im.crop(im.getbbox())
        im.thumbnail((240, 240), Image.LANCZOS)
        path = os.path.join(OUT, "skins", key + ".webp")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        im.save(path, "WEBP", quality=85, method=6)
        m["skins"][key] = f"assets/skins/{key}.webp"


if __name__ == "__main__":
    manifest = {"chars": {}}
    build_chars(manifest)
    build_misc(manifest)
    with open(os.path.join(OUT, "manifest.js"), "w", encoding="utf-8") as fp:
        # 以 JS 全局变量输出，file:// 直接打开也能加载
        fp.write("window.CHM_ASSETS = " + json.dumps(manifest, ensure_ascii=False, indent=1) + ";\n")
    total = sum(os.path.getsize(f) for f in glob.glob(os.path.join(OUT, "**", "*"), recursive=True) if os.path.isfile(f))
    print("total assets %.2f MB" % (total / 1024 / 1024))
