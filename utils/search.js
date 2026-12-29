import { decryptContent } from "./crypto.js";
import { markdownToText } from "./markdown.js";

const SNIPPET_BEFORE = 60;
const SNIPPET_LENGTH = 200;

// Phones type curly apostrophes and computers straight ones; treat them alike.
// Must not change the length, since positions are used on the original text.
function normalizeQuotes(text) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
}

function toPattern(word) {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Cuts out the part of the text around the first match, split into pieces so
// the page can highlight matches without handling HTML.
function buildSnippet(text, anyWord) {
  const first = Math.max(normalizeQuotes(text).search(anyWord), 0);
  let start = Math.max(first - SNIPPET_BEFORE, 0);
  // Start on a whole word where possible.
  if (start > 0) start = Math.min(text.indexOf(" ", start) + 1 || start, first);
  const end = Math.min(start + SNIPPET_LENGTH, text.length);

  const cut = text.slice(start, end);
  const pieces = [];
  let position = 0;
  for (const match of normalizeQuotes(cut).matchAll(anyWord)) {
    if (match.index > position) pieces.push({ text: cut.slice(position, match.index) });
    position = match.index + match[0].length;
    pieces.push({ text: cut.slice(match.index, position), match: true });
  }
  if (position < cut.length) pieces.push({ text: cut.slice(position) });

  if (start > 0) pieces.unshift({ text: "…" });
  if (end < text.length) pieces.push({ text: "…" });
  return pieces;
}

// Posts are encrypted, so the database can't search them. This decrypts them in
// memory and keeps the ones containing every word, in the order given.
export function searchEntries(entries, query, limit) {
  const words = [...new Set(normalizeQuotes(query).split(/\s+/).filter(Boolean).map(toPattern))];
  if (!words.length) return { total: 0, results: [] };

  const patterns = words.map((word) => new RegExp(word, "iu"));
  // Longest first, so "gardening" is highlighted whole when "garden" is also searched.
  const anyWord = new RegExp(words.sort((a, b) => b.length - a.length).join("|"), "giu");

  const matches = [];
  for (const entry of entries) {
    let content;
    try {
      content = decryptContent(entry);
    } catch (err) {
      // One damaged post shouldn't break search for all the others.
      console.error(`[search] Could not decrypt entry ${entry.id}`);
      continue;
    }
    const text = normalizeQuotes(content);
    if (patterns.every((pattern) => pattern.test(text))) matches.push({ entry, content });
  }

  return {
    total: matches.length,
    results: matches.slice(0, limit).map(({ entry, content }) => {
      const plain = markdownToText(content);
      // A match may only be in the markdown itself, such as a link's address.
      const visible = normalizeQuotes(plain).search(anyWord) >= 0;
      return { entry, snippet: buildSnippet(visible ? plain : content, anyWord) };
    }),
  };
}
