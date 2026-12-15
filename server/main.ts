import { mkdirSync } from "node:fs";
import { createApp } from "./app.ts";
process.umask(0o077);
mkdirSync("data", { recursive: true });
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
await createApp("data/books.sqlite", true).listen({ host, port });
console.log(`Aarsoppgjor · http://localhost:${port}`);
