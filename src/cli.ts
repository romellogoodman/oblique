/**
 * CLI adapter. Exit codes: 0 ok, 1 nothing to give (no cards left, empty
 * search), 2 usage error.
 */

import { parseArgs } from "node:util";

import { VERSION, loadDecks, type Card, type LoadOptions } from "./decks.js";
import { ObliqueError, draw, getCard, searchCards } from "./draw.js";
import { cardLine, drawJson, renderDraw } from "./frame.js";

export interface Io extends LoadOptions {
  out: (text: string) => void;
  err: (text: string) => void;
}

const HELP = `oblique ${VERSION}
Cards that hand you a new lens on a project.

Usage
  oblique draw [deck...]     Draw a card and the instruction for using it
  oblique decks              List the decks
  oblique list <deck>        List every card in a deck
  oblique show <id>          Show one card, e.g. turns/12
  oblique search <words>     Find cards by their words
  oblique mcp                Run as an MCP stdio server

Options for draw
  -n, --count <n>      How many cards to draw (default 1)
      --about <topic>  What the card is for, named in the instruction
      --seed <text>    Shuffle with this seed; the same seed gives the same order
      --skip <n>       Deal from further into the shuffle, to avoid repeats
      --exclude <id>   Leave a card out (repeatable)
      --bare           Print only the card text

Options
      --json           Print JSON
  -h, --help           Show this help
  -v, --version        Show the version

Examples
  oblique draw
  oblique draw lenses people -n 2 --about "the onboarding flow"
  oblique draw --seed monday --skip 1

Your own decks are text files, one card per line, in ./.oblique/decks or
~/.config/oblique/decks. See the README for the format.`;

const defaultIo: Io = {
  out: (text) => process.stdout.write(text + "\n"),
  err: (text) => process.stderr.write(text + "\n"),
};

function whole(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) {
    throw new ObliqueError("USAGE", `--${flag} takes a whole number, not "${value}".`);
  }
  return Number(value);
}

function cardRows(cards: Card[]): string {
  const width = Math.max(...cards.map((card) => card.id.length));
  return cards.map((card) => `${card.id.padEnd(width)}  ${cardLine(card)}`).join("\n");
}

function run(argv: string[], io: Io): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      count: { type: "string", short: "n" },
      about: { type: "string" },
      seed: { type: "string" },
      skip: { type: "string" },
      exclude: { type: "string", multiple: true },
      bare: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  const [command, ...rest] = positionals;
  const json = (value: unknown) => io.out(JSON.stringify(value, null, 2));

  if (values.version) {
    io.out(VERSION);
    return 0;
  }
  if (values.help || !command || command === "help") {
    io.out(HELP);
    return 0;
  }

  const decks = loadDecks(io);

  switch (command) {
    case "draw": {
      const result = draw(decks, {
        decks: rest,
        count: whole(values.count, "count"),
        seed: values.seed,
        skip: whole(values.skip, "skip"),
        exclude: values.exclude,
      });
      if (values.json) {
        json(drawJson(result, values.about));
        return 0;
      }
      const again = ["oblique draw", ...rest, `--seed ${JSON.stringify(result.seed)}`];
      again.push(`--skip ${result.skip + result.cards.length}`);
      io.out(renderDraw(result, { topic: values.about, bare: values.bare, next: again.join(" ") }));
      return 0;
    }

    case "decks": {
      const list = [...decks.values()].map((deck) => ({
        name: deck.name,
        title: deck.title,
        about: deck.about,
        cards: deck.cards.length,
        source: deck.source,
        path: deck.path,
      }));
      if (values.json) json(list);
      else {
        const width = Math.max(...list.map((deck) => deck.name.length));
        for (const deck of list) {
          const note = deck.source === "built-in" ? "" : ` (${deck.source})`;
          io.out(
            `${deck.name.padEnd(width)}  ${String(deck.cards).padStart(3)}  ${deck.about}${note}`
          );
        }
      }
      return 0;
    }

    case "list": {
      if (rest.length !== 1) throw new ObliqueError("USAGE", "list takes one deck name.");
      const deck = decks.get(rest[0].toLowerCase());
      if (!deck) {
        throw new ObliqueError(
          "UNKNOWN_DECK",
          `No deck named "${rest[0]}".`,
          `The decks are: ${[...decks.keys()].join(", ")}.`
        );
      }
      if (values.json) json(deck.cards);
      else io.out(cardRows(deck.cards));
      return 0;
    }

    case "show": {
      if (rest.length !== 1) throw new ObliqueError("USAGE", "show takes one card id.");
      const card = getCard(decks, rest[0]);
      if (values.json) json(card);
      else io.out(cardLine(card));
      return 0;
    }

    case "search": {
      if (rest.length === 0) throw new ObliqueError("USAGE", "search takes one or more words.");
      const cards = searchCards(decks, rest.join(" "));
      if (values.json) json(cards);
      else if (cards.length > 0) io.out(cardRows(cards));
      else io.err(`No cards match "${rest.join(" ")}".`);
      return cards.length > 0 ? 0 : 1;
    }

    default:
      throw new ObliqueError("USAGE", `No command named "${command}".`);
  }
}

export async function runCli(argv: string[], io: Io = defaultIo): Promise<number> {
  try {
    return run(argv, io);
  } catch (error) {
    if (error instanceof ObliqueError) {
      io.err(`Error: ${error.message}`);
      io.err(error.next ?? "See the commands: oblique --help");
      return error.code === "EXHAUSTED" ? 1 : 2;
    }
    // parseArgs reports unknown options and missing values as TypeErrors.
    if (error instanceof TypeError && "code" in error) {
      io.err(`Error: ${error.message}`);
      io.err("See the commands: oblique --help");
      return 2;
    }
    throw error;
  }
}
