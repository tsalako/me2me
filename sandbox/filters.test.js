import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;
let cookies;
let entries;

before(async () => {
  sandbox = await startSandbox({ appPort: 3800, loginPort: 3801, dbPort: 54336, quiet: true });
  cookies = {
    owner: await sandbox.createSessionCookie(sandbox.data.owner),
    visitor: await sandbox.createSessionCookie(sandbox.data.visitor),
  };

  const topicId = sandbox.data.topics.mixed.id;
  // A private post with a heart, from back when it was public.
  const hidden = await sandbox.prisma.entry.findFirst({
    where: { topicId, mode: "live", visibility: "private" },
  });
  await sandbox.prisma.heart.create({
    data: { entryId: hidden.id, userId: sandbox.data.visitor.id },
  });
  entries = await sandbox.prisma.entry.findMany({
    where: { topicId, mode: "live" },
    include: { hearts: true, entryTags: { include: { tag: true } } },
  });
});

after(() => sandbox?.stop());

async function open(query, who = "owner") {
  const { mixed } = sandbox.data.topics;
  const res = await fetch(`${sandbox.appUrl}/t/${mixed.id}-${mixed.slug}?mode=live${query}`, {
    headers: { Cookie: cookies[who] },
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  return {
    html,
    query: new URL(res.url).search,
    ids: [...html.matchAll(/data-entry-id="([^"]+)"/g)].map((match) => match[1]).sort(),
  };
}

function idsWhere(matches) {
  const ids = entries.filter(matches).map((entry) => entry.id).sort();
  assert.ok(ids.length > 0 && ids.length < entries.length);
  return ids;
}

const hasTag = (entry, slug) => entry.entryTags.some((et) => et.tag.slug === slug);

test("owners can filter by visibility, hearts and tag, alone or together", async () => {
  for (const visibility of ["public", "private"]) {
    assert.deepEqual(
      (await open(`&visibility=${visibility}`)).ids,
      idsWhere((entry) => entry.visibility === visibility)
    );
  }
  assert.deepEqual((await open("&hearted=1")).ids, idsWhere((entry) => entry.hearts.length));
  assert.deepEqual(
    (await open("&visibility=private&tag=garden")).ids,
    idsWhere((entry) => entry.visibility === "private" && hasTag(entry, "garden"))
  );
  assert.deepEqual(
    (await open("&visibility=public&hearted=1&tag=bike")).ids,
    idsWhere((e) => e.visibility === "public" && e.hearts.length && hasTag(e, "bike"))
  );
});

test("visitors filter by their own hearts and never reach private posts", async () => {
  const { visitor } = sandbox.data;
  const mine = await open("&hearted=1", "visitor");
  assert.deepEqual(
    mine.ids,
    idsWhere((e) => e.visibility === "public" && e.hearts.some((h) => h.userId === visitor.id))
  );

  const tried = await open("&visibility=private", "visitor");
  assert.equal(tried.query, "?mode=live");
  assert.deepEqual(tried.ids, idsWhere((entry) => entry.visibility === "public"));
  assert.doesNotMatch(tried.html, /[&;]visibility=/);
});

test("ignores filter values it doesn't know", async () => {
  const page = await open("&visibility=secret&hearted=maybe&visibility=x");
  assert.equal(page.query, "?mode=live");
  assert.equal(page.ids.length, entries.length);
});
