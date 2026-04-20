// ─── SavePack popup.js ─────────────────────────────────────────────────────

// ── Storage helpers ──────────────────────────────────────────────────────────

async function loadData() {
  const result = await browser.storage.local.get(["packs", "packGroups"]);
  return {
    packs: result.packs || [],
    packGroups: result.packGroups || []
  };
}

async function saveData() {
  await browser.storage.local.set({ packs, packGroups });
}

function newPack(name, tags = []) {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    tags: tags.map(t => t.trim()).filter(Boolean),
    starred: false,
    created: Date.now(),
    links: []
  };
}

function newLink(url, title) {
  return { id: crypto.randomUUID(), url, title: title || url, starred: false, added: Date.now() };
}

function newPackGroup(name) {
  return { id: crypto.randomUUID(), name: name.trim(), packIds: [], collapsed: false };
}

// ── State ────────────────────────────────────────────────────────────────────

let packs = [];
let packGroups = [];
let searchQuery = "";
let openPackIds = new Set();
let pendingLinks = [];
let renamingPackId = null;
let renamingGroupId = null;
let tabPickerTargetPackId = null;
let pendingGroupId = null;

// ── Render helpers ───────────────────────────────────────────────────────────

function highlight(text, query) {
  if (!query) return escHtml(text);
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escHtml(text).replace(new RegExp(`(${escaped})`, "gi"), "<mark>$1</mark>");
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function faviconUrl(url) {
  try {
    const u = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32`;
  } catch { return null; }
}

// ── DOM helpers ──────────────────────────────────────────────────────────────
// Avoid dynamic innerHTML (flagged by AMO validator). Build elements in JS.

// Safe alternative to `el.innerHTML = highlight(text, query)`.
// highlight() only ever produces: escaped text + <mark>...</mark> wrapping.
// We parse it here via Range so the validator sees no innerHTML assignment
// on elements that contain user data.
function setHighlight(el, text, query) {
  el.textContent = "";
  if (!query) {
    el.textContent = text;
    return;
  }
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escaped})`, "gi");
  let last = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      el.appendChild(document.createTextNode(text.slice(last, match.index)));
    }
    el.appendChild(mkEl("mark", { text: match[1] }));
    last = match.index + match[1].length;
  }
  if (last < text.length) {
    el.appendChild(document.createTextNode(text.slice(last)));
  }
}

function mkEl(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v);
  }
  for (const child of children) {
    if (child == null) continue;
    el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return el;
}

const NS = "http://www.w3.org/2000/svg";
function mkSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// Named SVG icons — returns an <svg> element.
const ICONS = {
  chevronRight() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2.5", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("polyline", { points: "9 18 15 12 9 6" }));
    return s;
  },
  star(filled) {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: filled ? "currentColor" : "none", stroke: "currentColor", "stroke-width": "2" });
    s.appendChild(mkSvgEl("polygon", { points: "12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" }));
    return s;
  },
  pencil() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("path", { d: "M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" }));
    s.appendChild(mkSvgEl("path", { d: "M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" }));
    return s;
  },
  download() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }));
    s.appendChild(mkSvgEl("polyline", { points: "7 10 12 15 17 10" }));
    s.appendChild(mkSvgEl("line", { x1: "12", y1: "15", x2: "12", y2: "3" }));
    return s;
  },
  trash() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("polyline", { points: "3 6 5 6 21 6" }));
    s.appendChild(mkSvgEl("path", { d: "M19 6l-1 14H6L5 6" }));
    s.appendChild(mkSvgEl("path", { d: "M10 11v6" }));
    s.appendChild(mkSvgEl("path", { d: "M14 11v6" }));
    s.appendChild(mkSvgEl("path", { d: "M9 6V4h6v2" }));
    return s;
  },
  externalLink() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" }));
    s.appendChild(mkSvgEl("polyline", { points: "15 3 21 3 21 9" }));
    s.appendChild(mkSvgEl("line", { x1: "10", y1: "14", x2: "21", y2: "3" }));
    return s;
  },
  window() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }));
    s.appendChild(mkSvgEl("line", { x1: "3", y1: "9", x2: "21", y2: "9" }));
    s.appendChild(mkSvgEl("line", { x1: "9", y1: "21", x2: "9", y2: "9" }));
    return s;
  },
  plus() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("line", { x1: "12", y1: "5", x2: "12", y2: "19" }));
    s.appendChild(mkSvgEl("line", { x1: "5", y1: "12", x2: "19", y2: "12" }));
    return s;
  },
  folder() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("path", { d: "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" }));
    return s;
  },
  list() {
    const s = mkSvgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    s.appendChild(mkSvgEl("line", { x1: "8", y1: "6", x2: "21", y2: "6" }));
    s.appendChild(mkSvgEl("line", { x1: "8", y1: "12", x2: "21", y2: "12" }));
    s.appendChild(mkSvgEl("line", { x1: "8", y1: "18", x2: "21", y2: "18" }));
    s.appendChild(mkSvgEl("line", { x1: "3", y1: "6", x2: "3.01", y2: "6" }));
    s.appendChild(mkSvgEl("line", { x1: "3", y1: "12", x2: "3.01", y2: "12" }));
    s.appendChild(mkSvgEl("line", { x1: "3", y1: "18", x2: "3.01", y2: "18" }));
    return s;
  }
};

