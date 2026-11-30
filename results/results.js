(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const CFG = globalThis.IGUnfollowerConfig;
  const REL = globalThis.IGRelationships;

  const CATEGORIES = [
    { key: "unfollowers", label: "Unfollowers", tone: "red" },
    { key: "fans", label: "Fans", tone: "orange" },
    { key: "mutuals", label: "Mutuals", tone: "green" },
    { key: "followers", label: "Followers", tone: "purple" },
    { key: "following", label: "Following", tone: "blue" }
  ];

  const el = {
    emptyState: document.getElementById("emptyState"),
    resultsMain: document.getElementById("resultsMain"),
    partialBanner: document.getElementById("partialBanner"),
    profileCard: document.getElementById("profileCard"),
    statRow: document.getElementById("statRow"),
    tabsBar: document.getElementById("tabsBar"),
    searchInput: document.getElementById("searchInput"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    exportJsonBtn: document.getElementById("exportJsonBtn"),
    resultCountCaption: document.getElementById("resultCountCaption"),
    tableBody: document.getElementById("tableBody"),
    noMatchState: document.getElementById("noMatchState")
  };

  let activeCategory = "unfollowers";
  const searchQueries = {
    unfollowers: "",
    fans: "",
    mutuals: "",
    following: "",
    followers: ""
  };
  let currentState = null;
  let comparison = null;

  function safeHttpsUrl(url) {
    try {
      const parsed = new URL(String(url || ""));
      return parsed.protocol === "https:" ? parsed.href : "";
    } catch (_) {
      return "";
    }
  }

  function buildProfileUrl(username) {
    return CFG.ENDPOINTS.PROFILE_WEB.replace("{username}", encodeURIComponent(String(username || "")));
  }

  function renderProfileCard(state) {
    el.profileCard.replaceChildren();
    const profile = state.profile || {
      username: state.targetUsername || "unknown",
      full_name: "",
      follower_count: state.followers.length,
      following_count: state.following.length,
      is_verified: false,
      is_private: false,
      profile_pic_url: ""
    };

    const avatarRing = document.createElement("div");
    avatarRing.className = "avatar-ring";

    const fallbackChar = (profile.username || "U")[0].toUpperCase();
    const fallbackDiv = document.createElement("div");
    fallbackDiv.className = "avatar-fallback";
    fallbackDiv.textContent = fallbackChar;

    const picUrl = safeHttpsUrl(profile.profile_pic_url);
    if (picUrl) {
      const img = document.createElement("img");
      img.src = picUrl;
      img.alt = profile.username;
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        img.remove();
        avatarRing.appendChild(fallbackDiv);
      });
      avatarRing.appendChild(img);
    } else {
      avatarRing.appendChild(fallbackDiv);
    }

    const info = document.createElement("div");
    info.className = "profile-info";

    const heading = document.createElement("h2");
    heading.textContent = `@${profile.username}`;

    if (profile.is_verified) {
      const vBadge = document.createElement("span");
      vBadge.className = "badge-verified";
      vBadge.textContent = "Verified";
      heading.appendChild(vBadge);
    }
    if (profile.is_private) {
      const pBadge = document.createElement("span");
      pBadge.className = "badge-private";
      pBadge.textContent = "Private";
      heading.appendChild(pBadge);
    }

    const meta = document.createElement("p");
    const followerCount = (state.followers || []).length;
    const followingCount = (state.following || []).length;
    const fullNameText = profile.full_name || "Tidak ada nama lengkap";
    meta.textContent = `${fullNameText} • ${followerCount.toLocaleString("id-ID")} followers • ${followingCount.toLocaleString("id-ID")} following`;

    info.appendChild(heading);
    info.appendChild(meta);

    el.profileCard.appendChild(avatarRing);
    el.profileCard.appendChild(info);
  }

  function renderStatCards() {
    el.statRow.replaceChildren();
    for (const cat of CATEGORIES) {
      const card = document.createElement("div");
      card.className = `stat-card ${cat.tone}${activeCategory === cat.key ? " active" : ""}`;
      card.addEventListener("click", () => {
        activeCategory = cat.key;
        el.searchInput.value = searchQueries[activeCategory] || "";
        renderAll();
      });

      const label = document.createElement("div");
      label.className = "label";
      label.textContent = cat.label;

      const value = document.createElement("div");
      value.className = "value";
      value.textContent = comparison[cat.key].length.toLocaleString("id-ID");

      card.appendChild(label);
      card.appendChild(value);
      el.statRow.appendChild(card);
    }
  }

  function renderTabs() {
    el.tabsBar.replaceChildren();
    for (const cat of CATEGORIES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tab-btn${activeCategory === cat.key ? " active" : ""}`;
      btn.textContent = `${cat.label} (${comparison[cat.key].length.toLocaleString("id-ID")})`;
      btn.addEventListener("click", () => {
        activeCategory = cat.key;
        el.searchInput.value = searchQueries[activeCategory] || "";
        renderAll();
      });
      el.tabsBar.appendChild(btn);
    }
  }

  function getFilteredUsers() {
    const users = comparison[activeCategory] || [];
    const q = (searchQueries[activeCategory] || "").trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.username || "").toLowerCase().includes(q) ||
        (u.full_name || "").toLowerCase().includes(q)
    );
  }

  function renderTable() {
    const filtered = getFilteredUsers();
    el.tableBody.replaceChildren();

    el.exportCsvBtn.disabled = filtered.length === 0;
    el.exportJsonBtn.disabled = filtered.length === 0;
    el.resultCountCaption.textContent = `Menampilkan ${filtered.length.toLocaleString("id-ID")} akun pada kategori ${activeCategory}`;

    if (filtered.length === 0) {
      el.noMatchState.classList.remove("hidden");
      return;
    }

    el.noMatchState.classList.add("hidden");
    const fragment = document.createDocumentFragment();

    filtered.forEach((u, index) => {
      const tr = document.createElement("tr");

      const tdIdx = document.createElement("td");
      tdIdx.textContent = String(index + 1);

      const tdUser = document.createElement("td");
      tdUser.textContent = `@${u.username || ""}`;

      const tdName = document.createElement("td");
      tdName.textContent = u.full_name || "-";

      const tdId = document.createElement("td");
      tdId.textContent = REL.userKey(u) || "-";

      const tdStatus = document.createElement("td");
      if (u.is_verified) {
        const b = document.createElement("span");
        b.className = "badge-verified";
        b.textContent = "Verified";
        tdStatus.appendChild(b);
      }
      if (u.is_private) {
        if (u.is_verified) tdStatus.appendChild(document.createTextNode(" "));
        const b = document.createElement("span");
        b.className = "badge-private";
        b.textContent = "Private";
        tdStatus.appendChild(b);
      }
      if (!u.is_verified && !u.is_private) {
        tdStatus.textContent = "Publik";
      }

      const tdLink = document.createElement("td");
      const a = document.createElement("a");
      a.className = "profile-link";
      a.href = buildProfileUrl(u.username);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Buka";
      tdLink.appendChild(a);

      tr.appendChild(tdIdx);
      tr.appendChild(tdUser);
      tr.appendChild(tdName);
      tr.appendChild(tdId);
      tr.appendChild(tdStatus);
      tr.appendChild(tdLink);
      fragment.appendChild(tr);
    });

    el.tableBody.appendChild(fragment);
  }

  function escapeCsvCell(value) {
    let str = String(value === undefined || value === null ? "" : value);
    // Lindungi dari formula injection saat dibuka di Excel/Sheets
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadBlob(content, mimeType, filename) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function renderAll() {
    if (!currentState) return;
    renderProfileCard(currentState);
    renderStatCards();
    renderTabs();
    renderTable();
  }

  async function loadAndRender() {
    const res = await api.storage.local.get(CFG.STORAGE_KEYS.CRAWL_STATE);
    const state = res[CFG.STORAGE_KEYS.CRAWL_STATE];

    if (
      !state ||
      ((!state.followers || state.followers.length === 0) &&
        (!state.following || state.following.length === 0))
    ) {
      el.emptyState.classList.remove("hidden");
      el.resultsMain.classList.add("hidden");
      return;
    }

    currentState = state;
    comparison = REL.compareUserLists(state.followers || [], state.following || []);

    el.emptyState.classList.add("hidden");
    el.resultsMain.classList.remove("hidden");

    if (state.status !== "completed") {
      el.partialBanner.textContent =
        "Perhatian: Proses pengambilan data belum selesai sepenuhnya (status: " +
        state.status +
        "). Hasil di bawah bersifat sementara hingga seluruh halaman followers dan following selesai diambil.";
      el.partialBanner.classList.remove("hidden");
    } else {
      el.partialBanner.classList.add("hidden");
    }

    el.searchInput.value = searchQueries[activeCategory] || "";
    renderAll();
  }

  el.searchInput.addEventListener("input", (event) => {
    searchQueries[activeCategory] = event.target.value;
    renderTable();
  });

  el.exportCsvBtn.addEventListener("click", () => {
    if (!comparison) return;
    const filtered = getFilteredUsers();
    const headers = ["Username", "Nama Lengkap", "User ID", "Verified", "Private", "Profil"];
    const rows = filtered.map((u) => [
      u.username || "",
      u.full_name || "",
      REL.userKey(u) || "",
      u.is_verified ? "Ya" : "Tidak",
      u.is_private ? "Ya" : "Tidak",
      buildProfileUrl(u.username)
    ]);

    const csvLines = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(","))
      .join("\r\n");

    downloadBlob(
      `\uFEFF${csvLines}`,
      "text/csv;charset=utf-8",
      `instagram_${activeCategory}_${todayIso()}.csv`
    );
  });

  el.exportJsonBtn.addEventListener("click", () => {
    if (!comparison) return;
    const filtered = getFilteredUsers();
    const json = JSON.stringify(filtered, null, 2);
    downloadBlob(
      json,
      "application/json;charset=utf-8",
      `instagram_${activeCategory}_${todayIso()}.json`
    );
  });

  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[CFG.STORAGE_KEYS.CRAWL_STATE]) {
      loadAndRender();
    }
  });

  loadAndRender();
})();
