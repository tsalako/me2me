// A disposable copy of me2me: its own Postgres, made-up data, no Google login.
//
// Nothing here reads your .env or connects anywhere but 127.0.0.1. Every setting
// the app needs is set below, and values that are already set win over .env.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import EmbeddedPostgres from "embedded-postgres";
import { PrismaClient } from "@prisma/client";
import { seed } from "./seed.js";

const sandboxDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(sandboxDir);

function assertPortFree(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", () =>
      reject(new Error(`Port ${port} is in use. Is another sandbox still running?`))
    );
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
}

function run(args, env, stdio) {
  return spawn(process.execPath, args, {
    cwd: sandboxDir, // Not the repo root, so the app does not find .env at all.
    env: { ...process.env, ...env },
    stdio,
  });
}

function runToCompletion(args, env) {
  return new Promise((resolve, reject) => {
    const child = run(args, env, ["ignore", "pipe", "pipe"]);
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(output))));
  });
}

async function waitForApp(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error("The app exited while starting.");
    const ok = await fetch(`${url}/healthz`).then((res) => res.ok, () => false);
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The app did not start in time.");
}

export async function startSandbox({
  appPort = 3100,
  loginPort = 3101,
  dbPort = 54329,
  quiet = false,
} = {}) {
  for (const port of [appPort, loginPort, dbPort]) await assertPortFree(port);

  const appUrl = `http://localhost:${appPort}`;
  const databaseUrl = `postgresql://sandbox:sandbox@127.0.0.1:${dbPort}/me2me_sandbox`;
  const secret = crypto.randomBytes(32).toString("hex");
  const env = {
    DATABASE_URL: databaseUrl,
    SESSION_DATABASE_URL: databaseUrl,
    SESSION_DATABASE_SSL: "disable",
    SESSION_SECRET: secret,
    CONTENT_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
    GOOGLE_CLIENT_ID: "sandbox-has-no-google-login",
    KEEP_ALIVE_URL: appUrl,
    APP_BASE_URL: appUrl,
    APP_TIMEZONE: "America/Los_Angeles",
    NODE_ENV: "development",
    PORT: String(appPort),
  };

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "me2me-sandbox-"));
  await fs.chmod(tempDir, 0o755);
  const dbLog = [];
  const db = new EmbeddedPostgres({
    databaseDir: path.join(tempDir, "db"),
    port: dbPort,
    user: "sandbox",
    password: "sandbox",
    persistent: false,
    // C always exists; the library asks for en_US.UTF-8, which some machines lack.
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--lc-messages=C"],
    // Postgres refuses to run as root, which is what cloud containers use.
    createPostgresUser: process.getuid?.() === 0,
    onLog: (message) => dbLog.push(message),
    onError: (message) => dbLog.push(String(message)),
  });

  let prisma;
  let app;
  let login;

  async function stop() {
    login?.close();
    login?.closeAllConnections();
    if (app && app.exitCode === null && app.signalCode === null) {
      await new Promise((resolve) => {
        app.once("exit", resolve);
        app.kill();
      });
    }
    await prisma?.$disconnect();
    // Ctrl+C reaches Postgres directly too, and stop() hangs if it already exited.
    if (db.process?.exitCode === null && db.process.signalCode === null) await db.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  try {
    try {
      await db.initialise();
      await db.start();
    } catch (err) {
      throw new Error(`The sandbox database did not start. ${err ?? ""}\n${dbLog.join("")}`);
    }
    await db.createDatabase("me2me_sandbox");

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$executeRaw`CREATE EXTENSION IF NOT EXISTS citext`;
    await runToCompletion(
      [
        path.join(root, "node_modules/prisma/build/index.js"),
        "db",
        "push",
        "--skip-generate",
        `--schema=${path.join(root, "prisma/schema.prisma")}`,
      ],
      env
    );
    // Same table connect-pg-simple makes; it is needed before the first login.
    await prisma.$executeRaw`
      CREATE TABLE "user_sessions" (
        "sid" varchar PRIMARY KEY, "sess" json NOT NULL, "expire" timestamp(6) NOT NULL
      )`;

    process.env.CONTENT_ENCRYPTION_KEY = env.CONTENT_ENCRYPTION_KEY;
    const data = await seed(prisma);

    // Stands in for Google login by writing a session row. This lives outside
    // the app on purpose, so the app itself has no way to skip sign-in.
    async function createSessionCookie(user) {
      const sid = crypto.randomBytes(24).toString("base64url");
      const maxAge = 1000 * 60 * 60 * 24;
      const expires = new Date(Date.now() + maxAge);
      const sess = JSON.stringify({
        cookie: { originalMaxAge: maxAge, expires, httpOnly: true, path: "/", sameSite: "lax" },
        userId: user.id,
      });
      await prisma.$executeRaw`
        INSERT INTO "user_sessions" ("sid", "sess", "expire")
        VALUES (${sid}, ${sess}::json, ${expires})`;
      const signature = crypto
        .createHmac("sha256", secret)
        .update(sid)
        .digest("base64")
        .replace(/=+$/, "");
      return `me2me.sid=${encodeURIComponent(`s:${sid}.${signature}`)}`;
    }

    app = run([path.join(root, "app.js")], env, quiet ? "ignore" : "inherit");
    await waitForApp(appUrl, app);

    const sharedPath = `/t/${data.topics.mixed.id}-${data.topics.mixed.slug}?mode=live`;
    login = http.createServer(async (req, res) => {
      try {
        const destinations = {
          "/as/owner": [data.owner, "/"],
          "/as/visitor": [data.visitor, sharedPath],
        };
        const match = destinations[req.url];
        if (match) {
          const cookie = await createSessionCookie(match[0]);
          res.writeHead(302, {
            "Set-Cookie": `${cookie}; Path=/; HttpOnly; SameSite=Lax`,
            Location: appUrl + match[1],
          });
          return res.end();
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!DOCTYPE html><html lang="en"><meta name="viewport" content="width=device-width">
<title>me2me sandbox</title><link rel="stylesheet" href="${appUrl}/css/style.css">
<main class="landing-page"><section class="card landing-card">
<h1>me2me sandbox</h1>
<p class="subtitle">Made-up posts in a temporary database. Nothing here touches your real data.</p>
<div class="topic-list">
<a class="button primary" href="/as/owner">sign in as owner</a>
<a class="button" href="/as/visitor">view shared topic as a visitor</a>
</div>
</section></main></html>`);
      } catch (err) {
        res.writeHead(500).end(String(err));
      }
    });
    await new Promise((resolve, reject) => {
      login.once("error", reject);
      login.listen(loginPort, "127.0.0.1", resolve);
    });

    return {
      appUrl,
      loginUrl: `http://localhost:${loginPort}`,
      prisma,
      data,
      createSessionCookie,
      stop,
    };
  } catch (err) {
    await stop();
    throw err;
  }
}
