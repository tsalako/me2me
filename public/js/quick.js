(() => {
  const page = document.querySelector("[data-quick-page]");
  const form = document.getElementById("quick-form");
  if (!page || !form) return;

  const topicSelect = document.getElementById("quick-topic");
  const textarea = document.getElementById("quick-content");
  const dateWrap = document.getElementById("quick-date-wrap");
  const dateInput = document.getElementById("quick-date");
  const tagsInput = document.getElementById("quick-tags");
  const submitBtn = document.getElementById("quick-submit");
  const status = document.getElementById("quick-status");
  const openTopicLink = document.getElementById("quick-open-topic");
  const postedSection = document.getElementById("quick-posted");
  const postedList = document.getElementById("quick-posted-list");

  // Per user, so a draft never shows up for someone else on a shared browser.
  const draftKey = `me2me.quick-draft.${page.dataset.userId}`;

  let mode = "live";
  let visibility = "public";
  let dateChosen = false;
  let saving = false;

  function topicUrl() {
    return `${topicSelect.selectedOptions[0].dataset.path}?mode=${mode}`;
  }

  function topicTags() {
    return JSON.parse(topicSelect.selectedOptions[0].dataset.tags);
  }

  function markActive(attribute, value) {
    form.querySelectorAll(`[data-quick-${attribute}]`).forEach((btn) => {
      const isActive = btn.getAttribute(`data-quick-${attribute}`) === value;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }

  function render() {
    markActive("mode", mode);
    markActive("visibility", visibility);
    dateWrap.classList.toggle("hidden", mode !== "minutes");
    openTopicLink.href = topicUrl();
  }

  // This page may stay open past midnight, so "today" can't be fixed at load.
  function refreshToday() {
    if (dateChosen) return;
    dateInput.value = new Intl.DateTimeFormat("en-CA", {
      timeZone: page.dataset.timeZone,
    }).format(new Date());
  }

  // Storage can be unavailable (private browsing); posting still works then.
  function saveDraft() {
    try {
      if (!textarea.value.trim()) return localStorage.removeItem(draftKey);
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          content: textarea.value,
          topicId: topicSelect.value,
          mode,
          visibility,
          tags: tagsInput.value,
          date: dateChosen ? dateInput.value : "",
        })
      );
    } catch (err) {
      /* no draft */
    }
  }

  function restoreDraft() {
    let draft;
    try {
      draft = JSON.parse(localStorage.getItem(draftKey));
    } catch (err) {
      return;
    }
    if (!draft?.content) return;

    // Everything comes back together: a private draft must not return as public.
    textarea.value = draft.content;
    tagsInput.value = draft.tags || "";
    mode = draft.mode === "minutes" ? "minutes" : "live";
    visibility = draft.visibility === "private" ? "private" : "public";
    if (draft.date) {
      dateInput.value = draft.date;
      dateChosen = true;
    }
    if (Array.from(topicSelect.options).some((option) => option.value === draft.topicId)) {
      topicSelect.value = draft.topicId;
    }
    status.textContent = "Picked up your unsent draft.";
  }

  function addPosted(post) {
    const text = document.createElement("span");
    text.className = "quick-posted-text";
    text.textContent = post.content;

    const meta = document.createElement("span");
    meta.className = "subtle-text";
    meta.textContent = [post.topicTitle, post.modeLabel, post.visibility].join(" · ");

    const link = document.createElement("a");
    link.className = "topic-list-item";
    link.href = post.url;
    link.append(text, meta);

    const item = document.createElement("li");
    item.append(link);
    postedList.prepend(item);
    postedSection.classList.remove("hidden");
  }

  form.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-quick-mode], [data-quick-visibility]");
    if (!btn || saving) return;
    if (btn.dataset.quickMode) {
      mode = btn.dataset.quickMode;
      refreshToday();
    } else {
      visibility = btn.dataset.quickVisibility;
    }
    render();
    saveDraft();
  });

  topicSelect.addEventListener("change", () => {
    render();
    saveDraft();
  });

  dateInput.addEventListener("change", () => {
    dateChosen = Boolean(dateInput.value);
    refreshToday();
    saveDraft();
  });

  textarea.addEventListener("input", () => {
    status.textContent = "";
    saveDraft();
  });
  tagsInput.addEventListener("input", saveDraft);
  window.attachTagSuggestions(tagsInput, { getOptions: topicTags });
  document.addEventListener("visibilitychange", refreshToday);

  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;

    const content = textarea.value.trim();
    if (!content) {
      status.textContent = "Write something first.";
      textarea.focus();
      return;
    }

    refreshToday();
    const post = {
      content,
      visibility,
      topicTitle: topicSelect.selectedOptions[0].textContent.trim(),
      modeLabel: mode === "live" ? "live thread" : "minutes",
      url: topicUrl(),
    };

    saving = true;
    submitBtn.disabled = true;
    topicSelect.disabled = true;
    // Read-only rather than disabled, which would close a phone's keyboard.
    textarea.readOnly = true;
    tagsInput.readOnly = true;
    status.textContent = "Posting…";

    try {
      const res = await fetch(`/api/topics/${topicSelect.value}/entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          mode,
          visibility,
          tags: tagsInput.value,
          ...(mode === "minutes" ? { entryDate: dateInput.value } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");

      // Offer tags that are new to this topic from the next post on.
      const names = data.entry.tags.map((tag) => tag.name);
      topicSelect.selectedOptions[0].dataset.tags = JSON.stringify([
        ...new Set([...topicTags(), ...names]),
      ]);

      textarea.value = "";
      tagsInput.value = "";
      saveDraft();
      addPosted(post);
      status.textContent = `Posted to ${post.topicTitle}.`;
    } catch (err) {
      status.textContent = `Not posted, but your text is still here. (${err.message})`;
    } finally {
      saving = false;
      submitBtn.disabled = false;
      topicSelect.disabled = false;
      textarea.readOnly = false;
      tagsInput.readOnly = false;
      textarea.focus();
    }
  });

  restoreDraft();
  render();
  textarea.focus();
})();
