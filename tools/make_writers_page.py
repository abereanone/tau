"""Build /writers/ (photo, bio and post count for every author) and put an
"Our Writers" link under About Us on every page.

Photos and bios come from the "About The Author" box in the posts, so run this
again after changing an author's photo or bio. Safe to re-run.

    python tools/make_writers_page.py
"""
import collections
import glob
import html
import re

TEMPLATE = "author/mac/index.html"
FIRST = ["mac", "anelson"]  # shown first; the rest by number of posts
EMAILS = {"mac": "michael", "anelson": "allen"}  # @thingsabove.us, written out so bots can't read it

authors = collections.defaultdict(
    lambda: {"n": 0, "img": collections.Counter(), "bio": collections.Counter()}
)
for f in glob.glob("*/index.html"):
    s = open(f, encoding="utf-8").read()
    m = re.search(
        r'author-box-avatar">(.*?)</div>.*?href="[./]*author/([^/]+)/index.html".*?<p class="note">(.*?)</p>',
        s,
        re.S,
    )
    if not m:
        continue
    d = authors[m.group(2)]
    d["n"] += 1
    img = re.search(r'src="([^"]*)"', m.group(1))
    if img:
        d["img"][img.group(1)] += 1
    bio = " ".join(m.group(3).split())
    if bio:
        d["bio"][bio] += 1


def name_of(slug):
    s = open(f"author/{slug}/index.html", encoding="utf-8").read()
    return re.search(r"<h1>Author: <span>([^<]*)", s).group(1)


order = FIRST + sorted(
    (a for a in authors if a not in FIRST), key=lambda a: -authors[a]["n"]
)
cards = []
for slug in order:
    d = authors[slug]
    name = name_of(slug)
    if d["img"]:
        pic = f'<img src="{d["img"].most_common(1)[0][0]}" alt="{html.escape(name)}" width="140" height="140" loading="lazy" decoding="async">'
    else:
        initials = "".join(w[0] for w in name.split()[:2])
        pic = f'<span class="tau-writer-initials" aria-hidden="true">{initials}</span>'
    bio = f'<p>{d["bio"].most_common(1)[0][0]}</p>' if d["bio"] else ""
    posts = f'{d["n"]} post{"s" if d["n"] != 1 else ""}'
    email = f'<p>Email: {EMAILS[slug]} (at) thingsabove (dot) us</p>' if slug in EMAILS else ""
    cards.append(
        f'<div class="tau-writer"><a href="/author/{slug}/" class="tau-writer-pic">{pic}</a>'
        f'<div><h2><a href="/author/{slug}/">{name}</a></h2>{bio}{email}'
        f'<p class="tau-writer-posts"><a href="/author/{slug}/">{posts}</a></p></div></div>'
    )

style = """<style id="tau-writers">
.tau-writers{display:grid;gap:28px;margin-top:10px}
.tau-writer{display:flex;gap:24px;align-items:flex-start;background:#fff;padding:24px;border-radius:4px}
.tau-writer-pic{flex:0 0 140px}
.tau-writer-pic img,.tau-writer-initials{display:block;width:140px;height:140px;border-radius:50%;object-fit:cover}
.tau-writer-initials{background:#4f0f20;color:#fff;font-size:44px;line-height:140px;text-align:center;font-weight:600}
.tau-writer h2{font-size:22px;margin:0 0 8px}
.tau-writer p{margin:0 0 8px;line-height:1.6}
.tau-writer-posts{font-weight:600}
@media (max-width:600px){.tau-writer{flex-direction:column;align-items:center;text-align:center}.tau-writer-pic{flex-basis:auto}}
</style>"""

t = open(TEMPLATE, encoding="utf-8").read()
start = t.index("<h1>Author:")
end = t.index("</div><!-- /.posts-blog-feed-module -->") + len(
    "</div><!-- /.posts-blog-feed-module -->"
)
body = '<h1>Our Writers</h1>\n<div class="tau-writers">\n' + "\n".join(cards) + "\n</div>"
page = t[:start] + body + t[end:]
page = page.replace("<title>Michael Coughlin | Things Above Us</title>", "<title>Our Writers | Things Above Us</title>")
page = page.replace("../../", "../")
page = re.sub(r"<!-- Mirrored from thingsabove.us/author/mac/[^>]*-->\n?", "", page)
page = re.sub(r'<body class="archive author author-mac author-1', '<body class="page', page)
page = page.replace("</head>", style + "\n  </head>", 1)
import os

os.makedirs("writers", exist_ok=True)
open("writers/index.html", "w", encoding="utf-8", newline="\n").write(page)
print(f"writers/index.html: {len(cards)} writers")

# Menu link, right after "Our Mission" under About Us.
LINK = '<li class="menu-item menu-item-type-custom menu-item-object-custom tau-writers-item"><a href="/writers/">Our Writers</a></li>'
mission = re.compile(r'(<a href="[^"]*(?:our-mission/)?index.html"(?: aria-current="page")?\s*>Our Mission</a\s*>\s*</li>)')
added = 0
missing = []
for f in glob.glob("**/index.html", recursive=True) + ["404.html"]:
    if f.startswith(("wp-", "node_modules")):
        continue
    s = open(f, encoding="utf-8", newline="").read()
    if "tau-writers-item" in s:
        continue
    new, n = mission.subn(lambda m: m.group(1) + "\n" + LINK, s, count=1)
    if n:
        open(f, "w", encoding="utf-8", newline="").write(new)
        added += 1
    elif "et-menu" in s:
        missing.append(f)
print(f"menu link added to {added} pages")
if missing:
    print("has a menu but no Our Mission item:", *missing, sep="\n  ")
