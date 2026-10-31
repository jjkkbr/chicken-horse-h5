# -*- coding: utf-8 -*-
"""按比赛模板填写两份提交文档。
运行：python build_submission.py [内网原型地址]
模板：D:\\10.21\\《超级鸡马》H5 活动策划比赛_队伍名(2)\\《超级鸡马》H5 活动策划比赛_队伍名
输出：chicken-horse\\submission\\《超级鸡马》H5 活动策划比赛_队伍名\\（不改动原模板）
"""
import copy
import os
import sys

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Cm

TPL_DIR = r"D:\10.21\《超级鸡马》H5 活动策划比赛_队伍名(2)\《超级鸡马》H5 活动策划比赛_队伍名"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "..", "submission", "《超级鸡马》H5 活动策划比赛_队伍名")
PLAN = "1.《超级鸡马》H5活动策划_队伍名.docx"
LINK = "2.H5原型访问链接_队伍名.docx"
PROTO_URL = sys.argv[1] if len(sys.argv) > 1 else "http://192.168.5.162:8814/"

FONT = "宋体"
SIZE_TITLE = Pt(22)   # 二号
SIZE_BODY = Pt(12)    # 小四


def font(run, size=SIZE_BODY, bold=None):
    run.font.name = FONT
    rpr = run._element.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    for k in ("w:eastAsia", "w:ascii", "w:hAnsi", "w:cs"):
        rf.set(qn(k), FONT)
    run.font.size = size
    if bold is not None:
        run.bold = bold


def fmt(par, first_indent=False):
    pf = par.paragraph_format
    pf.line_spacing = 1.5
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    if first_indent:
        pf.first_line_indent = Pt(24)


def set_borders(table):
    """模板没有 Table Grid 样式，直接写单线边框。"""
    tblPr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{edge}")
        b.set(qn("w:val"), "single")
        b.set(qn("w:sz"), "4")
        b.set(qn("w:color"), "000000")
        borders.append(b)
    tblPr.append(borders)


def remove(par):
    par._element.getparent().remove(par._element)


class Writer:
    """在锚点段落之前依次插入内容。"""

    def __init__(self, doc, anchor):
        self.doc, self.anchor = doc, anchor

    def _new(self):
        return self.anchor.insert_paragraph_before("")

    def h1(self, text):
        par = self._new()
        fmt(par)
        par.paragraph_format.space_before = Pt(6)
        font(par.add_run(text), bold=True)

    def h2(self, text):
        par = self._new()
        fmt(par)
        font(par.add_run(text), bold=True)

    def p(self, text, lead=None):
        par = self._new()
        fmt(par, first_indent=True)
        if lead:
            font(par.add_run(lead), bold=True)
        font(par.add_run(text))

    def items(self, rows, numbered=False):
        for i, it in enumerate(rows, 1):
            lead, text = it if isinstance(it, tuple) else (None, it)
            par = self._new()
            fmt(par)
            par.paragraph_format.left_indent = Pt(24)
            par.paragraph_format.first_line_indent = Pt(-14 if not numbered else -18)
            font(par.add_run(f"{i}. " if numbered else "• "))
            if lead:
                font(par.add_run(lead), bold=True)
            font(par.add_run(text))

    def table(self, headers, rows, widths):
        t = self.doc.add_table(rows=1, cols=len(headers))
        set_borders(t)
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        for r_i, row in enumerate([headers] + rows):
            cells = t.rows[0].cells if r_i == 0 else t.add_row().cells
            for c_i, val in enumerate(row):
                cell = cells[c_i]
                cell.width = Cm(widths[c_i])
                for j, line in enumerate(str(val).split("\n")):
                    par = cell.paragraphs[0] if j == 0 else cell.add_paragraph()
                    par.paragraph_format.line_spacing = 1.25
                    font(par.add_run(line), size=Pt(10.5), bold=(r_i == 0))
                if r_i == 0:
                    shd = OxmlElement("w:shd")
                    shd.set(qn("w:val"), "clear")
                    shd.set(qn("w:fill"), "F2F2F2")
                    cell._tc.get_or_add_tcPr().append(shd)
        self.anchor._p.addprevious(t._tbl)
        spacer = self._new()
        fmt(spacer)


