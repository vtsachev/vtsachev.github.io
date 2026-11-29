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
TAIL = 'A group activity for families, played together on one screen. Free, no sign-up, no ads.'
ABOUT = {
 'usmap': ('You see a blank map of the United States. Type the name of any state you know, or tap a state and name it, until all 50 are filled in. Small states in the Northeast have a zoom box, and the five U.S. territories are a bonus round.',
           'How many states do you have to name?', 'All 50 U.S. states, in any order. Washington, D.C. is on the map, and Puerto Rico, Guam, the U.S. Virgin Islands, American Samoa and the Northern Mariana Islands are a bonus round.'),
 'flags': ('You see a U.S. state flag and name the state. Each flag comes with three clues about the state itself, such as its history, animals, foods and famous places, so players learn about the state while they guess.',
           'How many state flags are in the game?', 'All 50 U.S. state flags. State names written on a flag are covered while you guess and shown with the answer.'),
 'statecaps': ('You see a U.S. state highlighted on the map and name its capital city. Three clues describe the capital: what it is known for, what you can see there, and how it got its name.',
           'How many state capitals are in the game?', 'All 50 U.S. state capitals, from Montgomery, Alabama to Cheyenne, Wyoming.'),
 'capstates': ('You see the name of a capital city and the outline of its state, with a star where the capital is. Name the state. The full U.S. map appears with the answer, so the map never gives the state away.',
           'How many capitals are in the game?', 'All 50 U.S. state capitals. Each one shows the outline of its state on its own, not its place on the U.S. map.'),
 'countries': ('You see a national flag and name the country. Each flag comes with three clues about the country, such as its animals, foods, landmarks and records. Play every country or one continent at a time.',
           'How many country flags are in the game?', 'Flags of 197 countries: {groups}.'),
 'worldcaps': ('You see a country on the world map and name its capital city. Three clues describe the capital. Play every country or one continent at a time.',
           'How many country capitals are in the game?', 'Capitals of 197 countries: {groups}.'),
 'capcountries': ('You see the name of a capital city and name its country. Three clues describe the city, and the world map appears with the answer. Play every country or one continent at a time.',
           'How many capital cities are in the game?', 'Capitals of 197 countries: {groups}.'),
 'foods': ('You see a photo of a food growing on its plant and name the food. Chocolate grows in pods on a tree trunk, pineapples sit in the middle of a spiky plant, and cashews hang below a fruit. Three clues explain how each food grows and how people eat it.',
           'How many foods are in the game?', '{n} foods: {groups}.'),
}
SAMPLE = {'flags': 'Ohio', 'statecaps': 'Honolulu', 'capstates': 'Alaska', 'countries': 'Japan', 'worldcaps': 'Paris', 'capcountries': 'Egypt', 'foods': 'Pineapple'}
HOW = ('How do you play?', 'Type your guess. The game suggests names as you type and accepts small spelling mistakes. If you are stuck, ask for two more clues, pick from four choices, or reveal the answer. Fewer hints earn more stars.')
FREE = ('Is it free?', 'Yes. The games are free, with no sign-up and no ads. Progress is saved only on your own device.')
AGE = ('Who is it for?', 'Families playing together as a group. One person reads the clues aloud and everyone guesses. Each clue is one short sentence that kids can follow, and adults learn from the facts too.')
TODAY = datetime.date.today()
NICE_DATE = TODAY.strftime('%B %-d, %Y')

def deck_info(d):
    """Card count, group summary and one sample card for a deck."""
    if d.get('type') == 'mapgame' or not d.get('file'): return 50, '', None
    cards = json.load(open(os.path.join(GAMES, d['file']), encoding='utf-8'))['cards']
    groups = ''
    if d.get('groupBy'):
        order, count = [], {}
        for c in cards:
            g = c.get(d['groupBy'])
            if g not in count: order.append(g); count[g] = 0
            count[g] += 1
        groups = ', '.join('%d in %s' % (count[g], g) for g in sorted(order, key=lambda g: -count[g]))
    want = SAMPLE.get(d['id'])
    card = next((c for c in cards if c['answer'] == want), cards[0])
    return len(cards), groups, card

def about_html(d, decks):
    n, groups, card = deck_info(d)
    what, q, ans = ABOUT[d['id']]
    faq = [(q, ans.format(n=n, groups=groups)), HOW, AGE, FREE]
    e = html.escape
    out = ['<details class="about" open>', '<summary><h2>About %s</h2></summary>' % e(d['title']), '<p>%s</p>' % e(what)]
    if card:
        out.append('<h3>Sample clues</h3><ul>' + ''.join('<li><b>%s:</b> %s</li>' % (e(c['hook']), e(c['text'])) for c in card['starterClues']) + '</ul>')
        out.append('<p>Answer: %s.</p>' % e(card['answer']))
    out.append('<h3>Questions</h3>' + ''.join('<h4>%s</h4><p>%s</p>' % (e(a), e(b)) for a, b in faq))
    out.append('<h3>More games</h3><ul class="about-links">' + ''.join(
        '<li><a href="%s/">%s</a>: %s</li>' % (x['slug'], e(x['title']), e(x['blurb'])) for x in decks if x['id'] != d['id'] and x.get('slug')) +
        '<li><a href="./">All games</a></li></ul>')
    out.append('<p class="about-date">Updated <time datetime="%s">%s</time>.</p>' % (TODAY.isoformat(), NICE_DATE))
    out.append('</details>')
    return '\n'.join(out), faq, n

def jsonld(objs):
    return '\n'.join('<script type="application/ld+json">%s</script>' % json.dumps(o, ensure_ascii=False).replace('</', '<\\/') for o in objs)

