/**
 * Decks are plain text files, one card per line. Built-in decks ship in
 * `decks/`; a deck of the same name in the user or project folder replaces it.
 *
 *   # Title
 *   > What the deck is for.
 *
 *   - A card.
 *   - A named card :: The text that goes with the name.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Card {
  /** `<deck>/<number>`, numbered from 1 in file order. */
  id: string;
  deck: string;
  name?: string;
  text: string;
}

export type DeckSource = "built-in" | "user" | "project";

export interface Deck {
  name: string;
  title: string;
  about: string;
  source: DeckSource;
  path: string;
  cards: Card[];
}

export interface LoadOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

const ROOT = resolve(fileURLToPath(import.meta.url), "../..");
export const BUILT_IN_DIR = join(ROOT, "decks");
export const VERSION: string = (
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }
).version;

export function parseDeck(name: string, content: string, source: DeckSource, path = ""): Deck {
  let title = "";
  const about: string[] = [];
  const cards: Card[] = [];

  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      // The first heading is the title; any other `#` line is a comment.
      if (!title) title = line.replace(/^#+\s*/, "");
      continue;
    }
    if (line.startsWith(">")) {
      about.push(line.replace(/^>\s*/, ""));
      continue;
    }
    const body = line.replace(/^[-*]\s+/, "");
    const split = body.indexOf(" :: ");
    const card: Card = { id: `${name}/${cards.length + 1}`, deck: name, text: body };
    if (split > 0) {
      card.name = body.slice(0, split).trim();
      card.text = body.slice(split + 4).trim();
    }
    if (card.text) cards.push(card);
  }

  return { name, title: title || name, about: about.join(" "), source, path, cards };
}

/** Folders searched for decks, lowest priority first. */
export function deckDirs(options: LoadOptions = {}): { dir: string; source: DeckSource }[] {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const config = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  const extra = (env.OBLIQUE_DECKS ?? "").split(delimiter).filter(Boolean);
  return [
    { dir: BUILT_IN_DIR, source: "built-in" },
    { dir: join(config, "oblique", "decks"), source: "user" },
    ...extra.map((dir) => ({ dir: resolve(cwd, dir), source: "user" as const })),
    { dir: join(cwd, ".oblique", "decks"), source: "project" },
  ];
}

/** Every deck that can be drawn from, sorted by name. Empty decks are skipped. */
export function loadDecks(options: LoadOptions = {}): Map<string, Deck> {
  const found = new Map<string, Deck>();
  for (const { dir, source } of deckDirs(options)) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).sort()) {
      const ext = extname(file).toLowerCase();
      if (ext !== ".md" && ext !== ".txt") continue;
      const name = basename(file, extname(file)).toLowerCase().replace(/\s+/g, "-");
      const path = join(dir, file);
      const deck = parseDeck(name, readFileSync(path, "utf8"), source, path);
      if (deck.cards.length > 0) found.set(name, deck);
    }
  }
  return new Map([...found].sort(([a], [b]) => a.localeCompare(b)));
}