def find(doc, startswith):
    for par in doc.paragraphs:
        if par.text.strip().startswith(startswith):
            return par
    raise SystemExit("模板里找不到段落：" + startswith)


def next_par(par):
    el = par._p.getnext()
    from docx.text.paragraph import Paragraph
    return Paragraph(el, par._parent)


# ══════════════════════ 1. 策划方案 ══════════════════════
doc = Document(os.path.join(TPL_DIR, PLAN))

team = doc.tables[0]  # 模板自带的团队表，必须在插入新表之前取
title = doc.paragraphs[0]
for r in title.runs:
    font(r, size=SIZE_TITLE, bold=True)
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
remove(find(doc, "正文标题字体"))
remove(find(doc, "注意：可交互"))

# 一级标题统一格式
for key in ("第一部分", "第二部分", "第三部分"):
    par = find(doc, key)
    fmt(par)
    for r in par.runs:
        font(r, bold=True)

# ---------- 第一部分 ----------
hint1 = find(doc, "（正文需包含")
w = Writer(doc, next_par(hint1))
remove(hint1)

w.h1("一、活动主题")
w.p("《超级鸡马》给好友挖个坑：搭个坑，赌好友过不去。", lead="活动名称：")
w.p("提升《超级鸡马》在好游快爆的上线预约量（活动周期内新增预约数）。分享回流率、K 因子作为辅助指标。", lead="活动目标：")
w.p("上线前 14 天至上线当日（上线日期待定，下文记为 T 日，T 日后活动页切换为“下载领奖”状态）。", lead="活动周期：")
w.p("好游快爆 APP 安卓 / iOS 双端；APP 内为沉浸式页面，站外浏览器打开为非沉浸式并引导打开或下载快爆。", lead="投放平台：")
w.p("快爆派对、休闲游戏用户；喜欢和朋友整活互动的学生群体；被好友链接拉进来的站外新用户。", lead="目标用户：")
w.p("《超级鸡马》最核心的乐趣是“轮流放陷阱、互相坑，自己也得能过”。我们把这个机制直接做成活动：用户在 H5 里亲手给好友搭一个陷阱关卡，生成坑友链接发出去。好友被坑死会想晒惨状、想报仇，通关了会想反坑回去。分享不是任务，而是玩法的最后一步；预约也不是硬拉，而是“复仇道具”。", lead="主题阐述：")

w.h1("二、核心玩法")
w.h2("2.1 搭坑（出题人）")
w.items([
    ("选角色：", "8 只官方动物（小鸡、小马、小羊、兔子、浣熊、小象、河马、蛇），播放官方逐帧待机动画。"),
    ("抽道具盒：", "从陷阱池随机抽 3 个陷阱：锯片、弩箭、弹簧、木板、蜂蜜。预约用户多 1 个陷阱位，并获得专属陷阱【炸弹】。每局可重抽 1 次。"),
    ("放陷阱：", "在固定底图关卡的网格上点击放置，点已放的陷阱可收回；起点和终点附近不能放，保证关卡公平。"),
    ("自测通关：", "复刻原作规则，出题人必须自己跑到终点旗帜才能发布，杜绝无解关卡。"),
    ("发布：", "生成坑友链接和整活海报（角色形象 + 出题人昵称 + 挑衅文案 + 二维码），调起分享面板。"),
])
w.h2("2.2 闯坑（挑战者）")
w.items([
    ("落地页：", "“@XX 给你挖了个坑”+ 挑衅文案 + 陷阱数 + 已坑死人数。站外打开可以免登录直接试玩，领奖时再引导打开快爆。"),
    ("闯关：", "左右移动 + 跳跃，死亡后原地重生、无限重来，记录死亡次数，播放角色死亡动画。"),
    ("被坑：", "死亡第 3 次出现预约复仇入口；第 6 次出现“认输”入口，生成“我被 @XX 坑死了 N 次”惨状卡。"),
    ("通关：", "播放胜利动画，获得坑分，一键“反坑 @XX”，进入搭坑编辑器回敬出题人。"),
])
w.h2("2.3 陷阱说明")
w.table(["陷阱", "效果", "获取"], [
    ["锯片", "旋转锯片，碰到即死", "道具盒"],
    ["弩箭", "定时朝一个方向射箭，可调整朝向", "道具盒"],
    ["弹簧", "踩上去弹得更高，可当捷径也可把人弹进陷阱", "道具盒"],
    ["木板", "可站立的实体，可以搭路也可以堵路", "道具盒"],
    ["蜂蜜", "踩上去大幅减速，配合弩箭效果最好", "道具盒"],
    ["炸弹", "角色靠近后延时爆炸", "预约专属"],
    ["冰面 / 黑洞", "全服预约 30 万后解锁", "里程碑"],
], [3, 9, 3.5])