// ── renderLink ───────────────────────────────────────────────────────────────

function renderLink(link, packId, query) {
  const item = document.createElement("div");
  item.className = "link-item";
  item.dataset.linkId = link.id;
  item.dataset.packId = packId;

  // Build favicon + fallback via DOM (no inline onerror — blocked by CSP).
  const favicon = faviconUrl(link.url);
  const fallbackEl = mkEl("div", { class: "link-favicon-fallback" });
  if (favicon) {
    const imgEl = mkEl("img", { class: "link-favicon", src: favicon, alt: "" });
    fallbackEl.style.display = "none";
    imgEl.addEventListener("error", () => {
      imgEl.style.display = "none";
      fallbackEl.style.display = "block";
    });
    item.appendChild(imgEl);
  }
  item.appendChild(fallbackEl);

  const titleEl = mkEl("span", { class: "link-title", title: link.url });
  setHighlight(titleEl, link.title, query);

  const starBtn = mkEl("button", {
    class: `btn-icon star-btn${link.starred ? " on" : ""}`,
    "data-action": "star-link",
    title: link.starred ? "Unstar" : "Star"
  }, ICONS.star(link.starred));

  const deleteBtn = mkEl("button", {
    class: "btn-icon",
    "data-action": "delete-link",
    title: "Remove link"
  }, ICONS.trash());

  const actions = mkEl("div", { class: "link-actions" }, starBtn, deleteBtn);
  item.appendChild(titleEl);
  item.appendChild(actions);

  titleEl.addEventListener("click", () => {
    browser.tabs.create({ url: link.url });
  });

  starBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const p = packs.find(p => p.id === packId);
    const l = p?.links.find(l => l.id === link.id);
    if (l) { l.starred = !l.starred; await saveData(); render(); }
  });

  deleteBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const p = packs.find(p => p.id === packId);
    if (p) { p.links = p.links.filter(l => l.id !== link.id); await saveData(); render(); }
  });

  return item;
}

// ── renderPack ───────────────────────────────────────────────────────────────

