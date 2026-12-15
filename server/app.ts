import Fastify from "fastify";
import files from "@fastify/static";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { bookSchema } from "../src/model.ts";
import { readAccounts } from "./import.ts";
import { lookup, testServices } from "./services.ts";

export function createApp(path: string, serve = false) {
  const app = Fastify({ logger: false, bodyLimit: 8_000_000 });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS history(revision INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, book TEXT, action TEXT, previous TEXT, receipt TEXT);`);
  const revision = () =>
    Number(
      db.prepare("SELECT coalesce(max(revision),0) AS n FROM history").get()?.n,
    );
  const books = () =>
    db
      .prepare("SELECT data FROM books ORDER BY rowid")
      .all()
      .map((r) => bookSchema.parse(JSON.parse(String(r.data))));
  function state() {
    return {
      revision: revision(),
      books: books(),
      history: db
        .prepare(
          "SELECT revision,at,book,action,receipt FROM history ORDER BY revision DESC LIMIT 100",
        )
        .all(),
    };
  }
  const version = z.number().int().nonnegative();
  function record(
    expected: number,
    id: string,
    action: string,
    data?: string,
    receipt?: string,
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (expected !== revision()) throw Error("Konflikt");
      const old = db.prepare("SELECT data FROM books WHERE id=?").get(id);
      if (data)
        db.prepare("INSERT OR REPLACE INTO books VALUES(?,?)").run(id, data);
      db.prepare(
        "INSERT INTO history(book,action,previous,receipt) VALUES(?,?,?,?)",
      ).run(id, action, old?.data ?? null, receipt ?? null);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return state();
  }
  app.addHook("onClose", async () => db.close());
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("Cache-Control", "no-store")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      )
      .header("X-Content-Type-Options", "nosniff");
    const host = req.headers.host ?? "";
    if (
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      (req.headers.origin && req.headers.origin !== `http://${host}`) ||
      (req.method !== "GET" && req.headers["x-local"] !== "1")
    )
      return reply.code(403).send({ error: "Bare lokal tilgang." });
  });
  app.setErrorHandler((error, _req, reply) => {
    const conflict = error instanceof Error && error.message === "Konflikt";
    reply
      .code(conflict ? 409 : 400)
      .send({
        error: conflict
          ? "Data er endret i et annet vindu. Last inn siden på nytt."
          : "Ugyldig grunnlag. Kontroller felter, filformat og periode.",
      });
  });
  app.get("/api/state", async () => state());
  app.post("/api/save", async (req) => {
    const { book, revision } = z
      .object({ book: bookSchema, revision: version })
      .parse(req.body);
    if (
      books().some(
        (b) =>
          b.id !== book.id &&
          b.org &&
          b.org === book.org &&
          b.year === book.year,
      )
    )
      throw Error("Duplikat");
    return record(revision, book.id, "Lagret", JSON.stringify(book));
  });
  app.post("/api/restore", async (req) => {
    const { backup, revision } = z
      .object({
        backup: z.strictObject({ format: z.literal(1), book: bookSchema }),
        revision: version,
      })
      .parse(req.body);
    const b = backup.book;
    const match = books().find(
      (x) => x.org === b.org && x.year === b.year && x.org,
    );
    if (match) b.id = match.id;
    else if (
      books().some(
        (x) => x.id === b.id && (x.org !== b.org || x.year !== b.year),
      )
    )
      b.id = crypto.randomUUID();
    return record(revision, b.id, "Gjenopprettet", JSON.stringify(b));
  });
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer" },
    (_req, body, done) => done(null, body),
  );
  app.post("/api/import", async (req) => {
    const { format, year, org } = z
      .object({
        format: z.string(),
        year: z.coerce.number().int(),
        org: z.string(),
      })
      .parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw Error();
    return readAccounts(req.body, format, year, org);
  });
  app.post("/api/lookup", async (req, reply) => {
    const { org } = z.object({ org: z.string() }).parse(req.body);
    try {
      return await lookup(org);
    } catch {
      return reply
        .code(400)
        .send({
          error:
            "Fant ikke aksjeselskapet. Kontroller nummeret eller fyll inn manuelt.",
        });
    }
  });
  app.get("/api/prefill", async () => testServices.prefill());
  app.post("/api/test", async (req) => {
    const {
      id,
      revision: expected,
      service,
      confirmed,
    } = z
      .object({
        id: z.uuid(),
        revision: version,
        service: z.enum(["tax", "accounts", "shares"]),
        confirmed: z.boolean(),
      })
      .parse(req.body);
    const all = books(),
      b = all.find((x) => x.id === id);
    if (!b || expected !== revision()) throw Error("Konflikt");
    const test = await testServices.validate(
      b,
      all.find((x) => x.org === b.org && x.year === b.year - 1),
      service,
      confirmed,
    );
    return {
      ...test,
      state: test.receipt
        ? record(
            expected,
            id,
            `Testkvittering · ${service}`,
            undefined,
            JSON.stringify(test.receipt),
          )
        : undefined,
    };
  });
  if (serve) app.register(files, { root: resolve("dist") });
  return app;
}