w.h1("三、裂变传播机制")
w.p("出题人通过坑友链接把关卡发给好友；好友被坑就分享惨状，通关就反坑；两种结果都会让好友变成新的出题人，再把链接发出去。出题人回访时会看到战报“你的坑坑死了 N 人”，于是继续搭新坑、继续分享。", lead="回流闭环：")
w.items([
    ("坑友链接：", "链接携带关卡与出题人信息，每条链接都是独一无二的用户原创关卡；站外可免登录试玩，降低首次体验门槛。"),
    ("整活海报：", "自动合成海报，文案示例：“这关我闭眼都能过——你呢？”、“友谊的小船，在第三个锯片处翻了”。"),
    ("惨状卡：", "“我被 @XX 坑死了 17 次”，用死亡次数制造话题，越惨越想发。"),
    ("反坑：", "通关后一键反坑，自动带上“@XX 你坑我，我坑回来”，形成双人对坑循环。"),
    ("战报：", "我的坑展示被挑战次数、坑死人数和受害者名单，驱动出题人二次分享。"),
    ("坑王榜：", "按坑死好友人数排名，激励社区达人传播。"),
    ("派对房：", "3 人组队，满员参与锦鲤抽奖，拉人理由更直接。"),
])
w.p("分享渠道：快爆动态、微信、QQ、复制链接。分享奖励只给少量坑分（每日 3 次），主动力来自玩法本身，避免诱导分享违规。")

