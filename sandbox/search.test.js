import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;
let cookies;

before(async () => {
  sandbox = await startSandbox({ appPort: 3900, loginPort: 3901, dbPort: 54337, quiet: true });
  cookies = {
    owner: await sandbox.createSessionCookie(sandbox.data.owner),
    visitor: await sandbox.createSessionCookie(sandbox.data.visitor),
  };
  const contents = [
    "The **zebra** crossing & a <b>tag</b>\nnext line",
    "Zebras don’t mind (much) 100% [link](https://example.com/hidden-okapi)",
    `${"long ".repeat(100)}needle ${"tail ".repeat(100)}`,
  ];
  for (const content of contents) {
    const res = await post(`/api/topics/${sandbox.data.topics.empty.id}/entries`, {
      content,
      mode: "live",
      visibility: "private",
    });
    assert.equal(res.status, 200);
  }
});

after(() => sandbox?.stop());

function post(path, body, cookie = cookies.owner) {
  return fetch(sandbox.appUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function search(query, who) {
  const res = await post("/api/search", { query }, cookies[who || "owner"]);
  assert.equal(res.status, 200);
  const data = await res.json();
  return {
    ...data,
    texts: data.results.map(({ snippet }) => snippet.map((piece) => piece.text).join("")),
    marks: data.results.map(({ snippet }) => snippet.filter((p) => p.match).map((p) => p.text)),
  };
}

test("finds parts of words in any case, across topics and modes", async () => {
  const garden = await search("GARDEN");
  assert.deepEqual(new Set(garden.results.map((result) => result.modeLabel)), new Set(["live thread", "minutes"]));
  assert.deepEqual((await search("zebra")).marks, [["Zebra"], ["zebra"]]);
  assert.equal((await search("zebra mind")).total, 1);
  assert.equal((await search("zebra garden")).total, 0);
});

test("handles punctuation, curly apostrophes, formatting and links", async () => {
  assert.deepEqual((await search("don't (much) 100%")).marks, [["don’t", "(much)", "100%"]]);
  assert.equal((await search(".*")).total, 0);
  assert.equal((await search("okapi")).total, 1);
  assert.equal((await search("crossing")).texts[0], "The zebra crossing & a tag next line");
  const [text] = (await search("needle")).texts;
  assert.ok(text.startsWith("…") && text.endsWith("…") && text.length < 210);
});

test("limits long lists but reports the full count", async () => {
  const notes = await search("made-up book");
  assert.equal(notes.total, 60);
  assert.equal(notes.results.length, 50);
});

test("never searches other people's topics", async () => {
  assert.equal((await search("belongs to the visitor", "visitor")).total, 1);
  assert.equal((await search("belongs to the visitor")).total, 0);
  // Not even public posts in a topic shared with them.
  assert.equal((await search("garden", "visitor")).total, 0);
  assert.equal((await post("/api/search", { query: "garden" }, null)).status, 401);
  assert.equal((await post("/api/search", { query: " g " })).status, 400);
});