function renderPack(pack, query) {
  const isOpen = openPackIds.has(pack.id);

  const filteredLinks = query
    ? pack.links.filter(l =>
        l.title.toLowerCase().includes(query) ||
        l.url.toLowerCase().includes(query))
    : pack.links;

  if (query &&
      !pack.name.toLowerCase().includes(query) &&
      filteredLinks.length === 0 &&
      !pack.tags.some(t => t.toLowerCase().includes(query))) {
    return null;
  }

  const card = document.createElement("div");
  card.className = `pack-card${isOpen ? " open" : ""}${pack.starred ? " starred" : ""}`;
  card.dataset.packId = pack.id;

  // ── Build pack header ──
  const nameEl = mkEl("span", { class: "pack-name" });
  setHighlight(nameEl, pack.name, query);

  const tagsEl = mkEl("div", { class: "pack-tags" });
  pack.tags.slice(0, 3).forEach(t => {
    const tag = mkEl("span", { class: "pack-tag" });
    setHighlight(tag, t, query);
    tagsEl.appendChild(tag);
  });

  const starPackBtn = mkEl("button", {
    class: `btn-icon star-btn${pack.starred ? " on" : ""}`,
    "data-action": "star-pack",
    title: pack.starred ? "Unstar" : "Star group"
  }, ICONS.star(pack.starred));

  const renamePackBtn = mkEl("button", { class: "btn-icon", "data-action": "rename-pack", title: "Rename group" }, ICONS.pencil());
  const exportPackBtn = mkEl("button", { class: "btn-icon", "data-action": "export-pack", title: "Export group as JSON" }, ICONS.download());
  const deletePackBtn = mkEl("button", { class: "btn-icon", "data-action": "delete-pack", title: "Delete group" }, ICONS.trash());

  const packActions = mkEl("div", { class: "pack-actions", id: `pack-actions-${pack.id}` },
    starPackBtn, renamePackBtn, exportPackBtn, deletePackBtn);

  const packChevron = ICONS.chevronRight();
  packChevron.setAttribute("class", "pack-chevron");

  const packHeader = mkEl("div", { class: "pack-header" },
    packChevron,
    nameEl,
    ...(pack.tags.length ? [tagsEl] : []),
    mkEl("span", { class: "pack-count", text: String(pack.links.length) }),
    packActions
  );

  const openAllBtn = mkEl("button", { class: "btn-open-all", "data-action": "open-all", title: "Open all links in new tabs" },
    ICONS.externalLink(), document.createTextNode(" Open all"));
  const openWindowBtn = mkEl("button", { class: "btn-open-window", "data-action": "open-window", title: "Open in new window" },
    ICONS.window());
  const addTabBtn = mkEl("button", { class: "btn-add-to-pack", "data-action": "add-tab-to-pack", title: "Add tab(s) to this group" },
    ICONS.plus(), document.createTextNode(" Add tabs"));

  const toolbar = mkEl("div", { class: "pack-toolbar" }, openAllBtn, openWindowBtn, addTabBtn);
  const linksContainer = mkEl("div", { class: "links-container", id: `links-container-${pack.id}` });
  const packLinks = mkEl("div", { class: "pack-links" }, toolbar, linksContainer);

  card.appendChild(packHeader);
  card.appendChild(packLinks);

  // ── Wire events (direct references, no querySelector needed) ──

  packHeader.addEventListener("click", (e) => {
    if (e.target.closest(".pack-actions")) return;
    if (isOpen) openPackIds.delete(pack.id);
    else openPackIds.add(pack.id);
    render();
  });

  starPackBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    pack.starred = !pack.starred;
    await saveData();
    render();
  });

  renamePackBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    renamingPackId = pack.id;
    document.getElementById("rename-pack-name").value = pack.name;
    showModal("modal-rename-pack");
    setTimeout(() => document.getElementById("rename-pack-name").select(), 50);
  });

  deletePackBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!confirm(`Delete group "${pack.name}" and all its ${pack.links.length} links?`)) return;
    packs = packs.filter(p => p.id !== pack.id);
    packGroups.forEach(g => { g.packIds = g.packIds.filter(id => id !== pack.id); });
    openPackIds.delete(pack.id);
    await saveData();
    render();
  });

  exportPackBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    exportPack(pack.id);
  });

  openAllBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (pack.links.length === 0) return;
    browser.runtime.sendMessage({ action: "openLinks", urls: pack.links.map(l => l.url), newWindow: false, packName: pack.name });
  });

  openWindowBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (pack.links.length === 0) return;
    browser.runtime.sendMessage({ action: "openLinks", urls: pack.links.map(l => l.url), newWindow: true, packName: pack.name });
  });

  addTabBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    openTabPickerForPack(pack.id);
  });

  if (isOpen) {
    const linksToShow = query ? filteredLinks : pack.links;
    const sorted = [...linksToShow].sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0));
    if (sorted.length === 0) {
      linksContainer.appendChild(mkEl("p", { class: "pack-empty", text: "No links yet — use Add tabs above." }));
    } else {
      sorted.forEach(link => linksContainer.appendChild(renderLink(link, pack.id, query)));
    }
  }

  return card;
}

// ── renderPackGroup ──────────────────────────────────────────────────────────

