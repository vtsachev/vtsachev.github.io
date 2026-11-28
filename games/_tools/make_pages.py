#!/usr/bin/env python3
"""Writes one small page per game (games/<slug>/index.html), sitemap.xml and robots.txt.
Run from anywhere after changing data/decks.json or the release number in index.html:
    python3 games/_tools/make_pages.py
Each game page loads the same app as games/index.html, opened straight into that game."""
import json, os, re, html, datetime
HERE = os.path.dirname(os.path.abspath(__file__))
GAMES = os.path.dirname(HERE)
ROOT = os.path.dirname(GAMES)
SITE = 'https://tsachev.us'
NAME = 'Family Guessing Games'
DETAIL = {
    'usmap': 'Type a state or tap one on the map until all 50 are filled in.',
    'flags': 'All 50 U.S. state flags, with clues about each state.',
    'statecaps': 'All 50 U.S. states, with clues about each capital city.',
    'capstates': 'All 50 U.S. state capitals, with the state shown as an outline.',
    'countries': 'Flags of 197 countries, playable by continent, with clues about each country.',
    'worldcaps': '197 countries, playable by continent, with clues about each capital city.',
    'capcountries': '197 capital cities, playable by continent, with clues about each country.',
    'foods': 'Photos of foods on the plant, from chocolate to pineapple, with clues about how each one grows.',
}
TAIL = 'For families with kids about 7 to 9, on one phone. Free, no sign-up, no ads.'
index = open(os.path.join(GAMES, 'index.html'), encoding='utf-8').read()
ver = re.search(r'app\.js\?v=(\d+)', index).group(1)
decks = json.load(open(os.path.join(GAMES, 'data', 'decks.json'), encoding='utf-8'))
PAGE = '''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title} · {name}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{name}">
<meta property="og:title" content="{title} · {name}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{site}/games/share.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#4f3df0">
<base href="/games/">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%8C%8E%3C/text%3E%3C/svg%3E">
<link rel="stylesheet" href="styles.css?v={ver}">
<link rel="stylesheet" href="mapgame.css?v={ver}" onerror="this.remove()">
</head>
<body>
<main id="app" class="app" aria-live="polite">
  <noscript><h1>{title}</h1><p class="notice">{desc} This game needs JavaScript to run. Please turn it on and reload.</p></noscript>
  <p class="notice">Loading…</p>
</main>
<canvas id="confetti" aria-hidden="true"></canvas>
<script>window.FMH_START = {start}; window.goatcounter = {{ no_onload: true }};</script>
<script data-goatcounter="https://tsachev.goatcounter.com/count" async src="https://gc.zgo.at/count.js" onload="window.FMHFlushTrack && window.FMHFlushTrack()"></script>
<script src="mapgame.js?v={ver}" onerror="window.FMHMapGameFailed=true"></script>
<script src="app.js?v={ver}"></script>
</body>
</html>
'''
urls = [SITE + '/', SITE + '/games/']
for d in decks:
    slug = d.get('slug')
    if not slug: continue
    url = '%s/games/%s/' % (SITE, slug)
    desc = '%s %s %s' % (d['blurb'], DETAIL.get(d['id'], ''), TAIL)
    start = ('#/map/' if d.get('type') == 'mapgame' else '#/deck/') + d['id']
    os.makedirs(os.path.join(GAMES, slug), exist_ok=True)
    open(os.path.join(GAMES, slug, 'index.html'), 'w', encoding='utf-8').write(PAGE.format(
        title=html.escape(d['title']), name=NAME, desc=html.escape(re.sub(r'\s+', ' ', desc).strip(), quote=True),
        url=url, site=SITE, ver=ver, start=json.dumps(start)))
    urls.append(url)
    print('wrote', slug)
today = datetime.date.today().isoformat()
open(os.path.join(ROOT, 'sitemap.xml'), 'w').write(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    ''.join('  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n' % (u, today) for u in urls) + '</urlset>\n')
open(os.path.join(ROOT, 'robots.txt'), 'w').write('User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n' % SITE)
print('sitemap', len(urls), 'urls; release v=' + ver)