w.h1("四、用户流程路径")
w.h2("4.1 出题人路径")
w.p("进入活动页 → 首屏 KV、预约、全服里程碑 → 点击【开始挖坑】→ 未登录则拉起登录 → 选角色 → 抽道具盒 → 放陷阱 → 自测通关（失败可返回修改）→ 发布 → 生成坑友链接与海报 → 分享 → 回访查看战报 → 再搭新坑。")
w.h2("4.2 挑战者路径")
w.p("点击好友链接 → 落地页（站外提示可试玩、领奖需打开快爆）→ 接受挑战 → 选角色 → 闯关 → 失败：惨状卡 → 分享 / 预约复仇 / 再来一次；通关：+坑分 → 反坑出题人（进入出题人路径）/ 晒战绩 / 预约。")
w.h2("4.3 预约转化触点")
w.p("预约入口放在用户情绪最高的节点，而不只放首屏：")
w.table(["触点", "时机", "文案", "动机"], [
    ["首屏", "进入活动", "预约即得 20 坑分 + 第 4 个陷阱位 + 专属陷阱【炸弹】", "首屏曝光"],
    ["道具栏锁定格", "搭坑时", "第 4 格：预约解锁", "想搭更狠的坑"],
    ["闯关提示", "被坑死第 3 次", "被坑惨了？预约领【炸弹】去报仇", "复仇情绪"],
    ["惨状卡 / 通关卡", "结算时", "预约《超级鸡马》领【炸弹】，回去报仇", "复仇 / 成就感"],
    ["全服里程碑", "首页", "全服预约 30 万解锁新陷阱", "集体目标"],
    ["站外落地页", "站外打开", "打开快爆参与，领取坑分与奖励", "站外拉新"],
], [3, 3, 6.5, 3])
w.h2("4.4 页面与模块")
w.table(["页面 / 模块", "内容与交互", "复用快爆组件"], [
    ["头图", "派对版火山 KV、Logo、参与人数；规则、我的奖励入口", "沉浸式头图、规则底弹"],
    ["预约", "预约按钮与奖励说明；已预约 / 未预约状态", "游戏预约组件"],
    ["全服里程碑", "10 万 / 30 万 / 50 万 / 100 万四档进度", "进度条组件"],
    ["挖坑入口", "我挖的坑、坑死好友、可用坑分；开始挖坑、我的坑战报", "—"],
    ["选角色 / 搭坑 / 闯关", "Canvas 关卡，官方逐帧动画与关卡背景", "—"],
    ["结算与分享", "惨状卡、战绩卡、海报、分享面板", "通用分享弹窗"],
    ["每日任务", "预约、发布、分享、通关好友的坑、组队", "任务组件"],
    ["坑分商店", "头像框、官方换皮壁纸、爆米花、勋章；坑分不足、已抢完、补仓中状态", "兑换模块"],
    ["派对抽奖", "10 坑分 / 次，中奖轮播", "抽奖模块"],
    ["派对房", "3 人组队、邀请、退出，满员参与锦鲤", "组队锦鲤组件"],
    ["坑王榜", "按坑死好友人数排名", "排行榜组件"],
], [3.5, 8, 4])
w.p("通用规则沿用快爆活动规范：除信息展示外的操作均需登录；领奖类操作需在快爆 APP 内完成；双端适配。")

w.h1("五、奖励体系")
w.h2("5.1 坑分获取")
w.table(["行为", "坑分", "上限"], [
    ["预约游戏", "+20", "1 次"],
    ["发布一个坑", "+5", "每日 3 次"],
    ["分享坑友链接 / 惨状卡", "+2", "每日 3 次"],
    ["我的坑坑死一位好友（按好友去重）", "+3", "每日 10 人"],
    ["通关好友的坑", "+5", "每日 5 次"],
    ["派对房组队成功", "+10", "1 次"],
], [8.5, 2.5, 4.5])
w.h2("5.2 坑分消耗")
w.items([
    ("坑分商店：", "“坑王见习生”头像框、官方换皮立绘壁纸（红熊猫、机器猴、斑马等）、爆米花、限定勋章；支持库存、补仓中、已抢完状态。"),
    ("派对抽奖：", "单次 10 坑分，奖池含京东卡、Q 币、周边玩偶、游戏 CDK（上线后发放），爆米花、云玩体验卡兜底。"),
])
w.h2("5.3 全服预约里程碑")
w.table(["全服预约人数", "全员奖励"], [
    ["10 万", "活动限定头像框“坑王见习生”"],
    ["30 万", "陷阱池新增【冰面】【黑洞】"],
    ["50 万", "预约用户获得爆米花 ×50"],
    ["100 万", "上线首周游戏 CDK 抽奖名额翻倍"],
], [5, 10.5])
w.h2("5.4 其他奖励")
w.p("坑王榜前列与派对房锦鲤队伍发放实物周边。奖励类型、绑定方式与发放时间沿用快爆通用奖励后台：实物需填写收货地址，Q 币需绑定 QQ，CDK、京东卡、爆米花、云玩卡无需绑定。具体奖品以厂商实际授权为准。")

