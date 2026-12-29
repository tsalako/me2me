(() => {
  const page = document.querySelector("[data-topic-page]");
  if (!page) return;

  const topicId = page.dataset.topicId;
  const mode = page.dataset.mode;

  const feed = document.getElementById("feed");
  const topicTopbar = document.getElementById("topic-topbar");
  const controlsToggle = document.getElementById("topic-controls-toggle");
  const readerModeBtn = document.getElementById("reader-mode-btn");
  const composer = document.getElementById("composer");
  const composerOpenBtn = document.getElementById("composer-open-btn");
  const composerCloseBtn = document.getElementById("composer-close-btn");
  const topicSelect = document.getElementById("topic-select");
  const newTopicInlineBtn = document.getElementById("new-topic-inline-btn");
  const form = document.getElementById("entry-form");
  const textarea = document.getElementById("entry-content");
  const formStatus = document.getElementById("form-status");
  const visibilityInput = document.getElementById("visibility-input");
  const visibilityToggle = document.getElementById("visibility-toggle");
  const editingEntryIdInput = document.getElementById("editing-entry-id");
  const editingRow = document.getElementById("editing-row");
  const cancelEditBtn = document.getElementById("cancel-edit-btn");
  const submitBtn = document.getElementById("submit-btn");
  const minutesDateInput = document.getElementById("entry-date");
  const minutesDateWrap = document.getElementById("minutes-date-wrap");
  const liveEditDateInput = document.getElementById("live-edit-date");
  const liveEditDateWrap = document.getElementById("live-edit-date-wrap");
  const tagInput = document.getElementById("tag-input");
  const tagPillList = document.getElementById("tag-pill-list");
  const tagsInput = document.getElementById("tags-input");

  const selectModeBtn = document.getElementById("select-mode-btn");
  const bulkBar = document.getElementById("bulk-bar");
  const bulkCount = document.getElementById("bulk-count");
  const bulkSelectAllBtn = document.getElementById("bulk-select-all-btn");
  const bulkStatus = document.getElementById("bulk-status");
  const bulkVisibilityBtns = document.querySelectorAll("[data-bulk-visibility]");

  let currentTags = [];
  let savingEntry = false;

  function setControlsOpen(isOpen) {
    topicTopbar?.classList.toggle("controls-open", isOpen);
    controlsToggle?.setAttribute("aria-expanded", String(isOpen));
    if (controlsToggle) {
      controlsToggle.textContent = isOpen ? "hide" : "controls";
    }
  }

  function setReaderMode(isReading) {
    page.classList.toggle("is-reader-mode", isReading);
    readerModeBtn?.setAttribute("aria-pressed", String(isReading));
    if (readerModeBtn) {
      readerModeBtn.textContent = isReading ? "exit" : "read";
    }
    if (isReading) {
      setSelectMode(false);
      setControlsOpen(false);
      composer?.classList.add("is-collapsed");
    }
  }

  function setComposerOpen(isOpen, shouldFocus = false) {
    composer?.classList.toggle("is-collapsed", !isOpen);
    if (isOpen) {
      setReaderMode(false);
      if (shouldFocus) {
        requestAnimationFrame(() => textarea?.focus());
      }
    }
  }

  controlsToggle?.addEventListener("click", () => {
    setReaderMode(false);
    setControlsOpen(!topicTopbar?.classList.contains("controls-open"));
  });

  readerModeBtn?.addEventListener("click", () => {
    setReaderMode(!page.classList.contains("is-reader-mode"));
  });

  composerOpenBtn?.addEventListener("click", () => {
    setComposerOpen(true, true);
  });

  composerCloseBtn?.addEventListener("click", () => {
    setComposerOpen(false);
  });

  if (topicSelect) {
    topicSelect.addEventListener("change", () => {
      window.location.href = topicSelect.value;
    });
  }

  newTopicInlineBtn?.addEventListener("click", async () => {
    const title = window.prompt("New topic title:");
    if (!title) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;

    try {
      const res = await fetch("/api/topics", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: trimmedTitle }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create topic.");
      }

      window.location.href = data.path;
    } catch (err) {
      formStatus.textContent = err.message || "Failed to create topic.";
    }
  });

  const deleteTopicBtn = document.getElementById("delete-topic-btn");

  deleteTopicBtn?.addEventListener("click", async () => {
    const { title } = deleteTopicBtn.dataset;
    const postCount = Number(deleteTopicBtn.dataset.postCount);

    if (postCount) {
      const answer = window.prompt(
        `Delete "${title}" and ${postCount === 1 ? "its 1 post" : `all ${postCount} of its posts`}, ` +
          "including live thread, minutes and private posts? This can't be undone.\n\n" +
          'Type "delete" to confirm.'
      );
      if (answer === null) return;
      if (answer.trim().toLowerCase() !== "delete") {
        window.alert("Nothing was deleted.");
        return;
      }
    } else if (!window.confirm(`Delete "${title}"? It has no posts.`)) {
      return;
    }

    deleteTopicBtn.disabled = true;
    try {
      const res = await fetch(`/api/topics/${topicId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete topic.");
      window.location.replace("/");
    } catch (err) {
      deleteTopicBtn.disabled = false;
      window.alert(err.message || "Failed to delete topic.");
    }
  });

  // Hearts, for people the topic is shared with.
  feed?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-entry-heart]");
    if (!btn || btn.disabled) return;

    const hearted = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(hearted));
    btn.disabled = true;

    try {
      const entryId = btn.closest(".entry-card").dataset.entryId;
      const res = await fetch(`/api/entries/${entryId}/heart`, {
        method: hearted ? "PUT" : "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
    } catch (err) {
      btn.setAttribute("aria-pressed", String(!hearted));
      window.alert(`Your heart wasn't saved. (${err.message})`);
    } finally {
      btn.disabled = false;
    }
  });

  function setVisibility(value) {
    if (!visibilityInput) return;

    visibilityInput.value = value;
    visibilityToggle?.querySelectorAll("[data-visibility]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.visibility === value);
    });
  }

  visibilityToggle?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-visibility]");
    if (!btn) return;
    setVisibility(btn.dataset.visibility);
  });

  function syncTagsInput() {
    if (tagsInput) {
      tagsInput.value = currentTags.join(", ");
    }
  }

  function renderTagPills() {
    if (!tagPillList) return;

    tagPillList.innerHTML = "";

    currentTags.forEach((tag) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "tag-pill removable";
      pill.textContent = tag;

      const remove = document.createElement("span");
      remove.className = "tag-pill-remove";
      remove.textContent = "×";
      pill.appendChild(remove);

      pill.addEventListener("click", () => {
        currentTags = currentTags.filter((t) => t !== tag);
        renderTagPills();
        syncTagsInput();
      });

      tagPillList.appendChild(pill);
    });
  }

  function addTagsFromInput(rawValue) {
    const parts = String(rawValue || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    for (const part of parts) {
      if (!currentTags.includes(part)) {
        currentTags.push(part);
      }
    }

    currentTags = currentTags.slice(0, 5);
    renderTagPills();
    syncTagsInput();
  }

  if (tagInput) {
    window.attachTagSuggestions(tagInput, {
      getOptions: () => JSON.parse(tagInput.dataset.suggestions),
      getSelected: () => currentTags,
      onPick: (name) => {
        const before = tagInput.value.split(",").slice(0, -1);
        addTagsFromInput([...before, name].join(","));
        tagInput.value = "";
      },
    });
  }

  tagInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTagsFromInput(tagInput.value);
      tagInput.value = "";
    }
  });

  tagInput?.addEventListener("blur", () => {
    if (tagInput.value.trim()) {
      addTagsFromInput(tagInput.value);
      tagInput.value = "";
    }
  });

  function resetComposer() {
    if (!editingEntryIdInput || !textarea || !submitBtn) return;

    editingEntryIdInput.value = "";
    textarea.value = "";
    submitBtn.textContent = "post";
    editingRow?.classList.add("hidden");
    cancelEditBtn?.classList.add("hidden");
    composerCloseBtn?.classList.remove("hidden");
    formStatus.textContent = "";
    setVisibility("public");

    currentTags = [];
    renderTagPills();
    syncTagsInput();
    if (tagInput) tagInput.value = "";

    liveEditDateWrap?.classList.add("hidden");
    if (mode === "minutes") {
      minutesDateWrap?.classList.remove("hidden");
      // Back to today, rather than the date of the post just edited.
      if (minutesDateInput) minutesDateInput.value = minutesDateInput.defaultValue;
    }
  }

  function startEditFromCard(card) {
    if (!editingEntryIdInput || !textarea || !submitBtn || savingEntry) return;

    const id = card.dataset.entryId;
    const sourceEl = card.querySelector(".entry-source");
    const content = sourceEl ? JSON.parse(sourceEl.textContent || "\"\"") : "";
    const visibility = card.dataset.entryVisibility || "public";
    const entryDate = card.dataset.entryDate || "";
    let tagData = [];

    try {
      tagData = card.dataset.entryTags ? JSON.parse(card.dataset.entryTags) : [];
    } catch (err) {
      tagData = [];
    }

    editingEntryIdInput.value = id;
    textarea.value = content;
    submitBtn.textContent = "save";
    editingRow?.classList.remove("hidden");
    cancelEditBtn?.classList.remove("hidden");
    composerCloseBtn?.classList.add("hidden");
    setVisibility(visibility);

    currentTags = tagData.map((tag) => tag.name);
    renderTagPills();
    syncTagsInput();

    if (mode === "minutes") {
      minutesDateWrap?.classList.remove("hidden");
      if (minutesDateInput) minutesDateInput.value = entryDate || minutesDateInput.value;
    }

    if (mode === "live") {
      liveEditDateWrap?.classList.remove("hidden");
      if (liveEditDateInput) liveEditDateInput.value = entryDate || "";
    }

    setComposerOpen(true);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  }

  cancelEditBtn?.addEventListener("click", () => {
    if (savingEntry) return;
    resetComposer();
    setComposerOpen(false);
  });

  // --- Updating the feed without reloading the page ------------------------

  let latestRefresh = 0;
  let refreshPending = false;

  function cardList() {
    return Array.from(feed.querySelectorAll(".entry-card"));
  }

  function findCard(entryId) {
    return cardList().find((card) => card.dataset.entryId === entryId);
  }

  function offsetInFeed(card) {
    return card.getBoundingClientRect().top - feed.getBoundingClientRect().top;
  }

  // Remembers where a visible post sits, and returns a function that puts it
  // back there once the posts have been replaced.
  function holdScrollPosition(changedId) {
    const before = cardList();
    const previousId = (cards, id) =>
      cards[cards.findIndex((card) => card.dataset.entryId === id) - 1]?.dataset.entryId;

    const visible = before
      .filter((card) => {
        const top = offsetInFeed(card);
        return top < feed.clientHeight && top + card.offsetHeight > 0;
      })
      .map((card) => ({ id: card.dataset.entryId, top: offsetInFeed(card) }));
    const changedPrevious = previousId(before, changedId);
    const scrollTop = feed.scrollTop;

    return () => {
      const after = cardList();
      // Follow the changed post, unless a new date moved it somewhere else.
      const stayed =
        after.some((card) => card.dataset.entryId === changedId) &&
        previousId(after, changedId) === changedPrevious;
      const anchor =
        (stayed && visible.find(({ id }) => id === changedId)) ||
        visible.find(({ id }) => id !== changedId && findCard(id));

      feed.scrollTop = scrollTop;
      if (anchor) feed.scrollTop += offsetInFeed(findCard(anchor.id)) - anchor.top;
    };
  }

  // Swaps in the posts and tag filters as the server now renders them, so
  // dates, tags and filters never have to be worked out twice.
  async function refreshFeed(changedId) {
    const refresh = ++latestRefresh;
    refreshPending = true;

    try {
      const res = await fetch(window.location.href, { cache: "no-store" });
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      if (refresh !== latestRefresh) return; // A newer one is on its way.

      const newFeed = doc.getElementById("feed");
      if (!res.ok || !newFeed) throw new Error("Could not load the topic.");

      const restoreScrollPosition = holdScrollPosition(changedId);
      feed.replaceChildren(...newFeed.childNodes);

      for (const id of ["tag-filters", "select-mode-btn"]) {
        const current = document.getElementById(id);
        const updated = doc.getElementById(id);
        current.classList.toggle("hidden", updated.classList.contains("hidden"));
        if (id === "tag-filters") current.replaceChildren(...updated.childNodes);
      }
      deleteTopicBtn.dataset.postCount = doc.getElementById("delete-topic-btn").dataset.postCount;
      tagInput.dataset.suggestions = doc.getElementById("tag-input").dataset.suggestions;

      restoreScrollPosition();
      renderSelection();
    } finally {
      if (refresh === latestRefresh) refreshPending = false;
    }
  }

  function closeAllMenus() {
    document.querySelectorAll("[data-entry-menu]").forEach((menu) => {
      menu.classList.add("hidden");
    });
  }

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-entry-menu-trigger]");
    const menu = event.target.closest("[data-entry-menu]");

    if (trigger) {
      const card = trigger.closest(".entry-card");
      const targetMenu = card?.querySelector("[data-entry-menu]");
      const wasHidden = targetMenu?.classList.contains("hidden");
      closeAllMenus();
      if (targetMenu && wasHidden) targetMenu.classList.remove("hidden");
      return;
    }

    if (!menu) {
      closeAllMenus();
    }
  });

  feed?.addEventListener("click", async (event) => {
    const editBtn = event.target.closest("[data-entry-edit]");
    const deleteBtn = event.target.closest("[data-entry-delete]");

    if (editBtn) {
      const card = editBtn.closest(".entry-card");
      closeAllMenus();
      if (card) startEditFromCard(card);
      return;
    }

    if (deleteBtn) {
      const card = deleteBtn.closest(".entry-card");
      const entryId = card?.dataset.entryId;
      if (!entryId) return;

      closeAllMenus();

      const confirmed = window.confirm("Delete this entry?");
      if (!confirmed) return;

      try {
        const res = await fetch(`/api/entries/${entryId}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to delete entry.");

        card?.remove();
        if (editingEntryIdInput.value === entryId) resetComposer();
        formStatus.textContent = "Entry deleted.";
        // Tidies up day headings and tag filters; the post is already gone.
        refreshFeed().catch(() => {});
      } catch (err) {
        formStatus.textContent = err.message || "Failed to delete entry.";
      }
    }
  });

  // --- Bulk visibility -----------------------------------------------------

  let bulkSaving = false;

  function entryCheckboxes() {
    return Array.from(feed?.querySelectorAll("[data-entry-select]") || []);
  }

  function selectedCards() {
    return entryCheckboxes()
      .filter((box) => box.checked)
      .map((box) => box.closest(".entry-card"));
  }

  function renderSelection() {
    const boxes = entryCheckboxes();
    const count = boxes.filter((box) => box.checked).length;

    boxes.forEach((box) => {
      box.disabled = bulkSaving;
      box.closest(".entry-card").classList.toggle("is-selected", box.checked);
    });
    if (bulkCount) bulkCount.textContent = `${count} selected`;
    if (bulkSelectAllBtn) {
      bulkSelectAllBtn.textContent = count && count === boxes.length ? "clear all" : "select all";
      bulkSelectAllBtn.disabled = bulkSaving;
    }
    bulkVisibilityBtns.forEach((btn) => {
      btn.disabled = bulkSaving || !count;
    });
  }

  function setSelectMode(isSelecting) {
    if (!bulkBar || isSelecting === page.classList.contains("is-selecting")) return;

    page.classList.toggle("is-selecting", isSelecting);
    bulkBar.classList.toggle("hidden", !isSelecting);
    // Hidden, not reset, so a half-written post survives.
    composer?.classList.toggle("hidden", isSelecting);
    if (selectModeBtn) {
      selectModeBtn.textContent = isSelecting ? "done selecting" : "select posts";
    }
    bulkStatus.textContent = "";
    entryCheckboxes().forEach((box) => {
      box.checked = false;
    });
    renderSelection();
    closeAllMenus();
  }

  selectModeBtn?.addEventListener("click", () => {
    const isSelecting = !page.classList.contains("is-selecting");
    if (isSelecting) {
      setReaderMode(false);
      setControlsOpen(false);
    }
    setSelectMode(isSelecting);
  });

  document.getElementById("bulk-done-btn")?.addEventListener("click", () => {
    setSelectMode(false);
  });

  bulkSelectAllBtn?.addEventListener("click", () => {
    const boxes = entryCheckboxes();
    const shouldCheck = !boxes.every((box) => box.checked);
    boxes.forEach((box) => {
      box.checked = shouldCheck;
    });
    bulkStatus.textContent = "";
    renderSelection();
  });

  // While selecting, a click anywhere on a post toggles it.
  feed?.addEventListener("click", (event) => {
    if (!page.classList.contains("is-selecting") || bulkSaving) return;
    if (event.target.closest("a, [data-entry-select]")) return;

    const box = event.target.closest(".entry-card")?.querySelector("[data-entry-select]");
    if (!box) return;
    box.checked = !box.checked;
    bulkStatus.textContent = "";
    renderSelection();
  });

  feed?.addEventListener("change", (event) => {
    if (!event.target.matches("[data-entry-select]")) return;
    bulkStatus.textContent = "";
    renderSelection();
  });

  async function applyBulkVisibility(visibility) {
    const cards = selectedCards();
    if (bulkSaving || !cards.length) return;

    const newlyPublic = cards.filter((card) => card.dataset.entryVisibility !== "public").length;
    if (visibility === "public" && newlyPublic) {
      const confirmed = window.confirm(
        `Make ${newlyPublic} private ${newlyPublic === 1 ? "post" : "posts"} public? ` +
          "Anyone with the link to this topic will be able to read them."
      );
      if (!confirmed) return;
    }

    bulkSaving = true;
    bulkStatus.textContent = "Saving…";
    renderSelection();

    try {
      const res = await fetch(`/api/topics/${topicId}/entries/visibility`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visibility,
          entryIds: cards.map((card) => card.dataset.entryId),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update posts.");

      cards.forEach((card) => {
        card.dataset.entryVisibility = visibility;
        card.querySelector(".visibility-badge").textContent = visibility;
        card.querySelector("[data-entry-select]").checked = false;
        // Otherwise saving a post left open in the editor would undo this.
        if (editingEntryIdInput?.value === card.dataset.entryId) setVisibility(visibility);
      });
      // Drop posts that no longer match a public/private filter. Also, a refresh
      // that started before this change would undo it on screen.
      if (page.dataset.visibilityFilter || refreshPending) refreshFeed().catch(() => {});
      bulkStatus.textContent = `${cards.length} ${cards.length === 1 ? "post is" : "posts are"} now ${visibility}.`;
    } catch (err) {
      bulkStatus.textContent = err.message || "Failed to update posts.";
    } finally {
      bulkSaving = false;
      renderSelection();
    }
  }

  bulkVisibilityBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyBulkVisibility(btn.dataset.bulkVisibility));
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!textarea || !visibilityInput || !editingEntryIdInput || savingEntry) return;

    formStatus.textContent = "";

    const content = textarea.value.trim();
    if (!content) {
      formStatus.textContent = "Post content is required.";
      return;
    }

    const editingId = editingEntryIdInput.value;
    const isUpdate = !!editingId;

    const payload = {
      content,
      visibility: visibilityInput.value,
      mode,
      tags: currentTags,
    };

    if (mode === "minutes" && minutesDateInput?.value) {
      payload.entryDate = minutesDateInput.value;
    }

    if (mode === "live" && isUpdate && liveEditDateInput?.value) {
      payload.entryDate = liveEditDateInput.value;
    }

    savingEntry = true;
    submitBtn.disabled = true;
    // Read-only rather than disabled, which would close a phone's keyboard.
    textarea.readOnly = true;
    formStatus.textContent = "Saving…";

    let savedId;
    try {
      const res = await fetch(
        isUpdate ? `/api/entries/${editingId}` : `/api/topics/${topicId}/entries`,
        {
          method: isUpdate ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed.");

      savedId = data.entry.id;
    } catch (err) {
      formStatus.textContent = err.message || "Something went wrong.";
      return;
    } finally {
      savingEntry = false;
      submitBtn.disabled = false;
      textarea.readOnly = false;
    }

    resetComposer();
    formStatus.textContent = isUpdate ? "Saved." : "Posted.";
    if (isUpdate) setComposerOpen(false);
    else textarea.focus();

    try {
      await refreshFeed(savedId);
    } catch (err) {
      setComposerOpen(true);
      formStatus.textContent = "Saved, but the page couldn't update. Refresh to see it.";
      return;
    }

    if (isUpdate) return;
    const card = findCard(savedId);
    if (!card) {
      formStatus.textContent = "Posted. Your filters are hiding it.";
    } else {
      // Bring the new post into view, scrolling only as far as needed.
      const top = offsetInFeed(card);
      const below = top + card.offsetHeight + 12 - feed.clientHeight;
      if (top < 0) feed.scrollTop += top;
      else if (below > 0) feed.scrollTop += Math.min(top, below);
    }
  });

  function scrollFeedToBottom() {
    if (!feed) return;
    requestAnimationFrame(() => {
      feed.scrollTop = feed.scrollHeight;
    });
  }

  // Search results link to one post, as #post-<id>.
  function scrollFeedToLinkedPost() {
    requestAnimationFrame(() => {
      const card = findCard(window.location.hash.slice("#post-".length));
      if (card) feed.scrollTop += offsetInFeed(card) - 12;
    });
  }

  const isLinkedToPost =
    window.location.hash.startsWith("#post-") &&
    Boolean(findCard(window.location.hash.slice("#post-".length)));

  if (isLinkedToPost) {
    scrollFeedToLinkedPost();
    window.addEventListener("load", scrollFeedToLinkedPost);
  } else if (mode === "live") {
    scrollFeedToBottom();
    window.addEventListener("load", scrollFeedToBottom);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;

    setSelectMode(false);
    setReaderMode(false);
    setControlsOpen(false);
    if (!editingEntryIdInput?.value) {
      setComposerOpen(false);
    }
  });

  setVisibility("public");
  renderTagPills();
  syncTagsInput();
})();
