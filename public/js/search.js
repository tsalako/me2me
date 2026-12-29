(() => {
  const input = document.getElementById("search-input");
  if (!input) return;

  const topics = document.getElementById("topics-section");
  const section = document.getElementById("search-results");
  const summary = document.getElementById("search-summary");
  const list = document.getElementById("search-list");

  let timer;
  let request;

  function renderResult(result) {
    const text = document.createElement("span");
    text.className = "search-snippet";
    text.append(
      ...result.snippet.map((piece) => {
        if (!piece.match) return piece.text;
        const mark = document.createElement("mark");
        mark.textContent = piece.text;
        return mark;
      })
    );

    const title = document.createElement("span");
    title.className = "search-topic";
    title.textContent = result.topicTitle;

    const meta = document.createElement("span");
    meta.className = "subtle-text";
    meta.textContent = [result.dateLabel, result.modeLabel, result.visibility].join(" · ");

    const link = document.createElement("a");
    link.className = "topic-list-item search-result";
    link.href = result.path;
    link.append(title, text, meta);
    return link;
  }

  function show(message, results = []) {
    summary.textContent = message;
    list.replaceChildren(...results.map(renderResult));
  }

  async function search() {
    const query = input.value.trim();
    request?.abort();

    topics.classList.toggle("hidden", Boolean(query));
    section.classList.toggle("hidden", !query);
    // Kept after the # so coming back from a post restores the search. Browsers
    // never send that part to the server.
    history.replaceState(null, "", query ? `#q=${encodeURIComponent(query)}` : "/");

    if (query.length < 2) return show("Type at least 2 characters.");

    const current = new AbortController();
    request = current;
    summary.textContent = "Searching…";

    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
        signal: current.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");

      const { total, results } = data;
      if (!total) show(`Nothing found for “${query}”.`);
      else if (total > results.length) show(`${total} posts. Showing the newest ${results.length}.`, results);
      else show(`${total} ${total === 1 ? "post" : "posts"}`, results);
    } catch (err) {
      if (!current.signal.aborted) show(`Search didn't work. (${err.message})`);
    }
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, input.value.trim() ? 300 : 0);
  });

  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(timer);
    search();
    // Puts a phone's keyboard away, so the results are visible.
    input.blur();
  });

  const saved = new URLSearchParams(window.location.hash.slice(1)).get("q");
  // Set even when empty: browsers may refill the box by themselves.
  input.value = saved || "";
  if (saved) search();
})();
