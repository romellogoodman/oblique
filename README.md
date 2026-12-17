# Oblique

Cards that hand a model a new lens on a project. One binary, two surfaces: a CLI and an MCP stdio server, both dealing from the same decks.

Give it to a model when you want to brainstorm, when you're stuck, or when a conversation keeps circling the same ideas. The model draws a card and has to read the project through it.

The idea comes from [Oblique Strategies](https://en.wikipedia.org/wiki/Oblique_Strategies), the card deck Brian Eno and Peter Schmidt published in 1975. The cards here are original and none are taken from that deck.

## Install

```bash
git clone https://github.com/romellogoodman/oblique
cd oblique
npm install        # also builds dist/
npm link           # puts `oblique` on your PATH
```

Requires Node 22.2 or newer.

## CLI

```bash
oblique draw                                   # one card from any deck
oblique draw lenses people -n 2                # two cards from those decks
oblique draw --about "the onboarding flow"     # name what the card is for
oblique draw --seed monday --skip 1            # the second card of a fixed shuffle
oblique decks                                  # what there is to draw from
oblique list turns                             # every card in a deck
oblique show turns/10                          # one card by id
oblique search remove                          # cards by their words
```

A draw prints the card, its id, and the instruction for using it:

```
$ oblique draw --about "a zine about typefaces"
The archivist: Someone files this away for the future. What do they label it, and what goes in the box?
  people/9

Look at a zine about typefaces through this card. Take it as an instruction, not a suggestion: ...

Next card from this shuffle: oblique draw --seed "caa0e9" --skip 1
```

`--bare` prints only the card text. `--json` prints the cards, the seed, the instruction and the `next` seed and skip.

**No repeats without state.** A draw is a seeded shuffle. The same seed gives the same order, so `--skip` deals further into one shuffle and never repeats a card. Without `--seed`, a random one is picked and printed.

**Exit codes:** `0` ok, `1` nothing to give (no cards left, empty search), `2` usage error.

## MCP

```bash
claude mcp add oblique -- oblique mcp
```

Or in any client's config:

```json
{ "mcpServers": { "oblique": { "command": "oblique", "args": ["mcp"] } } }
```

| Tool | What it does |
|---|---|
| `draw` | Draw cards (`topic`, `decks`, `count`, `seed`, `skip`, `exclude`) and get the instruction for using them |
| `list_decks` | The decks, what each is for, and how many cards |
| `list_cards` | Every card in one deck |
| `search_cards` | Cards whose name or text contains every word |
| `get_card` | One card by id |

There is also a `lens` prompt (`topic`, `deck`) that draws a card and puts it in front of the model, for clients that show prompts as slash commands.

## Decks

| Deck | Cards | What it is |
|---|---|---|
| `turns` | 48 | Short, sideways instructions |
| `lenses` | 28 | Named ways of looking, each with a question |
| `people` | 20 | Someone else's chair to sit in |
| `questions` | 24 | Plain questions to put to the work |

### Your own decks

A deck is a text file with one card per line. The file name is the deck name.

```markdown
# Studio
> Things we say to each other when a piece is stuck.

- Print it and put it on the wall.
- The slow one :: Do the part you've been rushing at half speed.
```

The first `#` line is the title and `>` lines describe the deck. A card with ` :: ` has a name before it and text after. Leading `-` or `*` is optional.

Decks are read from these folders, and a later one replaces an earlier deck of the same name:

1. the built-in `decks/`
2. `~/.config/oblique/decks/`
3. any folders in `OBLIQUE_DECKS` (separated by `:`)
4. `./.oblique/decks/` in the current project

Files are read on every draw, so edits show up without restarting the MCP server.

## Development

```bash
npm run dev -- draw     # run from source
npm run check           # typecheck, lint, format check, tests
npm run build
```

`src/decks.ts` loads decks, `src/draw.ts` shuffles and searches, `src/frame.ts` holds the instruction text, and `src/cli.ts` and `src/server.ts` are the two surfaces.

## License

MIT
