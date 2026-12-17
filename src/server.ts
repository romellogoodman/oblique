/**
 * MCP stdio adapter. Decks are read on every call, so a deck file edited
 * while the server runs is picked up by the next draw.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { VERSION, loadDecks, type LoadOptions } from "./decks.js";
import { ObliqueError, draw, getCard, searchCards } from "./draw.js";
import { cardLine, drawJson, renderDraw } from "./frame.js";

const INSTRUCTIONS = `Oblique deals cards that give you a new lens on a project: short sideways instructions, named thinking methods, other people's points of view, and plain questions. Use it when the user wants to brainstorm, is stuck, asks for a fresh angle, or when a discussion keeps circling the same ideas. Call draw, then actually use the card: read the project through it and say what it changes, instead of explaining the card or drawing again until one feels comfortable. A card that seems not to fit is often the useful one. Pass the seed and next skip from a draw to deal another card from the same shuffle without repeats. list_decks shows what there is to draw from, including the user's own decks.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

function ok(text: string, data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text }], structuredContent: data };
}

function guard(fn: () => CallToolResult): CallToolResult {
  try {
    return fn();
  } catch (error) {
    if (!(error instanceof ObliqueError)) throw error;
    const text = error.next ? `${error.message} ${error.next}` : error.message;
    return { content: [{ type: "text", text }], isError: true };
  }
}

export function createServer(options: LoadOptions = {}): McpServer {
  const server = new McpServer(
    { name: "oblique", version: VERSION },
    { instructions: INSTRUCTIONS }
  );

  server.registerTool(
    "draw",
    {
      title: "Draw a card",
      description:
        "Draw one or more cards and get the instruction for using them as a lens on the project. Random unless a seed is given.",
      inputSchema: {
        topic: z
          .string()
          .optional()
          .describe("What the card is for, e.g. 'the onboarding flow'. Named in the instruction."),
        decks: z
          .array(z.string())
          .optional()
          .describe("Deck names to draw from, e.g. ['lenses']. Leave out to draw from every deck."),
        count: z.number().int().min(1).max(5).optional().describe("How many cards. Default 1."),
        seed: z
          .string()
          .optional()
          .describe("Shuffle seed. The same seed gives the same order of cards."),
        skip: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("How many cards of this seed's shuffle are already dealt. Default 0."),
        exclude: z.array(z.string()).optional().describe("Card ids to leave out, e.g. turns/12."),
      },
      annotations: { ...READ_ONLY, idempotentHint: false },
    },
    (args) =>
      guard(() => {
        const result = draw(loadDecks(options), args);
        const skip = result.skip + result.cards.length;
        const next = `call draw again with seed "${result.seed}" and skip ${skip}`;
        return ok(renderDraw(result, { topic: args.topic, next }), drawJson(result, args.topic));
      })
  );

  server.registerTool(
    "list_decks",
    {
      title: "List decks",
      description:
        "List the decks that can be drawn from, with what each is for and how many cards it has.",
      inputSchema: {},
      annotations: { ...READ_ONLY, idempotentHint: true },
    },
    () => {
      const decks = [...loadDecks(options).values()].map((deck) => ({
        name: deck.name,
        title: deck.title,
        about: deck.about,
        cards: deck.cards.length,
        source: deck.source,
      }));
      const text = decks.map((d) => `${d.name} (${d.cards} cards): ${d.about}`).join("\n");
      return ok(text, { decks });
    }
  );

  server.registerTool(
    "list_cards",
    {
      title: "List cards",
      description: "List every card in one deck, with ids.",
      inputSchema: { deck: z.string().describe("Deck name, e.g. lenses") },
      annotations: { ...READ_ONLY, idempotentHint: true },
    },
    ({ deck }) =>
      guard(() => {
        const decks = loadDecks(options);
        const found = decks.get(deck.toLowerCase());
        if (!found) {
          throw new ObliqueError(
            "UNKNOWN_DECK",
            `No deck named "${deck}".`,
            `The decks are: ${[...decks.keys()].join(", ")}.`
          );
        }
        const text = found.cards.map((card) => `${card.id}  ${cardLine(card)}`).join("\n");
        return ok(text, { deck: found.name, cards: found.cards });
      })
  );

  server.registerTool(
    "search_cards",
    {
      title: "Search cards",
      description: "Find cards whose name or text contains every word of the query.",
      inputSchema: { query: z.string().describe("Words to look for, e.g. 'remove'") },
      annotations: { ...READ_ONLY, idempotentHint: true },
    },
    ({ query }) => {
      const cards = searchCards(loadDecks(options), query);
      const text = cards.length
        ? cards.map((card) => `${card.id}  ${cardLine(card)}`).join("\n")
        : `No cards match "${query}".`;
      return ok(text, { cards });
    }
  );

  server.registerTool(
    "get_card",
    {
      title: "Get a card",
      description: "Get one card by its id, e.g. to return to a card drawn earlier.",
      inputSchema: { id: z.string().describe("Card id, e.g. turns/12") },
      annotations: { ...READ_ONLY, idempotentHint: true },
    },
    ({ id }) =>
      guard(() => {
        const card = getCard(loadDecks(options), id);
        return ok(cardLine(card), { card });
      })
  );

  server.registerPrompt(
    "lens",
    {
      title: "Look through a new lens",
      description: "Draw a card and look at a project or question through it.",
      argsSchema: {
        topic: z.string().optional().describe("What to look at. Defaults to the current work."),
        deck: z.string().optional().describe("Deck to draw from. Defaults to all of them."),
      },
    },
    ({ topic, deck }) => {
      const result = draw(loadDecks(options), { decks: deck ? [deck] : undefined });
      return {
        messages: [
          { role: "user", content: { type: "text", text: renderDraw(result, { topic }) } },
        ],
      };
    }
  );

  return server;
}

export async function runServer(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}
