// Suggests existing tags while typing in a comma-separated tag input.
//   getOptions()  tag names to offer, best first
//   getSelected() tags already added outside the input (optional)
//   onPick(name)  called with the chosen tag; by default it is put in the input
window.attachTagSuggestions = (input, { getOptions, getSelected = () => [], onPick }) => {
  const MAX_TAGS = 5; // Same limit as the server.
  const MAX_SHOWN = 8;

  const list = document.createElement("div");
  list.className = "tag-suggestions hidden";
  list.id = `${input.id}-suggestions`;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Tags used in this topic");
  input.after(list);

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);

  let activeIndex = -1;

  const normalize = (value) => value.trim().toLowerCase().replace(/\s+/g, " ");

  function setActive(index) {
    activeIndex = index;
    Array.from(list.children).forEach((option, i) => {
      option.classList.toggle("active", i === index);
      option.setAttribute("aria-selected", String(i === index));
    });
    const active = list.children[index];
    if (active) input.setAttribute("aria-activedescendant", active.id);
    else input.removeAttribute("aria-activedescendant");
  }

  function show(names) {
    list.replaceChildren(
      ...names.map((name, i) => {
        const option = document.createElement("span");
        option.id = `${list.id}-${i}`;
        option.className = "tag-pill";
        option.setAttribute("role", "option");
        option.textContent = name;
        return option;
      })
    );
    list.classList.toggle("hidden", !names.length);
    input.setAttribute("aria-expanded", String(names.length > 0));
    setActive(-1);
  }

  function refresh() {
    if (document.activeElement !== input || input.readOnly) return show([]);

    const parts = input.value.split(",").map(normalize);
    const typed = parts.pop();
    const used = new Set([...getSelected(), ...parts.filter(Boolean)]);
    if (used.size >= MAX_TAGS) return show([]);

    const matches = getOptions().filter(
      (name) => !used.has(name) && name !== typed && name.includes(typed)
    );
    // Stable sort: tags starting with the text first, otherwise keep the order.
    matches.sort((a, b) => b.startsWith(typed) - a.startsWith(typed));
    show(matches.slice(0, MAX_SHOWN));
  }

  function pick(name) {
    if (onPick) {
      onPick(name);
    } else {
      const before = input.value.split(",").slice(0, -1).map((part) => part.trim());
      input.value = `${[...before.filter(Boolean), name].join(", ")}, `;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  input.addEventListener("focus", refresh);
  input.addEventListener("click", refresh);
  input.addEventListener("input", refresh);
  input.addEventListener("blur", () => show([]));

  // Capture, so choosing or closing wins over the page's own key handling.
  input.addEventListener(
    "keydown",
    (event) => {
      const count = list.children.length;
      if (!count || event.isComposing) return;

      if (event.key === "ArrowDown") {
        setActive((activeIndex + 1) % count);
      } else if (event.key === "ArrowUp") {
        setActive(activeIndex <= 0 ? count - 1 : activeIndex - 1);
      } else if (event.key === "Enter" && activeIndex >= 0) {
        pick(list.children[activeIndex].textContent);
      } else if (event.key === "Escape") {
        show([]);
      } else {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );

  // Keep focus in the input, so tapping a tag doesn't close the list first.
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    event.preventDefault();
    const option = event.target.closest("[role=option]");
    if (option) pick(option.textContent);
  });
};