function renderPackGroup(group, query) {
  const groupPacks = group.packIds.map(id => packs.find(p => p.id === id)).filter(Boolean);

  if (query) {
    const anyMatch = groupPacks.some(p =>
      p.name.toLowerCase().includes(query) ||
      p.tags.some(t => t.toLowerCase().includes(query)) ||
      p.links.some(l => l.title.toLowerCase().includes(query) || l.url.toLowerCase().includes(query))
    );
    if (!anyMatch) return null;
  }

  const el = document.createElement("div");
  el.className = `pack-group${group.collapsed ? " collapsed" : ""}`;
  el.dataset.groupId = group.id;

  const manageGroupBtn = mkEl("button", { class: "btn-icon", "data-action": "manage-group", title: "Manage groups in container" }, ICONS.list());
  const exportGroupBtn = mkEl("button", { class: "btn-icon", "data-action": "export-group", title: "Export container as JSON" }, ICONS.download());
  const renameGroupBtn = mkEl("button", { class: "btn-icon", "data-action": "rename-group", title: "Rename container" }, ICONS.pencil());
  const deleteGroupBtn = mkEl("button", { class: "btn-icon", "data-action": "delete-group", title: "Delete container (groups kept)" }, ICONS.trash());

  const groupActions = mkEl("div", { class: "group-actions" },
    manageGroupBtn, exportGroupBtn, renameGroupBtn, deleteGroupBtn);

  const chevron = ICONS.chevronRight();
  chevron.setAttribute("class", "group-chevron");
  const folderIcon = ICONS.folder();
  folderIcon.setAttribute("class", "group-icon");

  const groupHeader = mkEl("div", { class: "pack-group-header" },
    chevron,
    folderIcon,
    mkEl("span", { class: "group-name", text: group.name }),
    mkEl("span", { class: "group-count", text: String(groupPacks.length) }),
    groupActions
  );

  const groupBody = mkEl("div", { class: "pack-group-body" });
  el.appendChild(groupHeader);
  el.appendChild(groupBody);

  groupHeader.addEventListener("click", (e) => {
    if (e.target.closest(".group-actions")) return;
    group.collapsed = !group.collapsed;
    saveData();
    render();
  });

  manageGroupBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openAssignPacksModal(group.id);
  });

  exportGroupBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    exportGroup(group.id);
  });

  renameGroupBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    renamingGroupId = group.id;
    document.getElementById("rename-group-name").value = group.name;
    showModal("modal-rename-group");
    setTimeout(() => document.getElementById("rename-group-name").select(), 50);
  });

  deleteGroupBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!confirm(`Delete container "${group.name}"? Groups inside will be kept.`)) return;
    packGroups = packGroups.filter(g => g.id !== group.id);
    await saveData();
    render();
  });

  if (!group.collapsed) {
    groupPacks.forEach(pack => {
      const card = renderPack(pack, query);
      if (card) { card.classList.add("in-group"); groupBody.appendChild(card); }
    });
    if (groupPacks.length === 0) {
      groupBody.appendChild(mkEl("p", { class: "group-empty", text: "No groups in this container — click the list icon to add some." }));
    }
  }

  return el;
}

// ── render ───────────────────────────────────────────────────────────────────

function render() {
  const list = document.getElementById("packs-list");
  const emptyState = document.getElementById("empty-state");
  const query = searchQuery.toLowerCase().trim();

  Array.from(list.children).forEach(el => {
    if (el.id !== "empty-state") el.remove();
  });

  if (packs.length === 0 && packGroups.length === 0) {
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  const groupedPackIds = new Set(packGroups.flatMap(g => g.packIds));

  const sortedPacks = [...packs].sort((a, b) => {
    if (a.starred !== b.starred) return b.starred ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  let count = 0;

  packGroups.forEach(group => {
    const el = renderPackGroup(group, query);
    if (el) { list.appendChild(el); count++; }
  });

  sortedPacks
    .filter(p => !groupedPackIds.has(p.id))
    .forEach(pack => {
      const card = renderPack(pack, query);
      if (card) { list.appendChild(card); count++; }
    });

  if (count === 0 && query) {
    const noResult = document.createElement("div");
    noResult.className = "empty-state";
    const p = document.createElement("p");
    p.appendChild(document.createTextNode("No results for \""));
    p.appendChild(mkEl("strong", { text: query }));
    p.appendChild(document.createTextNode("\""));
    noResult.appendChild(p);
    list.appendChild(noResult);
  }
}

// ── Modals ────────────────────────────────────────────────────────────────────

function showModal(id) { document.getElementById(id).classList.remove("hidden"); }
function hideModal(id) { document.getElementById(id).classList.add("hidden"); }

document.querySelectorAll(".modal-backdrop").forEach(el => {
  el.addEventListener("click", (e) => { if (e.target === el) hideModal(el.id); });
});
document.querySelectorAll("[data-modal]").forEach(btn => {
  btn.addEventListener("click", () => hideModal(btn.dataset.modal));
});

// ── New Pack ──────────────────────────────────────────────────────────────────

document.getElementById("btn-new-pack").addEventListener("click", () => {
  document.getElementById("new-pack-name").value = "";
  document.getElementById("new-pack-tags").value = "";
  pendingGroupId = null;
  showModal("modal-new-pack");
  setTimeout(() => document.getElementById("new-pack-name").focus(), 50);
});

document.getElementById("new-pack-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-create-pack").click();
});

document.getElementById("btn-create-pack").addEventListener("click", async () => {
  const name = document.getElementById("new-pack-name").value.trim();
  if (!name) { document.getElementById("new-pack-name").focus(); return; }
  const rawTags = document.getElementById("new-pack-tags").value;
  const tags = rawTags.split(",").map(t => t.trim()).filter(Boolean);
  const pack = newPack(name, tags);
  packs.push(pack);
  openPackIds.add(pack.id);

  if (pendingLinks.length > 0) {
    pendingLinks.forEach(l => pack.links.push(newLink(l.url, l.title)));
    pendingLinks = [];
  }
  if (pendingGroupId) {
    const g = packGroups.find(g => g.id === pendingGroupId);
    if (g) g.packIds.push(pack.id);
    pendingGroupId = null;
  }

  await saveData();
  hideModal("modal-new-pack");
  render();
});

// ── Rename Pack ───────────────────────────────────────────────────────────────

document.getElementById("rename-pack-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-rename-confirm").click();
});

