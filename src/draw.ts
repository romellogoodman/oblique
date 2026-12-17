/**
 * Drawing, looking up and searching cards. A draw is a seeded shuffle of the
 * chosen decks: the same seed gives the same order, so `skip` deals further
 * into one shuffle without repeating a card and without keeping any state.
 */

import { randomBytes } from "node:crypto";

import type { Card, Deck } from "./decks.js";

export class ObliqueError extends Error {
  constructor(
    public code: "UNKNOWN_DECK" | "UNKNOWN_CARD" | "EXHAUSTED" | "USAGE",
    message: string,
    /** What to do about it, as a short sentence. */
    public next?: string
  ) {
    super(message);
  }
}

export interface DrawOptions {
  /** Deck names to draw from. Empty or missing means every deck. */
  decks?: string[];
  count?: number;
  seed?: string;
  skip?: number;
  /** Card ids to leave out of the shuffle. */
  exclude?: string[];
}

export interface DrawResult {
  cards: Card[];
  seed: string;
  skip: number;
  decks: string[];
  /** Cards left in this shuffle after the ones drawn. */
  remaining: number;
}

/** xmur3 string hash feeding mulberry32: small, fast and stable across hosts. */
function random(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(decks: Map<string, Deck>, names: string[] | undefined): Deck[] {
  if (!names || names.length === 0) return [...decks.values()];
  return [...new Set(names.map((name) => name.toLowerCase()))].map((name) => {
    const deck = decks.get(name);
    if (!deck) {
      throw new ObliqueError(
        "UNKNOWN_DECK",
        `No deck named "${name}".`,
        `The decks are: ${[...decks.keys()].join(", ")}.`
      );
    }
    return deck;
  });
}

export function draw(decks: Map<string, Deck>, options: DrawOptions = {}): DrawResult {
  const count = options.count ?? 1;
  const skip = options.skip ?? 0;
  if (!Number.isInteger(count) || count < 1) {
    throw new ObliqueError("USAGE", "count must be a whole number, 1 or more.");
  }
  if (!Number.isInteger(skip) || skip < 0) {
    throw new ObliqueError("USAGE", "skip must be a whole number, 0 or more.");
  }

  const chosen = pick(decks, options.decks);
  const exclude = new Set(options.exclude ?? []);
  const pool = chosen.flatMap((deck) => deck.cards).filter((card) => !exclude.has(card.id));
  const seed = options.seed ?? randomBytes(3).toString("hex");

  const next = random(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const cards = pool.slice(skip, skip + count);
  if (cards.length === 0) {
    throw new ObliqueError(
      "EXHAUSTED",
      `No cards left: this shuffle has ${pool.length} and ${skip} are already dealt.`,
      "Draw with a new seed, or from more decks."
    );
  }
  return {
    cards,
    seed,
    skip,
    decks: chosen.map((deck) => deck.name),
    remaining: Math.max(0, pool.length - skip - cards.length),
  };
}

export function getCard(decks: Map<string, Deck>, id: string): Card {
  const [deckName] = id.toLowerCase().split("/");
  const card = decks.get(deckName)?.cards.find((c) => c.id === id.toLowerCase());
  if (!card) {
    throw new ObliqueError(
      "UNKNOWN_CARD",
      `No card with the id "${id}".`,
      "Ids look like turns/12: a deck name, a slash and the card's number."
    );
  }
  return card;
}

/** Cards whose name or text contains every word of the query. */
export function searchCards(decks: Map<string, Deck>, query: string, names?: string[]): Card[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return pick(decks, names)
    .flatMap((deck) => deck.cards)
    .filter((card) => {
      const hay = `${card.name ?? ""} ${card.text}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    });
}
