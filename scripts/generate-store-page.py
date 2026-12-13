#!/usr/bin/env python3
"""Generate the static, crawlable store page for Super Marko (no JS needed).
Fill STORE with real details before publishing; any value left as None is left off the page."""
import json, os, sys, html

SITE = "https://shop.super-marko.workers.dev"
PLAY = "https://play.google.com/store/apps/details?id=com.elmadawy.market.customer"
OUT = sys.argv[1]  # repo/public

STORE = {
  # The market has one branch, in Al-Zaafaran (مركز الحامول، كفر الشيخ).
  # Details below match the market's Google Business Profile (read Dec 13 2026).
  # Any value left as None is left off the page.
  "address": "الزعفران، مركز الحامول، كفر الشيخ 33727",
  "phone": "+201061621152",
  # (Arabic day label, schema.org days, [(opens, closes), ...]); 00:00/00:30 = after midnight
  "hours": [
    ("من السبت للأربع", ["Saturday","Sunday","Monday","Tuesday","Wednesday"], [("07:00","00:00")]),
    ("الخميس", ["Thursday"], [("07:00","00:30")]),
    ("الجمعة", ["Friday"], [("07:00","11:00"), ("13:30","00:30")]),
  ],
  "maps": "https://www.google.com/maps?cid=8451565499898972327",
  "lat": None, "lng": None,
}
PATH = "/al-zaafaran"

CSS = """
:root{--green:#005931;--yellow:#FFC120;--ink:#14231b;--muted:#51605a;--bg:#f6f8f5}
*{box-sizing:border-box}
body{margin:0;font-family:'Thmanyah','Cairo',system-ui,-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;color:var(--ink);background:var(--bg);line-height:1.8}
header{background:var(--green);color:#fff;padding:20px 16px 28px}
.wrap{max-width:760px;margin:0 auto;padding:0 16px}
header .wrap{padding:0}
.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:800;font-size:18px}
.brand img{width:40px;height:40px;border-radius:10px;background:#fff}
h1{font-size:28px;line-height:1.4;margin:18px 0 6px}
header p{margin:0;opacity:.92;font-size:16px}
main{padding:24px 0 8px}
section{background:#fff;border-radius:16px;padding:18px 18px 8px;margin:0 0 16px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
h2{font-size:20px;margin:0 0 8px;color:var(--green)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:0 0 12px}
dt{color:var(--muted)}dd{margin:0;font-weight:700}
ul{padding-inline-start:20px;margin:0 0 12px}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 14px}
.btn{display:inline-block;padding:12px 18px;border-radius:12px;font-weight:800;text-decoration:none}
.btn-main{background:var(--yellow);color:#1b1b1b}
.btn-alt{background:var(--green);color:#fff}
a{color:var(--green)}
footer{color:var(--muted);font-size:14px;padding:8px 0 28px}
"""

def esc(s): return html.escape(s, quote=True)

def page(title, desc, path, h1, lead, body, jsonld):
    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{SITE}{path}">
<link rel="icon" href="/favicon.ico">
<meta property="og:type" content="website">
<meta property="og:locale" content="ar_EG">
<meta property="og:site_name" content="سوبر ماركو Super Marko">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{SITE}{path}">
<meta property="og:image" content="{SITE}/super-marko-logo.png">
<meta name="twitter:card" content="summary">
<style>{CSS}</style>
<script type="application/ld+json">{json.dumps(jsonld, ensure_ascii=False)}</script>
</head>
<body>
<header><div class="wrap">
<a class="brand" href="/"><img src="/super-marko-logo.png" alt="سوبر ماركو" width="40" height="40">سوبر ماركو · ماركت المعداوي</a>
<h1>{esc(h1)}</h1>
<p>{esc(lead)}</p>
</div></header>
<main class="wrap">
{body}
</main>
<footer class="wrap">
<p>سوبر ماركو (Super Marko) هو تطبيق ماركت المعداوي للتسوق أونلاين في كفر الشيخ.
<a href="/al-zaafaran">ماركت المعداوي، سوبر ماركت في الزعفران والحامول</a> · <a href="/offers">العروض</a> · <a href="/categories">الأقسام</a></p>
</footer>
</body>
</html>
"""

def cta():
    return f"""<div class="cta">