document.getElementById("btn-rename-confirm").addEventListener("click", async () => {
  const name = document.getElementById("rename-pack-name").value.trim();
  if (!name || !renamingPackId) return;
  const pack = packs.find(p => p.id === renamingPackId);
  if (pack) { pack.name = name; await saveData(); }
  renamingPackId = null;
  hideModal("modal-rename-pack");
  render();
});

// ── New Pack Group ────────────────────────────────────────────────────────────

document.getElementById("btn-new-group").addEventListener("click", () => {
  document.getElementById("new-group-name").value = "";
  showModal("modal-new-group");
  setTimeout(() => document.getElementById("new-group-name").focus(), 50);
});

document.getElementById("new-group-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-create-group").click();
});

document.getElementById("btn-create-group").addEventListener("click", async () => {
  const name = document.getElementById("new-group-name").value.trim();
  if (!name) { document.getElementById("new-group-name").focus(); return; }
  const group = newPackGroup(name);
  packGroups.push(group);
  await saveData();
  hideModal("modal-new-group");
  render();
  openAssignPacksModal(group.id);
});

// ── Rename Pack Group ─────────────────────────────────────────────────────────

document.getElementById("rename-group-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-rename-group-confirm").click();
});

document.getElementById("btn-rename-group-confirm").addEventListener("click", async () => {
  const name = document.getElementById("rename-group-name").value.trim();
  if (!name || !renamingGroupId) return;
  const group = packGroups.find(g => g.id === renamingGroupId);
  if (group) { group.name = name; await saveData(); }
  renamingGroupId = null;
  hideModal("modal-rename-group");
  render();
});

// ── Assign packs to group modal ───────────────────────────────────────────────

function openAssignPacksModal(groupId) {
  const group = packGroups.find(g => g.id === groupId);
  if (!group) return;
  document.getElementById("assign-group-title").textContent = `Groups in "${group.name}"`;

  const listEl = document.getElementById("assign-packs-list");
  listEl.innerHTML = "";
  const groupedElsewhere = new Set(
    packGroups.filter(g => g.id !== groupId).flatMap(g => g.packIds)
  );
  const available = packs.filter(p => !groupedElsewhere.has(p.id));

  if (available.length === 0) {
    const msg = mkEl("p", { text: "No ungrouped groups available. Create a new group first." });
    msg.style.cssText = "color:var(--fg-dim);font-size:12px;padding:8px 0";
    listEl.appendChild(msg);
  } else {
    available.forEach(pack => {
      const checked = group.packIds.includes(pack.id);
      const item = document.createElement("label");
      item.className = "assign-item";

      const checkbox = mkEl("input", { type: "checkbox", class: "assign-checkbox", value: pack.id });
      if (checked) checkbox.checked = true;

      item.appendChild(checkbox);
      item.appendChild(mkEl("span", { class: "assign-pack-name", text: pack.name }));
      item.appendChild(mkEl("span", { class: "assign-pack-count", text: `${pack.links.length} links` }));
      listEl.appendChild(item);
    });
  }

  listEl.dataset.groupId = groupId;
  showModal("modal-assign-packs");
}

