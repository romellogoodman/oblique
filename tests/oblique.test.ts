import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { runCli } from "../src/cli.js";
import { loadDecks, parseDeck } from "../src/decks.js";
import { ObliqueError, draw, getCard, searchCards } from "../src/draw.js";
import { createServer } from "../src/server.js";

/** A project folder with no decks of its own and no user config. */
function emptyProject(): { cwd: string; env: NodeJS.ProcessEnv } {
  const cwd = mkdtempSync(join(tmpdir(), "oblique-"));
  return { cwd, env: { XDG_CONFIG_HOME: join(cwd, "config") } };
}

async function cli(argv: string[], where = emptyProject()) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, {
    ...where,
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("decks", () => {
  it("parses titles, descriptions, plain cards and named cards", () => {
    const deck = parseDeck(
      "mine",
      "# Mine\n> For testing.\n# a comment\n\n- Plain card.\n* Name :: With text.\nNo bullet.\n",
      "project"
    );
    expect(deck.title).toBe("Mine");
    expect(deck.about).toBe("For testing.");
    expect(deck.cards).toEqual([
      { id: "mine/1", deck: "mine", text: "Plain card." },
      { id: "mine/2", deck: "mine", name: "Name", text: "With text." },
      { id: "mine/3", deck: "mine", text: "No bullet." },
    ]);
  });

  it("ships four built-in decks with no repeated cards", () => {
    const decks = loadDecks(emptyProject());
    expect([...decks.keys()]).toEqual(["lenses", "people", "questions", "turns"]);
    const cards = [...decks.values()].flatMap((deck) => deck.cards);
    expect(cards.length).toBeGreaterThan(100);
    expect(new Set(cards.map((card) => card.text)).size).toBe(cards.length);
    for (const deck of decks.values()) {
      expect(deck.about).not.toBe("");
      expect(deck.source).toBe("built-in");
    }
  });

  it("adds project decks and lets one replace a built-in deck", () => {
    const where = emptyProject();
    mkdirSync(join(where.cwd, ".oblique", "decks"), { recursive: true });
    writeFileSync(join(where.cwd, ".oblique", "decks", "studio.md"), "- Only card.\n");
    writeFileSync(join(where.cwd, ".oblique", "decks", "turns.txt"), "- Replaced.\n");
    const decks = loadDecks(where);
    expect(decks.get("studio")?.source).toBe("project");
    expect(decks.get("turns")?.cards.map((card) => card.text)).toEqual(["Replaced."]);
  });
});

describe("draw", () => {
  const decks = loadDecks(emptyProject());

  it("gives the same cards for the same seed", () => {
    const a = draw(decks, { seed: "monday", count: 3 });
    const b = draw(decks, { seed: "monday", count: 3 });
    expect(a.cards).toEqual(b.cards);
    expect(draw(decks, { seed: "tuesday", count: 3 }).cards).not.toEqual(a.cards);
  });

  it("deals a whole deck without repeats by skipping", () => {
    const size = decks.get("people")!.cards.length;
    const seen = new Set<string>();
    for (let skip = 0; skip < size; skip++) {
      const result = draw(decks, { decks: ["people"], seed: "s", skip });
      expect(result.remaining).toBe(size - skip - 1);
      seen.add(result.cards[0].id);
    }
    expect(seen.size).toBe(size);
    expect(() => draw(decks, { decks: ["people"], seed: "s", skip: size })).toThrow(ObliqueError);
  });

  it("stays inside the named decks and leaves out excluded cards", () => {
    const all = draw(decks, { decks: ["Lenses"], count: 500, exclude: ["lenses/1"] }).cards;
    expect(all.every((card) => card.deck === "lenses")).toBe(true);
    expect(all.some((card) => card.id === "lenses/1")).toBe(false);
    expect(all.length).toBe(decks.get("lenses")!.cards.length - 1);
  });

  it("picks a seed when none is given and reports it", () => {
    const result = draw(decks);
    expect(result.seed).toMatch(/^[0-9a-f]{6}$/);
    expect(draw(decks, { seed: result.seed }).cards).toEqual(result.cards);
  });

  it("rejects unknown decks and cards", () => {
    expect(() => draw(decks, { decks: ["nope"] })).toThrow(/No deck named "nope"/);
    expect(() => getCard(decks, "turns/9999")).toThrow(/No card/);
    expect(getCard(decks, "lenses/1").name).toBe("Inversion");
  });

  it("searches names and text for every word", () => {
    const found = searchCards(decks, "year work");
    expect(found.map((card) => card.name)).toContain("Pre-mortem");
    expect(searchCards(decks, "zzzz")).toEqual([]);
  });
});

describe("cli", () => {
  it("draws a card with the instruction and the way to get the next one", async () => {
    const { code, out } = await cli(["draw", "lenses", "--seed", "x", "--about", "the zine"]);
    expect(code).toBe(0);
    expect(out).toMatch(/\n {2}lenses\/\d+\n/);
    expect(out).toContain("Look at the zine through this card.");
    expect(out).toContain('oblique draw lenses --seed "x" --skip 1');
  });

  it("prints only the cards with --bare, and JSON with --json", async () => {
    const bare = await cli(["draw", "turns", "-n", "2", "--seed", "x", "--bare"]);
    expect(bare.out.split("\n")).toHaveLength(2);
    const json = JSON.parse((await cli(["draw", "-n", "2", "--seed", "x", "--json"])).out);
    expect(json.cards).toHaveLength(2);
    expect(json.next).toEqual({ seed: "x", skip: 2 });
    expect(json.guidance).toContain("each card in turn");
  });

  it("lists decks and cards, shows one, and searches", async () => {
    expect((await cli(["decks"])).out).toMatch(/^lenses\s+28\s+Named ways of looking/);
    expect((await cli(["list", "people"])).out.split("\n")).toHaveLength(20);
    expect((await cli(["show", "turns/10"])).out).toBe("Halve it.");
    expect((await cli(["search", "halve"])).out).toContain("turns/10");
    const none = await cli(["search", "zzzz"]);
    expect(none.code).toBe(1);
    expect(none.out).toBe("");
  });

  it("exits 2 with a next step on usage errors", async () => {
    const deck = await cli(["draw", "nope"]);
    expect(deck.code).toBe(2);
    expect(deck.err).toContain("The decks are: lenses, people, questions, turns.");
    expect((await cli(["draw", "--wat"])).code).toBe(2);
    expect((await cli(["draw", "-n", "two"])).code).toBe(2);
    expect((await cli(["frobnicate"])).code).toBe(2);
    expect((await cli(["draw", "people", "--skip", "99"])).code).toBe(1);
  });

  it("prints help and the version", async () => {
    expect((await cli([])).out).toContain("oblique draw [deck...]");
    expect((await cli(["--version"])).out).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("mcp server", () => {
  async function connect() {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([
      createServer(emptyProject()).connect(serverSide),
      client.connect(clientSide),
    ]);
    return client;
  }
  const text = (result: unknown) =>
    (result as { content: { text: string }[] }).content.map((part) => part.text).join("\n");

  it("offers the tools and the lens prompt", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "draw",
      "get_card",
      "list_cards",
      "list_decks",
      "search_cards",
    ]);
    expect(client.getInstructions()).toContain("new lens");
    expect((await client.listPrompts()).prompts.map((prompt) => prompt.name)).toEqual(["lens"]);
  });

  it("draws the same card as the CLI for the same seed", async () => {
    const client = await connect();
    const result = await client.callTool({
      name: "draw",
      arguments: { decks: ["turns"], seed: "x", topic: "the zine" },
    });
    const data = result.structuredContent as { cards: { text: string }[]; next: unknown };
    expect(data.next).toEqual({ seed: "x", skip: 1 });
    expect(text(result)).toContain("Look at the zine through this card.");
    expect(text(result)).toContain('call draw again with seed "x" and skip 1');
    const fromCli = await cli(["draw", "turns", "--seed", "x", "--bare"]);
    expect(data.cards[0].text).toBe(fromCli.out);
  });

  it("lists, searches and fetches cards, and reports errors as errors", async () => {
    const client = await connect();
    expect(text(await client.callTool({ name: "list_decks", arguments: {} }))).toContain(
      "people (20 cards)"
    );
    const listed = await client.callTool({ name: "list_cards", arguments: { deck: "people" } });
    expect((listed.structuredContent as { cards: unknown[] }).cards).toHaveLength(20);
    expect(
      text(await client.callTool({ name: "search_cards", arguments: { query: "halve" } }))
    ).toContain("turns/10");
    expect(text(await client.callTool({ name: "get_card", arguments: { id: "turns/10" } }))).toBe(
      "Halve it."
    );
    const bad = await client.callTool({ name: "draw", arguments: { decks: ["nope"] } });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toContain('No deck named "nope"');
  });

  it("fills the lens prompt with a drawn card", async () => {
    const client = await connect();
    const prompt = await client.getPrompt({
      name: "lens",
      arguments: { topic: "the zine", deck: "questions" },
    });
    const message = prompt.messages[0].content as { text: string };
    expect(message.text).toMatch(/questions\/\d+/);
    expect(message.text).toContain("Look at the zine through this card.");
  });
});
