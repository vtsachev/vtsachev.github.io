#!/usr/bin/env python3
"""Build the state-flag, country-flag and food decks from their source records.

    python3 games/_tools/build_decks.py              # all three
    python3 games/_tools/build_decks.py states       # or countries | foods

Sources: games/_content/{states,countries,foods}.json (one record per entity) and
games/_content/decks_meta.json (deck-level metadata). Output: games/data/{flags,countries,foods}.json.
Card ids are stored in the records (saved progress is keyed by id), never derived from position.
Run build_capitals.py us|world afterwards: capitals read the built state and country decks.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
GAMES = os.path.dirname(HERE)
CONTENT = os.path.join(GAMES, '_content')
DECKS = ['states', 'countries', 'foods']

# Card key order in the output. The group field (continent / kind) goes last,
# except on records flagged continentAfterAnswer (see README: 65 early country cards).
FIRST = ['id', 'answer']
REST = ['acceptedAliases', 'plausibleDistractors', 'image', 'revealImage', 'imageAlt',
        'starterClues', 'extraClues', 'funFact', 'credit', 'revealCredit']
FLAG_EARLY = 'continentAfterAnswer'
CLUE_KEYS = ['hook', 'text']
CREDIT_KEYS = ['title', 'author', 'license', 'licenseUrl', 'sourceUrl', 'changes']
# Limits mirror validate_decks.py.
MAX_CLUE_WORDS, MAX_FACT_WORDS, MAX_HOOK_WORDS = 22, 34, 3


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def check(name, recs, group):
    errs = []
    ids, answers = set(), set()
    for i, r in enumerate(recs):
        who = r.get('answer', '#%d' % i)
        required = FIRST + REST + ([group] if group else [])
        for k in required:
            if k not in r:
                errs.append('%s: missing field %s' % (who, k))
        extra = set(r) - set(required) - {FLAG_EARLY}
        if extra:
            errs.append('%s: unknown fields %s' % (who, sorted(extra)))
        if r.get(FLAG_EARLY) and group != 'continent':
            errs.append('%s: %s only applies to continent decks' % (who, FLAG_EARLY))
        if r.get('id') in ids: errs.append('%s: duplicate id %s' % (who, r.get('id')))
        if r.get('answer') in answers: errs.append('duplicate answer %s' % who)
        ids.add(r.get('id')); answers.add(r.get('answer'))
        if not r.get('answer') or not r.get('id'):
            errs.append('%s: empty id or answer' % who)
        if len(r.get('starterClues', [])) != 3 or len(r.get('extraClues', [])) != 2:
            errs.append('%s: need 3 starterClues and 2 extraClues' % who)
        for x in r.get('starterClues', []) + r.get('extraClues', []):
            if list(x) != CLUE_KEYS:
                errs.append('%s: clue keys %s' % (who, list(x))); continue
            if len(x['text'].split()) > MAX_CLUE_WORDS:
                errs.append('%s: clue over %d words: %s' % (who, MAX_CLUE_WORDS, x['text']))
            if not 1 <= len(x['hook'].split()) <= MAX_HOOK_WORDS:
                errs.append('%s: hook must be 1-%d words: %s' % (who, MAX_HOOK_WORDS, x['hook']))
        if len(r.get('funFact', '').split()) > MAX_FACT_WORDS:
            errs.append('%s: funFact over %d words' % (who, MAX_FACT_WORDS))
        if not r.get('image'): errs.append('%s: image missing' % who)
        if r.get('credit') is not None and list(r['credit']) != CREDIT_KEYS:
            errs.append('%s: credit keys %s' % (who, list(r['credit'])))
    return errs


def card(r, group):
    out = {k: r[k] for k in FIRST}
    early = bool(r.get(FLAG_EARLY))
    if group and early: out[group] = r[group]
    for k in REST: out[k] = r[k]
    if group and not early: out[group] = r[group]
    return out


def build(name, meta):
    m = meta[name]
    recs = load(os.path.join(CONTENT, name + '.json'))
    errs = check(name, recs, m['groupField'])
    if errs:
        print('%s: %d problem(s), not written' % (name, len(errs)))
        for e in errs: print('  ' + e)
        return False
    deck = {'id': m['deckId'], 'cards': [card(r, m['groupField']) for r in recs]}
    with open(os.path.join(GAMES, m['output']), 'w', encoding='utf-8') as f:
        json.dump(deck, f, indent=1, ensure_ascii=False)
    print('%s: %d cards -> %s' % (name, len(recs), m['output']))
    return True


def main():
    want = sys.argv[1:] or DECKS
    bad = [w for w in want if w not in DECKS]
    if bad: sys.exit('unknown deck %s; use states|countries|foods' % bad)
    meta = load(os.path.join(CONTENT, 'decks_meta.json'))
    ok = all([build(n, meta) for n in want])
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
