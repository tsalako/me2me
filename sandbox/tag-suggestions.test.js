import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;

before(async () => {
  sandbox = await startSandbox({ appPort: 3500, loginPort: 3501, dbPort: 54333, quiet: true });
});

after(() => sandbox?.stop());

async function getPage(path, user) {
  const cookie = await sandbox.createSessionCookie(user);
  const res = await fetch(sandbox.appUrl + path, { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);
  return (await res.text()).replaceAll("&#34;", '"');
}

// The seeded mixed topic, counting live and minutes together.
const mixedTags = '["garden","bike","money","shopping"]';

test("a topic suggests its own tags from both modes, most used first", async () => {
  const { owner, topics } = sandbox.data;
  for (const mode of ["live", "minutes"]) {
    const html = await getPage(`/t/${topics.mixed.id}-${topics.mixed.slug}?mode=${mode}`, owner);
    assert.ok(html.includes(`data-suggestions="${mixedTags}"`));
  }
});

test("quick post has each topic's own tags", async () => {
  const { owner, topics } = sandbox.data;
  const html = await getPage("/quick", owner);
  const tagsOf = (topic) => html.match(new RegExp(`value="${topic.id}"\\s+data-tags="(.*?\\])"`))[1];
  assert.equal(tagsOf(topics.mixed), mixedTags);
  assert.equal(tagsOf(topics.long), '["favorites"]');
  assert.equal(tagsOf(topics.empty), "[]");
});

test("visitors are not sent tags used only on private posts", async () => {
  const { visitor, topics } = sandbox.data;
  const html = await getPage(`/t/${topics.mixed.id}-${topics.mixed.slug}?mode=live`, visitor);
  assert.ok(html.includes("garden"));
  assert.ok(!html.includes("money"));
  assert.ok(!html.includes("data-suggestions"));
});
