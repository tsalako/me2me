import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;
let cookies;

before(async () => {
  sandbox = await startSandbox({ appPort: 3700, loginPort: 3701, dbPort: 54335, quiet: true });
  const { owner, visitor, friend } = sandbox.data;
  cookies = {
    owner: await sandbox.createSessionCookie(owner),
    visitor: await sandbox.createSessionCookie(visitor),
    friend: await sandbox.createSessionCookie(friend),
  };
});

after(() => sandbox?.stop());

async function send(method, path, cookie) {
  const res = await fetch(sandbox.appUrl + path, { method, headers: cookie ? { Cookie: cookie } : {} });
  return res.status;
}

async function card(topic, entry, cookie) {
  const res = await fetch(`${sandbox.appUrl}/t/${topic.id}-${topic.slug}?mode=${entry.mode}`, {
    headers: { Cookie: cookie },
  });
  const html = await res.text();
  return html.split("<article").find((part) => part.includes(`data-entry-id="${entry.id}"`));
}

function findEntry(topic, visibility) {
  return sandbox.prisma.entry.findFirst({
    where: { topicId: topic.id, visibility, hearts: { none: {} } },
  });
}

test("each person counts once, and only the owner sees the count", async () => {
  const { long } = sandbox.data.topics;
  const entry = await findEntry(long, "public");
  const path = `/api/entries/${entry.id}/heart`;

  assert.doesNotMatch(await card(long, entry, cookies.owner), /heart/);
  for (const who of ["visitor", "visitor", "friend"]) {
    assert.equal(await send("PUT", path, cookies[who]), 200);
  }
  assert.match(await card(long, entry, cookies.owner), /aria-label="2 hearts"/);

  const seenByVisitor = await card(long, entry, cookies.visitor);
  assert.match(seenByVisitor, /data-entry-heart[^>]*aria-pressed="true"/);
  assert.doesNotMatch(seenByVisitor, /heart-count|2 hearts/);

  assert.equal(await send("DELETE", path, cookies.visitor), 200);
  assert.equal(await send("DELETE", path, cookies.visitor), 200);
  assert.match(await card(long, entry, cookies.owner), /aria-label="1 heart"/);
  assert.match(await card(long, entry, cookies.visitor), /aria-pressed="false"/);

  // Hearting is not an edit.
  assert.deepEqual(await sandbox.prisma.entry.findUnique({ where: { id: entry.id } }), entry);
});

test("refuses hearts on private posts, your own posts, and when signed out", async () => {
  const { long } = sandbox.data.topics;
  const open = await findEntry(long, "public");
  const hidden = await findEntry(long, "private");
  const before = await sandbox.prisma.heart.count();

  assert.equal(await send("PUT", `/api/entries/${hidden.id}/heart`, cookies.visitor), 404);
  assert.equal(await send("PUT", `/api/entries/missing/heart`, cookies.visitor), 404);
  assert.equal(await send("PUT", `/api/entries/${open.id}/heart`, cookies.owner), 403);
  assert.equal(await send("PUT", `/api/entries/${open.id}/heart`), 401);
  assert.equal(await sandbox.prisma.heart.count(), before);
});

test("only the owner can delete a topic, and only that topic goes", async () => {
  const { prisma, data } = sandbox;
  const { mixed, long, empty, visitors } = data.topics;
  const path = `/api/topics/${mixed.id}`;
  const others = { topicId: { not: mixed.id } };
  const [topicCount, otherEntries] = [
    await prisma.topic.count(),
    await prisma.entry.findMany({ where: others, orderBy: { id: "asc" } }),
  ];

  assert.equal(await send("DELETE", path), 401);
  assert.equal(await send("DELETE", path, cookies.visitor), 403);
  assert.equal(await prisma.topic.count(), topicCount);

  assert.equal(await send("DELETE", path, cookies.owner), 200);
  assert.equal(await send("DELETE", path, cookies.owner), 404);
  assert.deepEqual(
    (await prisma.topic.findMany()).map((topic) => topic.id).sort(),
    [long.id, empty.id, visitors.id].sort()
  );
  assert.deepEqual(await prisma.entry.findMany({ orderBy: { id: "asc" } }), otherEntries);
  assert.equal(await prisma.heart.count({ where: { entry: { topicId: mixed.id } } }), 0);
});