document.getElementById("btn-assign-confirm").addEventListener("click", async () => {
  const listEl = document.getElementById("assign-packs-list");
  const groupId = listEl.dataset.groupId;
  const group = packGroups.find(g => g.id === groupId);
  if (!group) return;
  const checked = Array.from(listEl.querySelectorAll(".assign-checkbox:checked")).map(cb => cb.value);
  group.packIds = checked;
  await saveData();
  hideModal("modal-assign-packs");
  render();
});

// ── Search ────────────────────────────────────────────────────────────────────

const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");

searchInput.addEventListener("input", () => {
  searchQuery = searchInput.value;
  searchClear.classList.toggle("hidden", !searchQuery);
  render();
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  searchQuery = "";
  searchClear.classList.add("hidden");
  render();
  searchInput.focus();
});

// ── Tab Picker (multi-select with container/group support) ────────────────────

async function openTabPickerForPack(packId) {
  tabPickerTargetPackId = packId;
  await buildTabPickerModal();
}

async function openTabPickerGlobal() {
  tabPickerTargetPackId = null;
  await buildTabPickerModal();
}

async function buildTabPickerModal() {
  const allTabs = await browser.tabs.query({ currentWindow: true });
  const validTabs = allTabs.filter(t => t.url && !t.url.startsWith("about:"));

  // Group tabs by container (cookieStoreId)
  const containerMap = new Map();
  for (const tab of validTabs) {
    const cid = tab.cookieStoreId || "firefox-default";
    if (!containerMap.has(cid)) {
      let name = "Default";
      let color = null;
      if (cid !== "firefox-default" && browser.contextualIdentities) {
        try {
          const ci = await browser.contextualIdentities.get(cid);
          name = ci.name;
          color = ci.colorCode;
        } catch (_) {}
      }
      containerMap.set(cid, { name, color, tabs: [] });
    }
    containerMap.get(cid).tabs.push(tab);
  }

  const tabList = document.getElementById("tab-picker-list");
  tabList.innerHTML = "";

  const hasContainers = containerMap.size > 1 ||
    (containerMap.size === 1 && ![...containerMap.keys()].includes("firefox-default"));

  for (const [cid, { name, color, tabs }] of containerMap) {
    if (hasContainers) {
      const header = document.createElement("div");
      header.className = "tab-group-header";

      const dot = document.createElement("span");
      dot.className = color ? "container-dot" : "container-dot default-dot";
      if (color) dot.style.background = color;

      const selectAllBtn = mkEl("button", { class: "btn-select-group", text: "Select all" });
      selectAllBtn.dataset.cid = cid;

      header.appendChild(dot);
      header.appendChild(mkEl("span", { class: "tab-group-label", text: name }));
      header.appendChild(selectAllBtn);

      selectAllBtn.addEventListener("click", (e) => {
        e.preventDefault();
        tabList.querySelectorAll(`.tab-checkbox[data-cid="${cid}"]`).forEach(cb => cb.checked = true);
        updateTabPickerCount();
      });
      tabList.appendChild(header);
    }

    tabs.forEach(tab => {
      const item = document.createElement("label");
      item.className = "tab-picker-item";
      const favicon = faviconUrl(tab.url);

      const tabCheckbox = mkEl("input", { type: "checkbox", class: "tab-checkbox", value: String(tab.id) });
      tabCheckbox.dataset.cid = cid;
      item.appendChild(tabCheckbox);

      if (favicon) {
        const imgEl = mkEl("img", { class: "tab-favicon", src: favicon, alt: "" });
        imgEl.addEventListener("error", () => { imgEl.style.display = "none"; });
        item.appendChild(imgEl);
      } else {
        item.appendChild(mkEl("span", { class: "tab-favicon-fallback" }));
      }

      item.appendChild(mkEl("span", { class: "tab-item-title", text: tab.title || tab.url }));
      tabCheckbox.addEventListener("change", updateTabPickerCount);
      tabList.appendChild(item);
    });
  }

  updateTabPickerCount();
  showModal("modal-tab-picker");
}

function updateTabPickerCount() {
  const count = document.querySelectorAll(".tab-checkbox:checked").length;
  const btn = document.getElementById("btn-tab-picker-confirm");
  btn.textContent = count === 0 ? "Add selected" : `Add ${count} tab${count !== 1 ? "s" : ""}`;
  btn.disabled = count === 0;
}