def app_ld(name, desc, url):
    return {'@context': 'https://schema.org', '@type': 'WebApplication', 'name': name, 'description': desc, 'url': url,
            'applicationCategory': 'EducationalApplication', 'applicationSubCategory': 'Quiz game', 'operatingSystem': 'Any (web browser)',
            'inLanguage': 'en', 'isAccessibleForFree': True, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'},
            'audience': {'@type': 'PeopleAudience', 'suggestedMinAge': 7}, 'dateModified': TODAY.isoformat(),
            'image': SITE + '/games/share-card-2.png', 'isPartOf': {'@type': 'WebSite', 'name': NAME, 'url': SITE + '/games/'}}

def faq_ld(faq):
    return {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
        {'@type': 'Question', 'name': a, 'acceptedAnswer': {'@type': 'Answer', 'text': b}} for a, b in faq]}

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
<meta property="og:image" content="{site}/games/share-card-2.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Four pictures to guess: a state flag, a country flag, a capital city and a food growing on its plant.">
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
{about}
{ld}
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
    about, faq, n = about_html(d, decks)
    ld = jsonld([app_ld(d['title'] + ' · ' + NAME, re.sub(r'\s+', ' ', desc).strip(), url), faq_ld(faq)])
    open(os.path.join(GAMES, slug, 'index.html'), 'w', encoding='utf-8').write(PAGE.format(
        about=about, ld=ld,
        title=html.escape(d['title']), name=NAME, desc=html.escape(re.sub(r'\s+', ' ', desc).strip(), quote=True),
        url=url, site=SITE, ver=ver, start=json.dumps(start)))
    urls.append(url)
    print('wrote', slug)
# ---- home page: same kind of block, kept between markers in games/index.html ----
e = html.escape
home_faq = [('What is Family Guessing Games?', 'A set of free guessing games for families: name U.S. states and world countries from a map, a flag or a capital city, and name foods from photos of how they grow. Every card has clues that teach something about the answer.'), HOW, AGE, FREE]
sections = []
for d in decks:
    if d.get('section') and d['section'] not in sections: sections.append(d['section'])
home = ['<details class="about" open>', '<summary><h2>About Family Guessing Games</h2></summary>',
        '<p>%s</p>' % e(home_faq[0][1])]
for sec in sections:
    home.append('<h3>%s</h3><ul class="about-links">' % e(sec) + ''.join(
        '<li><a href="%s/">%s</a>: %s %s</li>' % (d['slug'], e(d['title']), e(d['blurb']), e(DETAIL.get(d['id'], ''))) for d in decks if d.get('section') == sec and d.get('slug')) + '</ul>')
home.append('<h3>Questions</h3>' + ''.join('<h4>%s</h4><p>%s</p>' % (e(a), e(b)) for a, b in home_faq[1:]))
home.append('<p class="about-date">Updated <time datetime="%s">%s</time>.</p>' % (TODAY.isoformat(), NICE_DATE))
home.append('</details>')
home_desc = 'Free guessing games for families: name U.S. states and world countries from a map, a flag or a capital, and name foods from how they grow. ' + TAIL
home_ld = jsonld([app_ld(NAME, home_desc, SITE + '/games/'), faq_ld(home_faq),
    {'@context': 'https://schema.org', '@type': 'ItemList', 'name': NAME, 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': d['title'], 'url': '%s/games/%s/' % (SITE, d['slug'])} for i, d in enumerate(x for x in decks if x.get('slug'))]}])
block = '<!-- about:start (written by _tools/make_pages.py) -->\n' + '\n'.join(home) + '\n' + home_ld + '\n<!-- about:end -->'
if '<!-- about:start' in index:
    index = re.sub(r'<!-- about:start.*?<!-- about:end -->', lambda m: block, index, flags=re.S)
else:
    index = index.replace('<canvas id="confetti" aria-hidden="true"></canvas>', '<canvas id="confetti" aria-hidden="true"></canvas>\n' + block, 1)
open(os.path.join(GAMES, 'index.html'), 'w', encoding='utf-8').write(index)

# ---- llms.txt: a plain description for AI assistants ----
lines = ['# ' + NAME, '', '> ' + home_desc, '',
         'Each game shows a picture or a name and asks for one answer. Cards have three starter clues, two extra clues and a fun fact. Players type a guess; hints are two more clues, four choices, or revealing the answer. The site is static, free, has no accounts and no ads.', '', '## Games', '']
for d in decks:
    if not d.get('slug'): continue
    n, groups, card = deck_info(d)
    lines.append('- [%s](%s/games/%s/): %s %s' % (d['title'], SITE, d['slug'], d['blurb'], DETAIL.get(d['id'], '')))
lines += ['', '## Details', '', '- Audience: families playing together as a group activity on one phone, tablet or computer. Kids and adults guess side by side.',
          '- Cost: free. No sign-up, no ads. Progress is stored only in the browser.',
          '- Photos and flags: Wikimedia Commons, credited at %s/games/#/credits' % SITE, '- Home: %s/games/' % SITE, '- Updated: ' + TODAY.isoformat(), '']
open(os.path.join(ROOT, 'llms.txt'), 'w', encoding='utf-8').write('\n'.join(lines))

today = datetime.date.today().isoformat()
def sitemap(us):
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            ''.join('  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n' % (u, today) for u in us) + '</urlset>\n')
open(os.path.join(ROOT, 'sitemap.xml'), 'w').write(sitemap(urls))
# Same list limited to /games/, for search consoles where the site is registered as tsachev.us/games/.
open(os.path.join(ROOT, 'games', 'sitemap.xml'), 'w').write(sitemap([u for u in urls if '/games/' in u]))
open(os.path.join(ROOT, 'robots.txt'), 'w').write('User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n' % SITE)
print('sitemap', len(urls), 'urls; release v=' + ver)
