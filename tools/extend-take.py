"""Construct the Chinese menu glyphs in a separate, local copy of Take Std B.

Requires fonttools and skia-pathops. Never writes to the supplied original.
Coordinates below use a 1000-unit square, with the origin at its top left.
The input is identified because contour indices differ between font versions.
"""
import argparse
import hashlib
import math
from pathlib import Path

import pathops
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ORIGINAL = "46d9f2a291de8595bf521f85d8a6879466bcf5185233c9a2c256f833ebf0d90f"
EXTRA = "关开戏删键设盘跃确跑暂转换汉继续标题图隐单进丢吗购买获时间给爱丽丝课蘑帕卡红额动门钻储备发顶阴阳远侧还敌复态滚墙减达踩变头檔"


def bounds(contours):
    xs, ys = zip(*(p for contour in contours for p in contour))
    return (min(xs), min(ys), max(xs), max(ys))


def fit(part, box):
    x0, y0, x1, y1 = bounds(part)
    l, t, r, b = box
    return [[(round(l+(x-x0)*(r-l)/(x1-x0)), round(t+(y-y0)*(b-t)/(y1-y0)))
             for x, y in path] for path in part]


def poly(*coords):
    pts = list(zip(coords[::2], coords[1::2]))
    assert len(coords) % 2 == 0 and len(pts) >= 3
    if sum(a*d-b*c for (a,b),(c,d) in zip(pts,pts[1:]+pts[:1])) > 0:
        pts.reverse()
    return [pts]


def bar(x, y, u, v, width):
    k = width/2 / math.hypot(u-x, v-y)
    a, b = (y-v)*k, (u-x)*k
    return poly(*map(round, (x+a,y+b, x-a,y-b, u-a,v-b, u+a,v+b)))