document.getElementById("tab-picker-select-all").addEventListener("click", () => {
  document.querySelectorAll(".tab-checkbox").forEach(cb => cb.checked = true);
  updateTabPickerCount();
});

document.getElementById("tab-picker-deselect-all").addEventListener("click", () => {
  document.querySelectorAll(".tab-checkbox").forEach(cb => cb.checked = false);
  updateTabPickerCount();
});

document.getElementById("btn-tab-picker-confirm").addEventListener("click", async () => {
  const checked = Array.from(document.querySelectorAll(".tab-checkbox:checked"));
  if (checked.length === 0) return;

  const tabIds = checked.map(cb => parseInt(cb.value));
  const allTabs = await browser.tabs.query({ currentWindow: true });
  const selectedTabs = allTabs.filter(t => tabIds.includes(t.id));
  const links = selectedTabs.map(t => ({ url: t.url, title: t.title || t.url }));

  hideModal("modal-tab-picker");

  if (tabPickerTargetPackId) {
    const pack = packs.find(p => p.id === tabPickerTargetPackId);
    if (pack) {
      links.forEach(l => pack.links.push(newLink(l.url, l.title)));
      openPackIds.add(pack.id);
      await saveData();
      render();
    }
    tabPickerTargetPackId = null;
  } else {
    pendingLinks = links;
    openPickPackModal(`Add ${links.length} tab${links.length !== 1 ? "s" : ""} to group:`);
  }
});

// ── Global quick actions ──────────────────────────────────────────────────────

document.getElementById("btn-add-tab").addEventListener("click", async () => {
  await openTabPickerGlobal();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    const cb = document.querySelector(`.tab-checkbox[value="${tab.id}"]`);
    if (cb) { cb.checked = true; updateTabPickerCount(); }
  }
});

document.getElementById("btn-add-all-tabs").addEventListener("click", async () => {
  await openTabPickerGlobal();
  document.querySelectorAll(".tab-checkbox").forEach(cb => cb.checked = true);
  updateTabPickerCount();
});

// ── Pack picker modal ────────────────────────────────────────────────────────

function openPickPackModal(titleText) {
  document.getElementById("pick-pack-title").textContent = titleText;
  const list = document.getElementById("pack-picker-list");
  list.innerHTML = "";

  if (packs.length === 0) {
    const msg = mkEl("p", { text: "No groups yet — create one first." });
    msg.style.cssText = "color:var(--fg-dim);font-size:12px;padding:8px";
    list.appendChild(msg);
  } else {
    const sorted = [...packs].sort((a, b) => a.name.localeCompare(b.name));
    sorted.forEach(pack => {
      const item = document.createElement("div");
      item.className = "pack-picker-item";
      item.appendChild(mkEl("span", { class: "picker-name", text: pack.name }));
      item.appendChild(mkEl("span", { class: "picker-count", text: `${pack.links.length} links` }));
      item.addEventListener("click", async () => {
        pendingLinks.forEach(l => pack.links.push(newLink(l.url, l.title)));
        pendingLinks = [];
        openPackIds.add(pack.id);
        await saveData();
        hideModal("modal-pick-pack");
        render();
      });
      list.appendChild(item);
    });
  }

  showModal("modal-pick-pack");
}

document.getElementById("btn-new-pack-from-picker").addEventListener("click", () => {
  hideModal("modal-pick-pack");
  document.getElementById("new-pack-name").value = "";
  document.getElementById("new-pack-tags").value = "";
  showModal("modal-new-pack");
  setTimeout(() => document.getElementById("new-pack-name").focus(), 50);
});

// ── Bootstrap ──────────────────────────────────────────────────────────────────

(async () => {
  const data = await loadData();
  packs = data.packs;
  packGroups = data.packGroups;
  render();
})();

// ── Export / Import ───────────────────────────────────────────────────────────

// ---- Helpers ----

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
}

function timestamp() {
  return new Date().toISOString().slice(0, 10);
}

// Remap all IDs so imported data never collides with existing data.
function remapIds(importedPacks, importedGroups) {
  const idMap = new Map();
  const remap = oldId => {
    if (!idMap.has(oldId)) idMap.set(oldId, crypto.randomUUID());
    return idMap.get(oldId);
  };

  const newPacks = importedPacks.map(p => ({
    ...p,
    id: remap(p.id),
    links: (p.links || []).map(l => ({ ...l, id: crypto.randomUUID() }))
  }));

  const newGroups = importedGroups.map(g => ({
    ...g,
    id: crypto.randomUUID(),
    packIds: (g.packIds || []).map(remap)
  }));

  return { newPacks, newGroups };
}