w.h1("六、风控与运营保障")
w.items([
    "默认开启快爆通用风控：黑名单、数美、模拟器、分身、虚拟手机号、身份证拉黑。",
    "“坑死好友”按好友 UID 去重计分，同设备多账号不计分；各行为设每日上限。",
    "关卡数据存服务端，链接只带关卡 ID 和签名，防止篡改；发布前服务端校验自测通关记录。",
    "挑衅文案从预设文案池中选择，昵称走敏感词过滤，避免违规内容传播。",
    "后台可配置：分享标题与图片、规则文案、虚拟人数、里程碑档位、陷阱池权重、坑分数值、商店与抽奖库存及概率、组队开奖时间、活动暂停弹窗。",
])

w.h1("七、数据指标")
w.table(["指标", "口径", "参考目标"], [
    ["新增预约量", "活动页带来的新增预约数", "核心 KPI"],
    ["预约转化率", "预约用户 / 活动 UV", "≥ 25%"],
    ["发布率", "发布关卡用户 / 活动 UV", "≥ 30%"],
    ["分享回流率", "通过坑友链接进入的 UV / 分享次数", "≥ 40%"],
    ["K 因子", "每位出题人带来的新参与用户数", "≥ 1.2"],
    ["反坑率", "通关后发起反坑的比例", "≥ 20%"],
], [3.5, 8, 4])
w.p("埋点：PV、UV、新用户、参与用户、次日 / 三日留存、分享人数、各模块点击；新增选角色分布、陷阱使用率、关卡平均死亡次数、各预约触点转化率。")

w.h1("八、落地执行排期")
w.table(["阶段", "时间", "内容"], [
    ["需求与设计", "T-35 ～ T-28", "需求评审、交互稿、视觉稿、奖励与授权确认"],
    ["开发", "T-28 ～ T-18", "关卡引擎与编辑器、关卡存储与签名、分享海报、预约 / 任务 / 商店 / 抽奖 / 组队组件接入、后台配置"],
    ["测试", "T-18 ～ T-15", "双端兼容、站内外打开、风控与压力测试"],
    ["预热上线", "T-14", "活动页上线；快爆首页、游戏详情页、社区帖投放"],
    ["运营期", "T-14 ～ T-1", "每周公布坑王榜；里程碑达成推送；精选“最坑关卡”社区帖二次传播"],
    ["上线日", "T", "派对房锦鲤开奖；活动页切换为“下载领奖”，预约用户领取礼包"],
    ["复盘", "T+7", "数据复盘与奖励发放核对"],
], [3, 3.5, 9])
w.h1("九、风险与应对")
w.table(["风险", "应对"], [
    ["关卡太难导致挫败流失", "死亡 6 次后出现认输入口，直接生成惨状卡，仍可分享、预约"],
    ["用户发布无解关卡", "强制自测通关后才能发布"],
    ["站外打开无法登录", "站外仅试玩，奖励统一引导到快爆领取"],
    ["上线日期变动", "活动周期以 T 日为锚点，后台可配置"],
    ["文案违规", "文案池 + 敏感词过滤"],
], [5, 10.5])

# ---------- 第二部分 ----------
hint2 = find(doc, "（设计亮点")
w = Writer(doc, next_par(hint2))
remove(hint2)

