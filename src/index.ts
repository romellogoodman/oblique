#!/usr/bin/env node
/**
 * Entry point. `oblique mcp`, or no arguments with piped stdin (how MCP
 * clients launch it) → MCP stdio server. Anything else → CLI.
 */

import { runCli } from "./cli.js";
import { runServer } from "./server.js";

process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

// A reader closing the pipe early (`oblique list turns | head -1`) ends the run quietly.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

const argv = process.argv.slice(2);

function fail(error: unknown): void {
  console.error("Fatal error:", error);
  process.exitCode = 1;
}

const asServer =
  (argv.length === 1 && argv[0] === "mcp") || (argv.length === 0 && !process.stdin.isTTY);

if (asServer) {
  runServer().catch(fail);
} else {
  runCli(argv).then((code) => {
    process.exitCode = code;
  }, fail);
}
