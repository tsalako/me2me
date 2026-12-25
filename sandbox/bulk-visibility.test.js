import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;
let cookies;

before(async () => {
  sandbox = await startSandbox({ appPort: 3200, loginPort: 3201, dbPort: 54330, quiet: true });
  cookies = {
    owner: await sandbox.createSessionCookie(sandbox.data.owner),
    visitor: await sandbox.createSessionCookie(sandbox.data.visitor),
  };
});

after(() => sandbox?.stop());

function entriesOf(topic) {
  return sandbox.prisma.entry.findMany({ where: { topicId: topic.id }, orderBy: { id: "asc" } });
}

function setVisibility(topic, body, cookie = cookies.owner) {
  return fetch(`${sandbox.appUrl}/api/topics/${topic.id}/entries/visibility`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function assertRejected(status, topic, body, cookie) {
  const topics = Object.values(sandbox.data.topics);
  const before = await Promise.all(topics.map(entriesOf));
  assert.equal((await setVisibility(topic, body, cookie)).status, status);
  assert.deepEqual(await Promise.all(topics.map(entriesOf)), before);
}

test("changes only the selected posts, and only their visibility", async () => {
  const { mixed } = sandbox.data.topics;
  for (const visibility of ["private", "public"]) {
    const before = await entriesOf(mixed);
    const ids = before.slice(0, 6).map((entry) => entry.id);

    assert.equal((await setVisibility(mixed, { visibility, entryIds: ids })).status, 200);

    assert.deepEqual(
      await entriesOf(mixed),
      before.map((entry) => (ids.includes(entry.id) ? { ...entry, visibility } : entry))
    );
  }
});

test("visitors stop seeing posts made private", async () => {
  const { long } = sandbox.data.topics;
  const entryIds = (await entriesOf(long)).map((entry) => entry.id);
  const countVisible = async () => {
    const res = await fetch(`${sandbox.appUrl}/t/${long.id}-${long.slug}?mode=live`, {
      headers: { Cookie: cookies.visitor },
    });
    const html = await res.text();
    assert.doesNotMatch(html, /data-entry-select|id="bulk-bar"/);
    return html.split("data-entry-id=").length - 1;
  };

  await setVisibility(long, { visibility: "public", entryIds });
  assert.equal(await countVisible(), 60);
  await setVisibility(long, { visibility: "private", entryIds });
  assert.equal(await countVisible(), 0);
});

test("rejects anyone but the owner", async () => {
  const { mixed } = sandbox.data.topics;
  const entryIds = (await entriesOf(mixed)).map((entry) => entry.id);
  await assertRejected(403, mixed, { visibility: "public", entryIds }, cookies.visitor);
  await assertRejected(401, mixed, { visibility: "public", entryIds }, null);
});

test("changes nothing if any post is missing or belongs to another topic", async () => {
  const { mixed, visitors } = sandbox.data.topics;
  const own = (await entriesOf(mixed)).map((entry) => entry.id);
  const [foreign] = await entriesOf(visitors);
  for (const visibility of ["public", "private"]) {
    await assertRejected(409, mixed, { visibility, entryIds: [...own, foreign.id] });
    await assertRejected(409, mixed, { visibility, entryIds: [...own, "missing"] });
  }
});

test("rejects bad input instead of guessing", async () => {
  const { mixed } = sandbox.data.topics;
  const entryIds = (await entriesOf(mixed)).map((entry) => entry.id);
  await assertRejected(400, mixed, { entryIds });
  await assertRejected(400, mixed, { visibility: "Private", entryIds });
  await assertRejected(400, mixed, { visibility: "private", entryIds: [] });
  await assertRejected(400, mixed, { visibility: "private" });
  await assertRejected(400, mixed, { visibility: "private", entryIds: [{ not: "x" }] });
});

test("accepts a very large selection", async () => {
  const { mixed } = sandbox.data.topics;
  const entryIds = Array.from({ length: 5000 }, () => crypto.randomUUID());
  // 409, not 500: the request was read and the unknown ids were refused.
  await assertRejected(409, mixed, { visibility: "private", entryIds });
});
