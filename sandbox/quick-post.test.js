import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;
let cookie;

before(async () => {
  sandbox = await startSandbox({ appPort: 3400, loginPort: 3401, dbPort: 54332, quiet: true });
  cookie = await sandbox.createSessionCookie(sandbox.data.owner);
});

after(() => sandbox?.stop());

async function quickPage() {
  const res = await fetch(`${sandbox.appUrl}/quick`, { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);
  const html = await res.text();
  const options = [...html.matchAll(/<option\s+value="([^"]+)"[^>]*?(selected)?\s*>/g)];
  return {
    topicIds: options.map((match) => match[1]),
    selected: options.filter((match) => match[2]).map((match) => match[1]),
  };
}

test("offers only your topics, starting on the one last posted to", async () => {
  const { visitors, empty, long, mixed } = sandbox.data.topics;

  for (const [topic, mode] of [[empty, "live"], [mixed, "minutes"]]) {
    const res = await fetch(`${sandbox.appUrl}/api/topics/${topic.id}/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ content: "hi", mode, tags: "One, two", entryDate: "2026-01-02" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).entry.tags.map((tag) => tag.name).sort(), ["one", "two"]);
    assert.deepEqual((await quickPage()).selected, [topic.id]);
  }

  // Touching another topic without posting to it changes nothing.
  await sandbox.prisma.topic.update({ where: { id: long.id }, data: { updatedAt: new Date() } });
  const page = await quickPage();
  assert.deepEqual(page.selected, [mixed.id]);
  assert.equal(page.topicIds.length, 3);
  assert.ok(!page.topicIds.includes(visitors.id));
});

test("asks signed-out people to sign in", async () => {
  const res = await fetch(`${sandbox.appUrl}/quick`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/");
});
