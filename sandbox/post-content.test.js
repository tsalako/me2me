import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startSandbox } from "./sandbox.js";

let sandbox;

before(async () => {
  sandbox = await startSandbox({ appPort: 3300, loginPort: 3301, dbPort: 54331, quiet: true });
});

after(() => sandbox?.stop());

test("post content cannot inject HTML, and the edit form gets the exact text", async () => {
  const { owner, visitor, topics } = sandbox.data;
  const content =
    'a </script><img src=x onerror=alert(1)> <!-- <script> \\u003c "quoted" & é\nline two';

  const ownerCookie = await sandbox.createSessionCookie(owner);
  const created = await fetch(`${sandbox.appUrl}/api/topics/${topics.empty.id}/entries`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: ownerCookie },
    body: JSON.stringify({ content, visibility: "public", mode: "live" }),
  });
  assert.equal(created.status, 200);

  const render = async (cookie) => {
    const res = await fetch(
      `${sandbox.appUrl}/t/${topics.empty.id}-${topics.empty.slug}?mode=live`,
      { headers: { Cookie: cookie } }
    );
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-entry-id=/);
    assert.doesNotMatch(html, /<img/i);
    return html;
  };

  const source = /class="entry-source">(.*?)<\/script>/s;
  const ownerHtml = await render(ownerCookie);
  assert.equal(JSON.parse(ownerHtml.match(source)[1]), content);

  const visitorHtml = await render(await sandbox.createSessionCookie(visitor));
  assert.doesNotMatch(visitorHtml, source);
});