// Basic validation of a parsed JSON blob.
function validateImport(obj) {
  if (typeof obj !== "object" || obj === null) return "Not a valid JSON object.";
  const type = obj.savepackType;
  if (!["profile", "group", "pack"].includes(type)) return 'Missing or unknown "savepackType" field.';
  if (type === "profile") {
    if (!Array.isArray(obj.packs)) return '"packs" must be an array.';
    if (!Array.isArray(obj.packGroups)) return '"packGroups" must be an array.';
  }
  if (type === "group") {
    if (typeof obj.group !== "object") return '"group" must be an object.';
    if (!Array.isArray(obj.packs)) return '"packs" must be an array.';
  }
  if (type === "pack") {
    if (typeof obj.pack !== "object") return '"pack" must be an object.';
  }
  return null; // valid
}

// ---- Export: full profile ----

document.getElementById("btn-export-profile").addEventListener("click", () => {
  const payload = {
    savepackType: "profile",
    exportedAt: new Date().toISOString(),
    packs,
    packGroups
  };
  downloadJson(payload, `savepack-profile-${timestamp()}.json`);
  hideModal("modal-import-export");
});

// ---- Export: single group (triggered from group header) ----

function exportGroup(groupId) {
  const group = packGroups.find(g => g.id === groupId);
  if (!group) return;
  const groupPacks = group.packIds.map(id => packs.find(p => p.id === id)).filter(Boolean);
  const payload = {
    savepackType: "group",
    exportedAt: new Date().toISOString(),
    group,
    packs: groupPacks
  };
  downloadJson(payload, `savepack-group-${slugify(group.name)}-${timestamp()}.json`);
}

// ---- Export: single pack (triggered from pack card) ----

function exportPack(packId) {
  const pack = packs.find(p => p.id === packId);
  if (!pack) return;
  const payload = {
    savepackType: "pack",
    exportedAt: new Date().toISOString(),
    pack
  };
  downloadJson(payload, `savepack-pack-${slugify(pack.name)}-${timestamp()}.json`);
}

// ---- Import ----

document.getElementById("btn-import-trigger").addEventListener("click", () => {
  document.getElementById("import-file-input").click();
});

document.getElementById("import-file-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = ""; // reset so same file can be re-imported
  if (!file) return;

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    showImportError("Could not parse file — make sure it's a valid SavePack JSON export.");
    return;
  }

  const err = validateImport(parsed);
  if (err) { showImportError(err); return; }

  const type = parsed.savepackType;

  if (type === "profile") {
    const { newPacks, newGroups } = remapIds(parsed.packs, parsed.packGroups);
    // Merge: add imported packs & groups; keep existing ones
    packs = [...packs, ...newPacks];
    packGroups = [...packGroups, ...newGroups];
    await saveData();
    hideModal("modal-import-export");
    render();
    showToast(`Imported profile: ${newPacks.length} group${newPacks.length !== 1 ? "s" : ""}, ${newGroups.length} container${newGroups.length !== 1 ? "s" : ""}.`);
  }

  if (type === "group") {
    const { newPacks, newGroups } = remapIds(parsed.packs, [parsed.group]);
    packs = [...packs, ...newPacks];
    packGroups = [...packGroups, ...newGroups];
    await saveData();
    hideModal("modal-import-export");
    render();
    showToast(`Imported container "${parsed.group.name}" with ${newPacks.length} group${newPacks.length !== 1 ? "s" : ""}.`);
  }

  if (type === "pack") {
    const { newPacks } = remapIds([parsed.pack], []);
    packs = [...packs, ...newPacks];
    await saveData();
    hideModal("modal-import-export");
    render();
    showToast(`Imported group "${parsed.pack.name}" (${parsed.pack.links?.length ?? 0} links).`);
  }
});

function showImportError(msg) {
  const el = document.getElementById("import-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}

// ---- Toast ----

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 3000);
}

// ---- Open import/export modal ----

document.getElementById("btn-open-import-export").addEventListener("click", () => {
  document.getElementById("import-error").classList.add("hidden");
  showModal("modal-import-export");
});
