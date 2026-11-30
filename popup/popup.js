(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const CFG = globalThis.IGUnfollowerConfig;

  const el = {
    riskBox: document.getElementById("riskBox"),
    riskConfirmCheckbox: document.getElementById("riskConfirmCheckbox"),
    usernameInput: document.getElementById("usernameInput"),
    maxReqInput: document.getElementById("maxReqInput"),
    startBtn: document.getElementById("startBtn"),
    resumeBtn: document.getElementById("resumeBtn"),
    stopBtn: document.getElementById("stopBtn"),
    progressSection: document.getElementById("progressSection"),
    phaseLabel: document.getElementById("phaseLabel"),
    percentLabel: document.getElementById("percentLabel"),
    progressFill: document.getElementById("progressFill"),
    followingCount: document.getElementById("followingCount"),
    followersCount: document.getElementById("followersCount"),
    sessionReqCount: document.getElementById("sessionReqCount"),
    statusMessage: document.getElementById("statusMessage"),
    alertBox: document.getElementById("alertBox"),
    openResultsBtn: document.getElementById("openResultsBtn"),
    resetBtn: document.getElementById("resetBtn")
  };

  let settings = {
    disclaimerAccepted: false,
    maxRequestsPerSession: CFG.RATE_LIMIT.DEFAULT_MAX_REQUESTS_PER_SESSION
  };

  function showAlert(message, type) {
    if (!message) {
      el.alertBox.textContent = "";
      el.alertBox.className = "alert-box hidden";
      return;
    }
    el.alertBox.textContent = message;
    el.alertBox.className = `alert-box ${type || "warning"}`;
  }

  async function saveSettings() {
    await api.storage.local.set({ [CFG.STORAGE_KEYS.SETTINGS]: settings });
  }

  async function getInstagramTab() {
    const tabs = await api.tabs.query({ url: "*://www.instagram.com/*" });
    if (!tabs || tabs.length === 0) {
      return null;
    }
    const activeTab = tabs.find((t) => t.active);
    return activeTab || tabs[0];
  }

  async function sendToInstagramTab(tabId, payload) {
    try {
      return await api.tabs.sendMessage(tabId, payload);
    } catch (_) {
      throw new Error(
        "Content script belum aktif di tab Instagram. Silakan refresh/muat ulang tab instagram.com lalu coba lagi."
      );
    }
  }

  function computeProgressPercent(state) {
    if (!state) return 0;
    if (state.status === "completed" || state.phase === "done") return 100;
    if (state.phase === "resolving") return 5;

    const estFollowing = state.profile ? Number(state.profile.following_count) || 0 : 0;
    const estFollowers = state.profile ? Number(state.profile.follower_count) || 0 : 0;
    const fetchedFollowing = Array.isArray(state.following) ? state.following.length : 0;
    const fetchedFollowers = Array.isArray(state.followers) ? state.followers.length : 0;

    if (!state.followingDone) {
      if (estFollowing > 0) {
        return Math.min(48, Math.max(10, Math.round(10 + (fetchedFollowing / estFollowing) * 38)));
      }
      return Math.min(48, 10 + (state.followingPage || 0) * 8);
    }

    if (estFollowers > 0) {
      return Math.min(96, Math.max(52, Math.round(52 + (fetchedFollowers / estFollowers) * 44)));
    }
    return Math.min(96, 52 + (state.followersPage || 0) * 8);
  }

  function phaseDisplay(state) {
    if (!state) return "Siap";
    if (state.status === "completed") return "Selesai";
    if (state.status === "stopped") return "Dihentikan";
    if (state.status === "paused") return "Dijeda (Limit Sesi)";
    if (state.status === "error") return "Error";
    if (state.phase === "resolving") return "Mencari Profil";
    if (state.phase === "following") return "Mengambil Following";
    if (state.phase === "followers") return "Mengambil Followers";
    return "Memproses";
  }

  function renderState(state, runtimeRunning) {
    const canProceedRisk = settings.disclaimerAccepted || el.riskConfirmCheckbox.checked;
    el.riskBox.classList.toggle("hidden", settings.disclaimerAccepted);

    if (!state) {
      el.progressSection.classList.add("hidden");
      el.resumeBtn.classList.add("hidden");
      el.openResultsBtn.classList.add("hidden");
      el.resetBtn.classList.add("hidden");
      el.stopBtn.disabled = true;
      el.startBtn.disabled = !canProceedRisk;
      return;
    }

    if (state.targetUsername && !el.usernameInput.value) {
      el.usernameInput.value = state.targetUsername;
    }

    const actuallyRunning = state.status === "running" && runtimeRunning;
    const isResumable =
      !actuallyRunning &&
      state.targetUsername &&
      state.status !== "completed" &&
      (state.status === "stopped" ||
        state.status === "paused" ||
        state.status === "error" ||
        state.status === "running");

    el.progressSection.classList.remove("hidden");
    const pct = computeProgressPercent(state);
    el.phaseLabel.textContent = phaseDisplay(state);
    el.percentLabel.textContent = `${pct}%`;
    el.progressFill.style.width = `${pct}%`;

    const followingLen = Array.isArray(state.following) ? state.following.length : 0;
    const followersLen = Array.isArray(state.followers) ? state.followers.length : 0;
    el.followingCount.textContent = followingLen.toLocaleString("id-ID");
    el.followersCount.textContent = followersLen.toLocaleString("id-ID");
    el.sessionReqCount.textContent = `${state.requestsThisSession || 0} / ${state.maxRequestsPerSession || settings.maxRequestsPerSession}`;
    el.statusMessage.textContent = state.statusMessage || "";

    el.startBtn.disabled = actuallyRunning || !canProceedRisk;
    el.stopBtn.disabled = !actuallyRunning;
    el.resumeBtn.classList.toggle("hidden", !isResumable);
    el.resumeBtn.disabled = actuallyRunning || !canProceedRisk;

    const hasPartialOrDone =
      state.status === "completed" || followingLen > 0 || followersLen > 0;
    el.openResultsBtn.classList.toggle("hidden", !hasPartialOrDone);
    el.resetBtn.classList.toggle("hidden", actuallyRunning);

    if (state.status === "error" && state.errorMessage) {
      showAlert(state.errorMessage, "error");
    } else if (state.status === "paused") {
      showAlert(state.statusMessage, "warning");
    } else if (state.status === "completed") {
      showAlert(
        `Analisis @${state.targetUsername} selesai! Klik "Buka Halaman Hasil" untuk melihat detail.`,
        "success"
      );
    } else if (state.status === "running" && !runtimeRunning) {
      showAlert(
        "Tab Instagram sempat dimuat ulang atau ditutup. Klik Resume untuk melanjutkan dari halaman terakhir.",
        "warning"
      );
    } else {
      showAlert("", "");
    }
  }

  async function refreshFromStorage() {
    const data = await api.storage.local.get([
      CFG.STORAGE_KEYS.SETTINGS,
      CFG.STORAGE_KEYS.CRAWL_STATE
    ]);

    if (data[CFG.STORAGE_KEYS.SETTINGS]) {
      settings = { ...settings, ...data[CFG.STORAGE_KEYS.SETTINGS] };
    }
    el.maxReqInput.value = String(settings.maxRequestsPerSession);

    const state = data[CFG.STORAGE_KEYS.CRAWL_STATE] || null;
    let runtimeRunning = false;

    if (state && state.status === "running") {
      const tab = await getInstagramTab();
      if (tab) {
        try {
          const resp = await api.tabs.sendMessage(tab.id, { type: "GET_RUNTIME_STATUS" });
          runtimeRunning = Boolean(resp && resp.isRunning);
        } catch (_) {
          runtimeRunning = false;
        }
      }
    }

    renderState(state, runtimeRunning);
  }

  async function ensureConfirmed() {
    if (settings.disclaimerAccepted) return true;
    if (!el.riskConfirmCheckbox.checked) {
      showAlert("Centang kotak konfirmasi risiko terlebih dahulu sebelum memulai.", "warning");
      return false;
    }
    settings.disclaimerAccepted = true;
    await saveSettings();
    el.riskBox.classList.add("hidden");
    return true;
  }

  function readMaxRequests() {
    const raw = Number(el.maxReqInput.value);
    const clamped = Math.max(
      CFG.RATE_LIMIT.MIN_REQUESTS_PER_SESSION,
      Math.min(
        CFG.RATE_LIMIT.MAX_REQUESTS_PER_SESSION,
        Number.isFinite(raw) ? Math.floor(raw) : CFG.RATE_LIMIT.DEFAULT_MAX_REQUESTS_PER_SESSION
      )
    );
    el.maxReqInput.value = String(clamped);
    return clamped;
  }

  el.riskConfirmCheckbox.addEventListener("change", () => {
    refreshFromStorage();
  });

  el.maxReqInput.addEventListener("change", async () => {
    settings.maxRequestsPerSession = readMaxRequests();
    await saveSettings();
  });

  el.startBtn.addEventListener("click", async () => {
    if (!(await ensureConfirmed())) return;

    let username = String(el.usernameInput.value || "").trim();
    if (username.startsWith("@")) username = username.slice(1);
    if (!CFG.VALIDATION.USERNAME_RE.test(username)) {
      showAlert(
        "Username harus 1-30 karakter dan hanya boleh berisi huruf, angka, titik, atau underscore.",
        "error"
      );
      return;
    }

    settings.maxRequestsPerSession = readMaxRequests();
    await saveSettings();

    const tab = await getInstagramTab();
    if (!tab) {
      showAlert(
        "Tidak ada tab https://www.instagram.com/ yang terbuka. Buka Instagram, pastikan sudah login, lalu coba lagi.",
        "error"
      );
      return;
    }

    showAlert("", "");
    try {
      const resp = await sendToInstagramTab(tab.id, {
        type: "START_CRAWL",
        username,
        maxRequestsPerSession: settings.maxRequestsPerSession
      });
      if (!resp || !resp.ok) {
        showAlert((resp && resp.error) || "Gagal memulai analisis.", "error");
        return;
      }
      await refreshFromStorage();
    } catch (err) {
      showAlert(err.message, "error");
    }
  });

  el.resumeBtn.addEventListener("click", async () => {
    if (!(await ensureConfirmed())) return;
    settings.maxRequestsPerSession = readMaxRequests();
    await saveSettings();

    const tab = await getInstagramTab();
    if (!tab) {
      showAlert(
        "Buka tab https://www.instagram.com/ terlebih dahulu dan pastikan Anda masih login.",
        "error"
      );
      return;
    }

    showAlert("", "");
    try {
      const resp = await sendToInstagramTab(tab.id, {
        type: "RESUME_CRAWL",
        maxRequestsPerSession: settings.maxRequestsPerSession
      });
      if (!resp || !resp.ok) {
        showAlert((resp && resp.error) || "Gagal melanjutkan analisis.", "error");
        return;
      }
      await refreshFromStorage();
    } catch (err) {
      showAlert(err.message, "error");
    }
  });

  el.stopBtn.addEventListener("click", async () => {
    const tab = await getInstagramTab();
    if (!tab) {
      showAlert("Tab Instagram tidak ditemukan.", "error");
      return;
    }
    try {
      await sendToInstagramTab(tab.id, { type: "STOP_CRAWL" });
      await refreshFromStorage();
    } catch (err) {
      showAlert(err.message, "error");
    }
  });

  el.openResultsBtn.addEventListener("click", () => {
    const url = api.runtime.getURL("results/results.html");
    api.tabs.create({ url });
  });

  el.resetBtn.addEventListener("click", async () => {
    await api.storage.local.remove(CFG.STORAGE_KEYS.CRAWL_STATE);
    el.usernameInput.value = "";
    showAlert("", "");
    await refreshFromStorage();
  });

  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[CFG.STORAGE_KEYS.CRAWL_STATE]) {
      const nextState = changes[CFG.STORAGE_KEYS.CRAWL_STATE].newValue || null;
      const runtimeRunning = Boolean(nextState && nextState.status === "running");
      renderState(nextState, runtimeRunning);
    }
  });

  refreshFromStorage();
})();
