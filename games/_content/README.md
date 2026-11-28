# Game content

Edit content here. Everything in `games/data/*.json` is build output: never edit it by hand.

- `states.json` -> `data/flags.json` (50 U.S. states, by flag)
- `countries.json` -> `data/countries.json` (197 countries, by flag; `continent` groups the deck)
- `foods.json` -> `data/foods.json` (60 foods; `kind` groups the deck)
- `decks_meta.json`: deck id, output file and group field for those three decks
- `capitals/`: source records for the four capital decks

Each record holds one card: `answer`, `id`, group field, aliases, distractors, image, clues, fun fact, credits.
The `id` is stored, never derived from position, because players' saved progress is keyed by it. Never change one.
`continentAfterAnswer: true` on 65 country records only reproduces their historical key order in the output; ignore it.

Build, in this order (capitals read the built state and country decks):

    python3 games/_tools/build_decks.py            # or: states | countries | foods
    python3 games/_tools/build_capitals.py us
    python3 games/_tools/build_capitals.py world

`build_decks.py` checks required fields, duplicate ids and answers, 3+2 clues, and word limits, and exits non-zero with a message on a problem.