w.h1("一、使用的 AI 工具")
w.table(["环节", "AI 工具", "用途"], [
    ["创意构思", "49AI（4399 工作台）", "头脑风暴玩法方向，对比抽卡、答题、搭坑等方案后选定“搭坑互坑”"],
    ["方案撰写", "49AI（4399 工作台）", "梳理流程、撰写模块说明、生成挑衅文案池（人工筛选）"],
    ["需求与素材分析", "AI 编程助手", "解析需求文档，盘点 1500 多个素材文件，筛掉风格有误的素材"],
    ["原型开发", "AI 编程助手", "生成 H5 原型代码：关卡引擎、搭坑编辑器、分享回流、预约 / 任务 / 商店 / 抽奖 / 组队流程，以及自动化测试"],
    ["素材处理", "AI 编程助手 + 脚本", "把官方逐帧 PNG 批量合成雪碧图并压成 WebP，全部素材约 1MB"],
], [3, 3.8, 8.7])
w.h1("二、创意玩法")
w.p("把《超级鸡马》“放陷阱 + 自己也要能过”的核心机制直接搬进 H5。用户不是看 KV 点预约，而是在活动里先玩到游戏的乐趣：亲手搭坑、看好友掉进去。全程使用官方 8 只动物的逐帧动画、派对版 KV 和关卡背景，风格与首发美术统一。")
w.h1("三、裂变逻辑")
w.p("传播内容是用户自己创作的关卡，每条链接都不一样。被坑的人想晒惨状、想报仇，通关的人想反坑，两种结果都会产生下一次分享，形成“坑 → 被坑 → 反坑”的双向回流。分享奖励只做轻激励，传播动力来自玩法本身。")
w.h1("四、预期业务价值与预约助力")
w.items([
    ("预约转化：", "预约绑定“复仇道具”和第 4 个陷阱位，转化点放在被坑、通关这些情绪高点，比单纯首屏按钮更有动机。"),
    ("拉新：", "坑友链接站外可免登录试玩，把微信、QQ 里的好友带进快爆。"),
    ("下载转化：", "活动期间用户已经熟悉角色和陷阱玩法，T 日活动页切换为下载领奖，预约用户直接转化为首批玩家。"),
    ("落地成本：", "预约、任务、兑换、抽奖、组队、风控全部复用快爆现有组件，新增开发集中在关卡引擎与编辑器。"),
])
w.h1("五、差异化亮点")
w.items([
    "玩法即传播：分享是玩法的最后一步，不是附加任务。",
    "复刻原作规则：自测通关才能发布，保证每个坑都能过。",
    "预约即复仇：用情绪驱动预约，而不是用奖励硬拉。",
    "用户原创内容：每条链接都是独一无二的关卡，天然有话题。",
])

# ---------- 第三部分：团队表 ----------
roles = [
    "策划：玩法与流程设计、奖励与数值、文案池、方案撰写、原型走查验收",
    "设计：素材筛选与规范、页面与弹窗视觉、分享海报模板、陷阱图标",
    "开发：H5 原型开发（关卡引擎、搭坑编辑器、分享回流、弹窗流程）、素材压缩、内网部署",
]
for i, text in enumerate(roles, 1):
    for c_i, val in ((1, "【姓名】"), (2, text)):
        cell = team.rows[i].cells[c_i]
        par = cell.paragraphs[0]
        for r in list(par.runs):
            r._element.getparent().remove(r._element)
        font(par.add_run(val), size=Pt(10.5))

os.makedirs(OUT_DIR, exist_ok=True)
plan_out = os.path.abspath(os.path.join(OUT_DIR, PLAN))
doc.save(plan_out)
print("saved", plan_out)

# ══════════════════════ 2. 原型链接 ══════════════════════
doc = Document(os.path.join(TPL_DIR, LINK))
# 填写参赛原型地址
par = find(doc, "参赛原型")
for r in list(par.runs):
    r._element.getparent().remove(r._element)
font(par.add_run("参赛原型："))
font(par.add_run(PROTO_URL))
# 按说明第 4 条：删除示例与“内网地址导出方式”及之后的多余内容
remove(find(doc, "示例原型"))
body = doc.element.body
start = find(doc, "内网地址导出方式")._p
prev = start.getprevious()
el = start
while el is not None and el.tag != qn("w:sectPr"):
    nxt = el.getnext()
    body.remove(el)
    el = nxt
# 去掉末尾空段
while prev is not None and prev.tag == qn("w:p") and not "".join(prev.itertext()).strip():
    p2 = prev.getprevious()
    body.remove(prev)
    prev = p2
link_out = os.path.abspath(os.path.join(OUT_DIR, LINK))
doc.save(link_out)
print("saved", link_out)