def assemble(font):
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    def g(c, box=None, ids=None):
        pen = RecordingPen()
        glyphs[cmap[ord(c)]].draw(TransformPen(pen,(1,0,0,-1,0,880)))
        paths = []
        for op, args in pen.value:
            if op == "moveTo":
                paths.append([args[0]])
            elif op == "lineTo":
                paths[-1].append(args[0])
            elif op != "closePath":
                raise ValueError("Expected polygonal Take ideograph: "+c)
        if ids is not None:
            paths = [paths[i] for i in ids]
        return fit(paths,box) if box else paths

    def points(c, i):
        return g(c,ids=[i])[0]

    def shift(part, dx=0, dy=0):
        return [[(x+dx,y+dy) for x,y in path] for path in part]

    a = {}
    # Reuse whole connected components, including their counters. The new
    # strokes follow the same square terminals and rising crossbars.
    # Shorten strokes that project to the right of 足. Preserve the left
    # upright, the post of 止, and the enclosing stroke of the upper 口.
    foot = [[(x-(63 if i in (1,2,24,25) else 48 if 5<=i<=7 else 37 if i in (10,11)
               else 23 if i in (0,3,4,16,17,26) else 15), y)
              for i,(x,y) in enumerate(points("踏",0))]]
    road = g("込",ids=[0,1])
    ear = g("隠",(33,59,387,972),[0,1,2])
    grass = g("菌",ids=[0])
    # This is the compact 讠 in 课. 设 and 储 have their own proportions.
    speech = (bar(103,74,259,218,123) +
              poly(15,337,182,316,226,364,226,762,294,703,346,800,
                   177,949,104,903,104,449,25,462))
    silk = (poly(224,18,341,81,187,354,316,324,332,432,93,488,30,403) +
            poly(331,239,438,309,209,591,404,548,425,665,75,729,22,637) +
            bar(45,891,415,768,131))
    def gold():
        # Compact form of 钅 for the dense right side of 键.
        x, w, t, end = 183,112,107,334
        return (bar(x-17,40,60,342,w-6) +
                bar(x-42,192,end-13,173,t) +
                bar(87,402,end-32,380,t) +
                bar(25,602,end,573,t) +
                poly(x-w//2,414,x+w//2,407,x+w//2,773,end-30,712,
                     end+23,812,x+15,967,x-w//2,921))
    def short_bay(left, top, right, bottom, weight=113):
        """Interior of 贝, adapted to the room inside the original side form."""
        x, y = (left+right)//2, top+(bottom-top)*57//100
        return (bar(x,top,x,y,weight) +
                bar(x+22,y-37,left+28,bottom-40,weight) +
                bar(x+6,y-2,right-24,bottom-49,weight))
    ding = points("頂",1)
    page = ([ding[:14]+[(798,764),(935,772)]] + bar(506,245,506,787,137)
            + short_bay(391,403,987,981,121))
    gate = (bar(162,61,381,232,128) + bar(114,238,114,970,142) +
            poly(416,68,842,38,923,111,923,919,840,986,634,909,677,786,
                 780,827,780,177,425,202))
    head = (bar(220,54,426,217,130) + bar(131,245,347,408,130) +
            bar(34,591,958,530,137) +
            poly(577,25,723,34,682,531,264,986,148,892,531,486) +
            bar(565,619,912,917,141))
    # Use the stem widths of the small 車 forms from 暫 and 転.
    top_car = (bar(47,149,526,113,91) + bar(39,522,520,493,92)
               + poly(166,13,280,51,164,321,481,300,486,390,87,418,44,349)
               + bar(304,200,304,595,113))
    s = points("転",0)
    side_car = ([[s[25],s[26],(417,223),(409,110)]] +
                poly(209,17,315,60,176,475,427,452,437,564,98,597,34,519) +
                bar(264,325,264,975,123) + bar(22,798,461,755,114))
    # Menu labels.
    # Expand the horizontal reaches of 咲 independently of stroke width.
    q = points("咲",2)
    dx = [-5,-5,-168,-168,-23,-23,-76,-76,-76,-76,-226,-226,-226,
          -226,-226,-326,-326,-168,-168,-357,-357,-168,-288,-288,-168,-168]
    a["关"] = [[(x+d,y) for (x,y),d in zip(q,dx)]] + \
             fit(g("咲",ids=[1]),(505,614,960,979))
    # The left-side component in 刑 needs extra inner space at full width.
    opening = points("刑",0)
    offsets = [291,291,370,370,28,28,291,291,108,108,108,108,
               8,8,108,108,108,108,291,291,291,291,395,395]
    def open_y(i, y, d):
        if y>700:
            return y
        # Stretch the space between bars without stretching the strokes.
        return y-round(d*.06)+(19 if i in (1,2,3,4,5,6,9,10) else 75)
    a["开"] = [[(x+d,open_y(i,y,d))
                for i,((x,y),d) in enumerate(zip(opening,offsets))]]
    a["戏"] = g("双",(5,155,425,927),[0]) + g("伐",(390,31,990,971),[0])
    a["删"] = (g("刪",ids=[4,5]) + bar(12,524,673,474,111) +
              poly(88,99,292,73,350,128,337,913,273,975,157,926,191,825,232,841,
                   244,189,181,196,153,668,96,965,5,925,53,654) +
              poly(396,78,594,54,654,113,645,914,581,978,446,923,479,815,539,841,
                   548,177,490,181,461,673,397,970,311,919,365,658))
    # 鍵's right side meets 金 at the left end of its last descending
    # stroke. Restore the two points of the cut edge and keep both counters.
    k = points("鍵",0)
    build = [k[:56]+[(346,785)]+k[98:]] + g("鍵",ids=[1,2])
    a["键"] = gold() + build
    # Open the upper joint of 殳 and lengthen the last two diagonals.
    a["设"] = (bar(136,63,299,239,136) +
           poly(20,364,245,347,290,392,285,746,393,662,454,774,
                223,959,144,880,155,851,159,477,30,487) +
           poly(504,66,772,47,830,106,830,279,869,277,869,200,986,200,
                986,388,749,396,695,345,695,178,615,184,602,272,
                500,435,388,363,479,223) +
           poly(411,469,902,435,949,540,767,730,984,866,912,981,665,829,
                438,984,363,877,558,740,449,653,546,582,673,665,775,562,421,593))
    # Widen the boat in 盤 at its joints. The 皿 remains in its own size.
    a["盘"] = (poly(245,89,373,108,289,606,161,586) +
               poly(376,125,447,120,486,11,614,46,593,110,775,97,847,157,
                    847,519,775,577,620,522,658,442,720,464,720,197,385,221) +
               bar(51,400,959,336,101) + bar(441,237,533,302,87) +
               bar(432,459,545,546,101) + g("監",ids=[3,4,5]))
    a["跃"] = foot + g("沃",(368,30,995,980),[2,4])
    a["确"] = g("研",(8,77,399,888),[0]) + g("角",(344,13,973,984))
    # 踏 and 砲 already contain the left and right contextual forms.
    a["跑"] = foot + shift(g("砲",ids=[1,2]),24)
    a["暂"] = top_car + g("暫",ids=[3,4])
    a["转"] = side_car + (
        bar(460,237,918,201,112) + bar(413,417,985,379,117) +
        poly(643,16,772,47,611,566,893,530,958,628,732,864,640,800,
             798,651,533,686,464,616) + bar(563,751,890,935,127))
    a["换"] = (g("折",(11,37,347,983),[1]) +
               bar(593,44,384,345,119) +
               poly(521,140,794,102,861,172,710,377,585,347,687,223,533,243) +
               bar(469,358,467,621,114) +
               poly(531,321,851,296,915,352,884,625,767,616,786,415,536,432) +
               g("換",(322,403,995,982),[3,4]))
    a["汉"] = g("江",ids=[0,1,2]) + g("収",(323,71,990,968),[1])
    # Title, pause and confirmation.
    m = points("継",0)
    a["继"] = fit(silk,(9,27,371,944)) + [m[:26]+m[53:]] + g("継",ids=[2])
    a["续"] = (fit(silk,(13,31,358,954)) +
               bar(397,205,944,166,114) + bar(660,20,660,357,133) +
               poly(368,331,925,292,989,348,886,545,783,503,836,405,376,440) +
               bar(494,463,631,551,89) + bar(437,579,561,663,85) +
               bar(369,741,983,697,106) +
               poly(694,433,810,448,765,752,504,988,425,907,655,702) +
               bar(694,765,944,934,111))
    mark = points("標",5)
    a["标"] = (g("標",ids=[6]) + bar(425,178,922,145,128) +
              [[(x,y-244 if i in (0,1,2,3,4,9,15,16,20) else
                    y-118 if i in (5,6,7,8,17,18,19) else y) for i,(x,y) in enumerate(mark)]])
    t = points("題",1)
    # Use the native long stroke of 是 under the entire right-hand 页.
    # Its left leg ends slightly higher than its right to clear the diagonal.
    roof = [(x,y+16) for x,y in t[10:19]]
    a["题"] = (g("題",ids=[0]) + [t[24:42]+[(963,981),(982,867)]] +
              [[(940,634),(940,282)]+roof+[(554,238),(554,646),
               (662,646),(662,342),(832,331),(832,634)]] +
              poly(699,381,797,375,794,582,618,752,542,678,692,537) +
              bar(772,579,939,740,104))
    # 冬 has less space inside 囗, so adjust its bends and dots separately.
    a["图"] = (g("囲",ids=[2]) +
               poly(411,206,459,242,684,227,716,301,565,411,779,522,
                    744,603,477,470,273,629,216,555,391,425,354,406,
                    401,338,480,371,554,315,449,322,433,307,299,436,233,374) +
               bar(439,528,575,604,89) + bar(364,643,623,739,96))
    hidden = points("隠",3)
    a["隐"] = (ear + [hidden[2:16]+[(738,314),(857,151),(805,69),(626,82),
                (643,54),(531,9),(363,251),(449,311),(543,187),(689,173),(586,327)]] +
              g("隠",ids=[5,6]))
    # Drop the small middle dot of 単 and bring the two remaining folds in.
    unit = points("単",0)
    a["单"] = ([unit[:6]+[(700,187),(762,76),(636,10),(535,200),
                         (376,211),(441,163),(342,9),(223,77),(313,215)] +
               unit[15:21]+[unit[25]]+unit[26:]] + g("単",ids=[1,2]))
    a["进"] = (road + bar(334,261,937,211,112) + bar(323,512,957,472,115) +
              bar(540,50,415,727,126) + bar(748,28,748,760,129))
    a["丢"] = g("去",(35,135,967,974)) + bar(176,154,795,68,110)
    a["吗"] = (g("咲",(16,170,326,782),[0]) +
               bar(323,151,792,117,122) + bar(818,55,753,508,131) +
               poly(422,229,555,236,529,471,886,446,956,520,900,917,815,978,
                    634,911,678,801,779,840,813,566,450,593,388,523) +
               bar(317,738,736,699,116))
    a["购"] = (bar(75,81,75,738,113) +
              poly(158,86,366,68,425,122,418,734,307,731,314,186,166,196) +
              short_bay(18,255,435,974,106) + shift(g("鈎",ids=[0,1]),21))
    a["买"] = (poly(69,74,872,34,950,102,787,318,684,261,751,163,77,207) +
               fit(head,(33,188,964,984)))
    a["获"] = (grass + g("狩",(22,269,410,981),[2]) +
              poly(409,492,594,479,606,274,732,280,722,470,960,453,
                   968,570,714,588,712,646,460,982,359,908,584,607,
                   416,619) + bar(791,302,922,407,116) +
              bar(734,671,943,932,122))
    a["时"] = g("時",ids=[1]) + g("討",(419,32,976,983),[4,5])
    a["间"] = gate + g("間",(259,290,700,782),[0])
    # Statistics and achievements.
    a["给"] = (fit(silk,(13,24,372,942)) + g("給",ids=[1]) + g("拾",ids=[1]))
    a["爱"] = (bar(121,140,841,68,99) + bar(217,185,330,318,101) +
               bar(430,155,553,300,110) + bar(792,146,676,291,107) +
               bar(107,322,94,530,119) +
               poly(159,319,892,263,965,337,899,474,787,431,812,375,163,417) +
               g("友",(34,357,973,982)))
    a["丽"] = (bar(43,153,956,88,131) +
               poly(77,277,372,254,445,318,445,909,379,979,213,912,
                    250,803,325,833,325,385,201,397,201,966,77,966) +
               bar(230,495,297,695,93) +
               poly(517,252,848,228,922,297,922,910,843,981,665,905,
                    710,795,792,830,792,359,645,371,645,941,517,941) +
               bar(674,470,753,674,94))
    a["丝"] = (fit(silk[:2],(61,31,489,742)) +
              fit(silk[:2],(501,14,937,718)) + bar(28,903,968,845,136))
    lesson = points("課",0)
    fruit = [lesson[:23]+[(355,853)]+lesson[40:]] + g("課",ids=[1,2])
    a["课"] = speech + shift(fruit,-25,6)
    a["蘑"] = fit(grass,(58,16,949,247)) + g("磨",(15,220,985,986))
    a["帕"] = g("帽",ids=[2,3]) + shift(g("拍",ids=[1]),11)
    a["檔"] = g("標",(6,40,381,972),[6]) + g("礑",ids=[0,1,2,3])
    # Retain the original terminals of 上 and the lower stroke of 卜.
    upper = points("上",0)
    lower = points("卜",0)
    a["卡"] = ([[(x-31 if i<8 else x,y-397 if i in (0,7,8,9,10,11) else y-151 if i in (1,2,3,4) else y-32)
                for i,(x,y) in enumerate(upper)]] +
              [[(x+75 if i<7 else x+23,365 if i in (2,3) else y if i in (4,5) else y+239)
                for i,(x,y) in enumerate(lower)]])
    red = points("紅",0)
    a["红"] = fit(silk,(14,24,402,956)) + [red[:9]+[(411,799)]+red[43:]]
    # Keep the compact 客 from 額. Its shoulder shares a contour with 頁.
    guest = points("額",0)
    a["额"] = ([guest[9:44]+[(498,604),(341,494),(478,364),(451,301),(471,309),(521,188)]] +
              g("額",ids=[3,4]) + fit(page,(493,39,989,983)))
    # Movement cards.
    force = points("功",0)
    a["动"] = g("伝",(22,96,496,925),[0,1]) + [force[:5]+[(438,393),(549,385)]+force[13:]]
    a["门"] = gate
    # The open 钅 in 钻 needs a gap after the sloping stroke. Only the
    # lower stroke should approach the edge of the 口 to its right.
    a["钻"] = (poly(195,19,330,70,291,143,444,132,454,257,234,272,
                 106,376,10,299,132,171) +
             bar(95,467,415,443,127) +
             bar(22,662,425,629,124) +
             poly(176,472,306,466,306,793,393,737,450,839,
                  223,982,149,903,176,866) +
             poly(624,40,765,40,765,201,975,187,986,320,765,335,
                  765,479,875,471,944,540,914,953,781,944,782,906,
                  610,914,612,950,481,958,454,495,583,488,601,788,
                  795,779,805,602,611,615,604,490,624,488))
    # Keep the side forms and dot from 儲. Let the rising stroke of 讠
    # reach under the diagonal in 者, leaving the corner of 日 open.
    a["储"] = (g("儲",ids=[5]) + [points("儲",2)[3:6]+[(470,205)]] +
               poly(264,337,407,316,451,364,451,741,548,648,604,743,
                    407,924,339,874,339,449,274,462) +
               g("儲",ids=[0,1]))
    # Recombine the crown of 条 with the contextual 田 from 留.
    branch = points("条",0)
    field = points("留",2)
    a["备"] = ([[(943,371)]+branch[4:14]+[(43,424),(98,525),(477,395),(904,479)]] +
               g("条",ids=[1]) + [[(136,539)]+field[16:24]+[(769,495)]+
               points("留",3)[10:16]] + g("留",ids=[0,1]))
    a["发"] = (g("友",(32,28,975,983)) + bar(220,48,115,305,128) +
               bar(674,65,829,219,123))
    a["顶"] = g("頂",ids=[0]) + page
    a["阴"] = ear + g("月",(351,63,939,978))
    a["阳"] = ear + g("旧",(415,87,957,926),[1])
    a["远"] = (road + shift(g("玩",ids=[0]),-20,-12) +
               [[(837,645),(762,648),(762,425),(953,412),(944,289),(338,332),
                 (347,455),(621,436),(621,524),(514,474),(350,685),
                 (459,763),(629,530),(629,704),(696,766),(964,750),
                 (964,546),(837,546)]])
    side = points("側",0)
    a["侧"] = ([[(634,139),(567,78),(403,89),(411,198),(533,189),
                (533,736),(634,735)],[(382,94),(281,94),(281,749),(382,749)],
               [(274,65),(161,18)]+side[19:24]+[(171,377)]] +
              short_bay(243,260,659,970,94) + g("側",ids=[2,3]))
    no = points("坏",1)
    a["还"] = (road + [no[:11]+[(320,548),(425,634),(578,457),
                (578,753),(721,753),(721,524),(901,672),(989,564)]])
    a["敌"] = g("辞",ids=[0,1]) + g("枚",(407,21,992,972),[1])
    # Open the lower side component of 複 into the wider standalone 复.
    again = points("複",1)
    a["复"] = ([[(x-268 if i in (8,9,12,13,16,17,18,19,20,23,24,25,26,27,28,29)
                 else x-28,y) for i,(x,y) in enumerate(again[5:30],5)]] +
              poly(291,549,410,570,350,631,808,600,875,694,659,824,
                   962,885,916,986,515,890,180,989,90,905,328,833,
                   212,766,104,847,33,755) +
              [[(321,728),(671,706),(514,783)]])
    # Relocate the ends of 大. Uniform scaling would thin the crossbar.
    a["态"] = (poly(71,176,403,153,414,19,554,30,544,143,921,117,930,244,
                  534,272,530,319,108,592,39,483,355,284,80,305) +
               bar(578,309,937,518,131) + bar(417,428,541,516,116) +
               g("恩",ids=[0]) + [points("恩",1)[21:24]+[(551,601)]] +
               [[(806,618)]+points("恩",1)[28:]])
    roll = points("滾",1)
    a["滚"] = (g("滾",ids=[0]) + [roll[:7]+[(777,563)]+roll[16:45]+
             [(465,387),(404,536),(488,588)]+roll[48:]] +
             poly(590,266,701,310,555,498,717,474,676,423,760,364,902,553,
                  821,621,777,562,483,617,407,548))
    # The traditional form already contains the correct narrow 回 and 土.
    # Replace the two 人 on the upper tier without changing those contours.
    wall = points("墻",0)
    a["墙"] = (g("墻",ids=[3,4,5]) + [wall[3:9]+[(700,193)]+wall[17:25]+[(575,202)]] +
              bar(395,240,466,368,110) + bar(880,213,805,349,113))
    a["减"] = (g("減",(258,19,989,976),[0,1]) + bar(68,116,274,308,129) +
               bar(266,516,77,888,132))
    # Keep 大's high crossbar and long, splayed diagonals above 辶.
    a["达"] = (road + [[(950,310),(941,189),(690,206),(702,36),(580,28),
                 (568,215),(348,231),(356,352),(559,338),(556,372),
                 (336,657),(424,731),(678,415),(685,328)]] +
               [[(639,490),(902,762),(986,674),(725,403)]])
    # In 採 the left horizontal overhang joins 扌. Remove the shared
    # outline section rather than squeezing the standalone character 采.
    pick = points("採",0)
    a["踩"] = (foot + shift(g("採",ids=[1,2,3]),22) +
              [pick[:9]+[(405,494),(412,619),(544,612),(390,818),(471,902)]+pick[38:]])
    alter = points("変",0)
    a["变"] = ([alter[3:33]+[(364,512)]] +
               [[(780,501),(208,541),(215,646),(271,642),
                 (235,701),(351,757),(136,876),(211,983),(476,818),
                 (843,985),(902,869),(610,735),(825,620)]] +
               [[(622,624),(457,703),(323,646)]])
    a["头"] = head
    assert set(a) == set(EXTRA)
    return a


def charstring(outlines, private, global_subrs):
    # Resolve overlaps and round once. CFF uses a Y-up baseline at zero.
    shape = pathops.Path()
    pen = shape.getPen()
    for path in outlines:
        pen.moveTo((path[0][0],880-path[0][1]))
        for x,y in path[1:]:
            pen.lineTo((x,880-y))
        pen.closePath()
    shape.simplify()
    out = T2CharStringPen(None,None)
    shape.draw(out)
    return out.getCharString(private=private,globalSubrs=global_subrs)


def write_font(source, dest):
    if source.resolve() == dest.resolve() or (dest.exists() and dest.samefile(source)):
        raise ValueError("Choose a separate destination file")
    if hashlib.sha256(source.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("These component indices require Take Std B 1.001")
    font = TTFont(source, recalcTimestamp=False)
    additions = assemble(font)
    order = list(font.getGlyphOrder())
    cmap = font.getBestCmap()
    cff = font["CFF "].cff
    top = cff.topDictIndex[0]
    fd = top.FDSelect[font.getGlyphID(cmap[ord("魔")])]
    private = top.FDArray[fd].Private
    metrics, vmetrics = font["hmtx"].metrics, font["vmtx"].metrics
    strings = top.CharStrings
    assert len(order)==top.CIDCount and private.defaultWidthX==1000
    for ch, contours in additions.items():
        assert ord(ch) not in cmap
        glyph = "cid%05d" % len(order)
        new = charstring(contours,private,cff.GlobalSubrs)
        strings.charStrings[glyph] = len(strings.charStringsIndex)
        strings.charStringsIndex.append(new)
        top.FDSelect.append(fd)
        top.charset.append(glyph)
        order.append(glyph)
        x,y,r,b = bounds(contours)
        if min(x,y)<-25 or max(r,b)>1025 or x>=r or y>=b:
            raise ValueError("Bad glyph bounds for "+ch)
        metrics[glyph],vmetrics[glyph] = (1000,x),(1000,y)
        for table in font["cmap"].tables:
            if table.isUnicode():
                table.cmap[ord(ch)] = glyph
    font.setGlyphOrder(order)
    top.CIDCount = len(order)
    # Added CIDs are local to this font, outside the Japan1-3 collection.
    top.ROS = ("Adobe","Identity",0)
    font["maxp"].numGlyphs = len(order)
    family, ps = "K6 Take Menu", "K6TakeMenu-Bold"
    for tag in font["name"].names:
        value = {1:family, 2:"Bold", 3:"1.001;K6UI;"+ps, 4:family+" Bold",
                 6:ps, 16:family, 17:"Bold"}.get(tag.nameID)
        if value:
            tag.string = value.encode(tag.getEncoding())
    cff.fontNames[0] = ps
    top.FullName,top.FamilyName = family+" Bold",family
    for item in top.FDArray:
        item.FontName = item.FontName.replace("TakeStd-Bold",ps)
    for tag in ("XUID","UIDBase"):
        top.rawDict.pop(tag,None)
        top.__dict__.pop(tag,None)
    font.save(dest)
    with TTFont(dest) as result:
        cmap2 = result.getBestCmap()
        assert len(result.getGlyphOrder()) == len(order)
        for ch in additions:
            assert result["hmtx"][cmap2[ord(ch)]][0] == 1000
        print(dest.name, len(order), "glyphs,", len(additions), "new,", dest.stat().st_size, "bytes")


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("source",type=Path)
    args.add_argument("destination",type=Path)
    parsed = args.parse_args()
    write_font(parsed.source,parsed.destination)