<a class="btn btn-main" href="{PLAY}">حمّل سوبر ماركو من جوجل بلاي</a>
<a class="btn btn-alt" href="/?web=1">اطلب من الموقع</a>
</div>"""

def store_page(b):
    title = "ماركت المعداوي الزعفران | سوبر ماركت في الزعفران والحامول - سوبر ماركو"
    desc = ("ماركت المعداوي في الزعفران، مركز الحامول، كفر الشيخ: سوبر ماركت فيه البقالة والألبان والخضار والفاكهة والمنظفات بأسعار الفرع. "
            "اطلب أونلاين من تطبيق سوبر ماركو ويوصلك لحد البيت.")
    info = []
    if b["address"]: info.append(f"<dt>العنوان</dt><dd>{esc(b['address'])}</dd>")
    def ar(t):
        h, m = map(int, t.split(":"))
        part = "الصبح" if h < 12 else ("الضهر" if h < 15 else ("العصر" if h < 17 else "بالليل"))
        if h == 0: return "12" + (":30" if m else "") + " بالليل"
        h12 = h if h <= 12 else h - 12
        return f"{h12}" + (f":{m:02d}" if m else "") + f" {part}"
    if b["hours"]:
        rows = "<br>".join(esc(lbl) + ": " + " و ".join(f"من {ar(o)} لـ {ar(c)}" for o, c in spans) for lbl, _, spans in b["hours"])
        info.append(f"<dt>المواعيد</dt><dd>{rows}</dd>")
    if b["phone"]: info.append(f"<dt>التليفون</dt><dd><a href=\"tel:{esc(b['phone'])}\" dir=\"ltr\">{esc(b['phone'])}</a></dd>")
    maplink = ""
    if b["maps"]:
        maplink = f"<p><a href=\"{esc(b['maps'])}\">افتح مكان الماركت على خرائط جوجل</a></p>"
    elif b["lat"] is not None and b["lng"] is not None:
        maplink = f"<p><a href=\"https://www.google.com/maps/search/?api=1&amp;query={b['lat']},{b['lng']}\">افتح مكان الماركت على خرائط جوجل</a></p>"
    details = ""
    if info or maplink:
        details = f"""<section>
<h2>عنوان ومواعيد ماركت المعداوي</h2>
{('<dl>' + ''.join(info) + '</dl>') if info else ''}
{maplink}
</section>
"""
    body = details + f"""<section>
<h2>سوبر ماركت في الزعفران والحامول بيوصل لحد البيت</h2>
<p>ماركت المعداوي في الزعفران، مركز الحامول، فيه كل حاجات البيت في مكان واحد: بقالة وأرز ومكرونة وزيت، ألبان وجبن وبيض، لحوم ودواجن ومجمدات، خضار وفاكهة، مخبوزات، ومنظفات.</p>
<p>تقدر تشتري من الماركت، أو تطلب من تطبيق سوبر ماركو أو من الموقع والطلب يوصلك لحد باب البيت.</p>
<ul>
<li>عروض وخصومات كل يوم على حاجات البيت.</li>
<li>نقاط على كل طلب تحوّلها لكوبونات خصم.</li>
<li>الدفع كاش عند الاستلام أو بمحفظة إلكترونية.</li>
<li>تتابع طلبك خطوة بخطوة لحد ما يوصلك.</li>
</ul>
{cta()}
</section>"""
    store = {
      "@type": "GroceryStore",
      "@id": f"{SITE}{PATH}#store",
      "name": "ماركت المعداوي",
      "alternateName": ["سوبر ماركو", "Super Marko", "El Madawy Market", "المعداوي ماركت"],
      "url": f"{SITE}{PATH}",
      "image": f"{SITE}/super-marko-logo.png",
      "parentOrganization": {"@id": f"{SITE}/#organization"},
      "areaServed": ["الزعفران", "الحامول"],
      "address": {"@type": "PostalAddress", "addressLocality": "الزعفران، مركز الحامول", "addressRegion": "كفر الشيخ",
                  "postalCode": "33727", "addressCountry": "EG"},
    }
    if b["phone"]: store["telephone"] = b["phone"]
    if b["lat"] is not None: store["geo"] = {"@type": "GeoCoordinates", "latitude": b["lat"], "longitude": b["lng"]}
    if b["maps"]: store["hasMap"] = b["maps"]
    if b["hours"]:
        store["openingHoursSpecification"] = [{"@type": "OpeningHoursSpecification", "dayOfWeek": days,
          "opens": o, "closes": c} for _, days, spans in b["hours"] for o, c in spans]
    crumbs = {"@type": "BreadcrumbList", "itemListElement": [
      {"@type": "ListItem", "position": 1, "name": "سوبر ماركو", "item": f"{SITE}/"},
      {"@type": "ListItem", "position": 2, "name": "ماركت المعداوي الزعفران", "item": f"{SITE}{PATH}"}]}
    ld = {"@context": "https://schema.org", "@graph": [store, crumbs]}
    return PATH, page(title, desc, PATH, "ماركت المعداوي: سوبر ماركت في الزعفران والحامول",
                      "ماركت المعداوي في الزعفران، مركز الحامول، كفر الشيخ. اطلب أونلاين من سوبر ماركو.", body, ld)

def write(path, content):
    # /al-zaafaran -> public/al-zaafaran.html (Cloudflare serves it without .html)
    f = os.path.join(OUT, path.lstrip("/") + ".html")
    open(f, "w", encoding="utf-8").write(content)
    print("wrote", f)

write(*store_page(STORE))
missing = [k for k in ("address","phone","hours","maps") if not STORE[k]]
if missing: print("MISSING (fill before publishing):", missing)
