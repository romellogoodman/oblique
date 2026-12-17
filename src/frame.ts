/**
 * The words that go around a card: how a reader is told to use it. Both the
 * CLI and the MCP server print these, so a model gets the same instruction
 * whichever way it draws.
 */

import type { Card } from "./decks.js";
import type { DrawResult } from "./draw.js";

export function cardLine(card: Card): string {
  return card.name ? `${card.name}: ${card.text}` : card.text;
}

export function guidance(count: number, topic?: string): string {
  const subject = topic?.trim() || "the work in front of you";
  if (count === 1) {
    return `Look at ${subject} through this card. Take it as an instruction, not a suggestion: say what it would mean here, what it would change, and one concrete move it points to. If it doesn't seem to fit, stay with it; the stretch is where the new view comes from. Use this card before drawing another.`;
  }
  return `Look at ${subject} through each card in turn. For each, say what it would mean here, what it would change, and one concrete move it points to. Then say where the cards agree and where they pull against each other. If one doesn't seem to fit, stay with it; the stretch is where the new view comes from.`;
}

export interface RenderOptions {
  topic?: string;
  /** Only the card text, one card per line. */
  bare?: boolean;
  /** How to deal the next card from the same shuffle, e.g. a command line. */
  next?: string;
}

export function renderDraw(result: DrawResult, options: RenderOptions = {}): string {
  if (options.bare) return result.cards.map(cardLine).join("\n");
  const cards = result.cards.map((card) => `${cardLine(card)}\n  ${card.id}`).join("\n\n");
  const lines = [cards, "", guidance(result.cards.length, options.topic)];
  if (options.next && result.remaining > 0) {
    lines.push("", `Next card from this shuffle: ${options.next}`);
  }
  return lines.join("\n");
}

/** The stable JSON shape of a draw, shared by `--json` and MCP structured content. */
export function drawJson(result: DrawResult, topic?: string): Record<string, unknown> {
  return {
    cards: result.cards,
    seed: result.seed,
    skip: result.skip,
    decks: result.decks,
    remaining: result.remaining,
    next: { seed: result.seed, skip: result.skip + result.cards.length },
    guidance: guidance(result.cards.length, topic),
  };
}
