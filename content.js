(function () {
  "use strict";

  if (globalThis.__IG_UNFOLLOWER_CONTENT_LOADED__) {
    return;
  }
  globalThis.__IG_UNFOLLOWER_CONTENT_LOADED__ = true;

  const api = typeof browser !== "undefined" ? browser : chrome;
  const CFG = globalThis.IGUnfollowerConfig;
  const REL = globalThis.IGRelationships;

  let isRunning = false;
  let stopRequested = false;
  let activeFetchController = null;

  class CrawlControlError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "CrawlControlError";
      this.code = code;
    }
  }

  function storageGet(key) {
    return api.storage.local.get(key).then((res) => res[key]);
  }

  function storageSet(key, value) {
    return api.storage.local.set({ [key]: value });
  }

  function normalizeUsername(username) {
    let value = String(username || "").trim();
    if (value.startsWith("@")) {
      value = value.slice(1);
    }
    if (!CFG.VALIDATION.USERNAME_RE.test(value)) {
      throw new CrawlControlError(
        "INVALID_INPUT",
        "Username harus 1-30 karakter dan hanya boleh berisi huruf, angka, titik, atau underscore."
      );
    }
    return value.toLowerCase();
  }

  function validateUserId(userId) {
    const value = String(userId || "").trim();
    if (!CFG.VALIDATION.USER_ID_RE.test(value)) {
      throw new CrawlControlError("INVALID_DATA", "User ID harus berupa angka.");
    }
    return value;
  }

  function sanitizeUser(u) {
    const key = REL.userKey(u);
    return {
      pk: key,
      id: key,
      username: String(u.username || ""),
      full_name: String(u.full_name || ""),
      is_verified: Boolean(u.is_verified),
      is_private: Boolean(u.is_private),
      profile_pic_url: String(u.profile_pic_url || "")
    };
  }

  function readCsrfToken() {
    try {
      const cookies = document.cookie ? document.cookie.split(";") : [];
      for (const part of cookies) {
        const trimmed = part.trim();
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const name = trimmed.slice(0, eqIdx).trim();
        if (name === "csrftoken") {
          return decodeURIComponent(trimmed.slice(eqIdx + 1).trim());
        }
      }
    } catch (_) {
      // Abaikan jika gagal membaca cookie non-HttpOnly
    }
    return "";
  }

  function buildHeaders() {
    const headers = { ...CFG.HEADERS };
    const csrf = readCsrfToken();
    if (csrf) {
      headers["x-csrftoken"] = csrf;
    }
    return headers;
  }

  function isUserOnLoginPage() {
    return window.location.pathname.startsWith("/accounts/login");
  }

  function randomDelayMs() {
    const min = CFG.RATE_LIMIT.MIN_DELAY_MS;
    const max = CFG.RATE_LIMIT.MAX_DELAY_MS;
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  async function interruptibleSleep(ms) {
    const step = 200;
    let elapsed = 0;
    while (elapsed < ms) {
      if (stopRequested) {
        throw new CrawlControlError("STOPPED", "Proses dihentikan oleh pengguna.");
      }
      const chunk = Math.min(step, ms - elapsed);
      await new Promise((resolve) => setTimeout(resolve, chunk));
      elapsed += chunk;
    }
    if (stopRequested) {
      throw new CrawlControlError("STOPPED", "Proses dihentikan oleh pengguna.");
    }
  }

  function containsCheckpointSignal(url, textOrObj) {
    const urlLower = String(url || "").toLowerCase();
    if (urlLower.includes("/challenge") || urlLower.includes("/checkpoint")) {
      return true;
    }
    const serialized =
      typeof textOrObj === "string"
        ? textOrObj.toLowerCase()
        : JSON.stringify(textOrObj || {}).toLowerCase();
    return (
      serialized.includes("checkpoint") ||
      serialized.includes("challenge_required") ||
      serialized.includes("checkpoint_required")
    );
  }

  function containsPrivateInaccessibleSignal(errData, targetProfile) {
    const msg = String(
      (errData && (errData.message || errData.feedback_message || errData.status)) || ""
    ).toLowerCase();
    if (
      msg.includes("not authorized") ||
      msg.includes("private") ||
      msg.includes("sorry, this page")
    ) {
      return true;
    }
    return Boolean(targetProfile && targetProfile.is_private);
  }

  async function persistState(state) {
    state.updatedAt = Date.now();
    await storageSet(CFG.STORAGE_KEYS.CRAWL_STATE, state);
  }

  async function fetchInstagramJson(url, state, options = {}) {
    const { targetProfile = null, suppressAuthThrow = false } = options;
    const max429Retries = CFG.RATE_LIMIT.MAX_RETRIES_429;
    const maxTransientRetries = CFG.RATE_LIMIT.MAX_RETRIES_TRANSIENT;

    let attempt429 = 0;
    let attemptTransient = 0;

    while (true) {
      if (stopRequested) {
        throw new CrawlControlError("STOPPED", "Proses dihentikan oleh pengguna.");
      }

      if (state.requestsThisSession >= state.maxRequestsPerSession) {
        throw new CrawlControlError(
          "SESSION_LIMIT",
          `Batas maksimal ${state.maxRequestsPerSession} request per sesi tercapai. Klik Lanjutkan untuk meneruskan dari halaman terakhir.`
        );
      }

      state.requestsThisSession += 1;
      state.requestsUsedTotal += 1;

      activeFetchController = new AbortController();
      const timeoutId = setTimeout(() => {
        if (activeFetchController) {
          activeFetchController.abort("TIMEOUT");
        }
      }, CFG.RATE_LIMIT.REQUEST_TIMEOUT_MS);

      let resp;
      try {
        resp = await fetch(url, {
          method: "GET",
          credentials: "include",
          headers: buildHeaders(),
          signal: activeFetchController.signal
        });
      } catch (err) {
        clearTimeout(timeoutId);
        activeFetchController = null;

        if (stopRequested) {
          throw new CrawlControlError("STOPPED", "Proses dihentikan oleh pengguna.");
        }

        if (attemptTransient < maxTransientRetries) {
          attemptTransient += 1;
          const waitMs = CFG.RATE_LIMIT.BASE_TRANSIENT_BACKOFF_MS * attemptTransient;
          state.statusMessage = `Koneksi gagal, mencoba ulang (${attemptTransient}/${maxTransientRetries})...`;
          await persistState(state);
          await interruptibleSleep(waitMs);
          continue;
        }

        throw new CrawlControlError(
          "NETWORK_ERROR",
          `Instagram tidak dapat dihubungi: ${err && err.message ? err.message : "Network error"}`
        );
      }

      clearTimeout(timeoutId);
      activeFetchController = null;

      if (resp.redirected && resp.url) {
        if (resp.url.includes("/accounts/login")) {
          throw new CrawlControlError(
            "AUTH_REQUIRED",
            "Sesi login Instagram habis atau Anda belum login. Silakan login di tab Instagram lalu coba lagi."
          );
        }
        if (containsCheckpointSignal(resp.url, "")) {
          throw new CrawlControlError(
            "CHECKPOINT",
            "Instagram meminta verifikasi keamanan (checkpoint/challenge). Buka instagram.com, selesaikan verifikasi yang muncul, lalu coba lagi."
          );
        }
      }

      const rawText = await resp.text();
      let parsed = null;
      let jsonValid = false;
      try {
        parsed = JSON.parse(rawText);
        jsonValid = parsed !== null && typeof parsed === "object";
      } catch (_) {
        jsonValid = false;
      }

      if (containsCheckpointSignal(resp.url, jsonValid ? parsed : rawText)) {
        throw new CrawlControlError(
          "CHECKPOINT",
          "Instagram mendeteksi verifikasi keamanan (checkpoint/challenge). Proses dihentikan total. Buka instagram.com dan selesaikan verifikasi."
        );
      }

      if (jsonValid && parsed.require_login === true) {
        throw new CrawlControlError(
          "AUTH_REQUIRED",
          "Sesi login Instagram tidak aktif atau kedaluwarsa. Silakan login ulang di instagram.com."
        );
      }

      if (!resp.ok) {
        if (resp.status === 429) {
          if (attempt429 < max429Retries) {
            attempt429 += 1;
            const jitter = Math.floor(Math.random() * 1000);
            const backoffMs =
              CFG.RATE_LIMIT.BASE_429_BACKOFF_MS * Math.pow(2, attempt429 - 1) + jitter;
            const waitSec = Math.ceil(backoffMs / 1000);
            state.statusMessage = `HTTP 429 (Rate limit). Menunggu backoff ${waitSec} detik (percobaan ${attempt429}/${max429Retries})...`;
            await persistState(state);
            await interruptibleSleep(backoffMs);
            continue;
          }
          throw new CrawlControlError(
            "RATE_LIMIT",
            "Instagram memblokir sementara (HTTP 429 / rate limit) setelah beberapa kali backoff. Tunggu beberapa menit lalu lanjutkan."
          );
        }

        if (
          CFG.RATE_LIMIT.RETRYABLE_STATUSES.includes(resp.status) &&
          attemptTransient < maxTransientRetries
        ) {
          attemptTransient += 1;
          const waitMs = CFG.RATE_LIMIT.BASE_TRANSIENT_BACKOFF_MS * attemptTransient;
          state.statusMessage = `Server Instagram HTTP ${resp.status}, mencoba ulang (${attemptTransient}/${maxTransientRetries})...`;
          await persistState(state);
          await interruptibleSleep(waitMs);
          continue;
        }

        if (resp.status === 401) {
          throw new CrawlControlError(
            "AUTH_REQUIRED",
            "Sesi login tidak valid atau kedaluwarsa (HTTP 401). Silakan login ulang ke Instagram di tab browser ini."
          );
        }

        if (resp.status === 400 || resp.status === 403) {
          if (!suppressAuthThrow && containsPrivateInaccessibleSignal(parsed, targetProfile)) {
            const uname = targetProfile && targetProfile.username ? `@${targetProfile.username}` : "target";
            throw new CrawlControlError(
              "PRIVATE_ACCOUNT",
              `Akun ${uname} bersifat private dan tidak dapat diakses (HTTP ${resp.status}). Pastikan akun login Anda sudah mem-follow akun tersebut.`
            );
          }
          if (resp.status === 403) {
            throw new CrawlControlError(
              "AUTH_REQUIRED",
              "Akses ditolak oleh Instagram (HTTP 403). Sesi login mungkin habis atau akun terkena pembatasan."
            );
          }
          const detail =
            jsonValid && (parsed.message || parsed.status)
              ? ` (${parsed.message || parsed.status})`
              : "";
          throw new CrawlControlError(
            "HTTP_ERROR",
            `Permintaan ditolak (HTTP 400)${detail}. Pastikan akun tidak terkunci/private.`
          );
        }

        const detail =
          jsonValid && (parsed.message || parsed.status)
            ? ` (${parsed.message || parsed.status})`
            : "";
        throw new CrawlControlError(
          "HTTP_ERROR",
          `Instagram mengembalikan HTTP ${resp.status}${detail}.`
        );
      }

      if (!jsonValid) {
        throw new CrawlControlError(
          "BAD_RESPONSE",
          "Respons Instagram bukan JSON yang valid (kemungkinan dialihkan ke halaman login atau perubahan format API)."
        );
      }

      if (parsed.status === "fail") {
        if (containsPrivateInaccessibleSignal(parsed, targetProfile)) {
          throw new CrawlControlError(
            "PRIVATE_ACCOUNT",
            `Akun target bersifat private atau tidak dapat diakses (${parsed.message || "status: fail"}).`
          );
        }
        throw new CrawlControlError(
          "BAD_RESPONSE",
          `Instagram mengembalikan status gagal: ${parsed.message || "Respons tidak sesuai."}`
        );
      }

      return parsed;
    }
  }

  async function resolveProfile(username, state) {
    const clean = normalizeUsername(username);
    state.statusMessage = `Mencari profil @${clean}...`;
    await persistState(state);

    // Strategy 1: Topsearch API
    try {
      const searchUrl = `${CFG.ENDPOINTS.TOPSEARCH}?query=${encodeURIComponent(clean)}`;
      const data = await fetchInstagramJson(searchUrl, state, { suppressAuthThrow: true });

      if (Array.isArray(data.users)) {
        for (const item of data.users) {
          const u = item && item.user ? item.user : null;
          if (u && String(u.username || "").toLowerCase() === clean) {
            const uid = String(u.pk || u.id || "");
            if (uid && CFG.VALIDATION.USER_ID_RE.test(uid)) {
              return {
                id: uid,
                username: String(u.username || clean),
                full_name: String(u.full_name || ""),
                profile_pic_url: String(u.profile_pic_url || ""),
                is_private: Boolean(u.is_private),
                is_verified: Boolean(u.is_verified),
                follower_count: 0,
                following_count: 0
              };
            }
          }
        }
      }
    } catch (err) {
      // Hentikan segera jika error fatal (auth, checkpoint, 429, stop, limit)
      if (
        err instanceof CrawlControlError &&
        ["STOPPED", "SESSION_LIMIT", "AUTH_REQUIRED", "CHECKPOINT", "RATE_LIMIT"].includes(err.code)
      ) {
        throw err;
      }
    }

    // Jeda acak sebelum fallback ke web_profile_info
    await interruptibleSleep(randomDelayMs());

    // Strategy 2: Fallback web_profile_info
    const profileUrl = `${CFG.ENDPOINTS.WEB_PROFILE_INFO}?username=${encodeURIComponent(clean)}`;
    const data = await fetchInstagramJson(profileUrl, state);
    const user = data && data.data && data.data.user ? data.data.user : null;

    if (!user || !user.id) {
      throw new CrawlControlError("NOT_FOUND", `Akun Instagram @${clean} tidak ditemukan.`);
    }

    const followerCountRaw =
      (user.edge_followed_by && Number(user.edge_followed_by.count)) ||
      Number(user.follower_count) ||
      0;
    const followingCountRaw =
      (user.edge_follow && Number(user.edge_follow.count)) ||
      Number(user.following_count) ||
      0;

    return {
      id: validateUserId(user.id),
      username: String(user.username || clean),
      full_name: String(user.full_name || ""),
      profile_pic_url: String(user.profile_pic_url || ""),
      is_private: Boolean(user.is_private),
      is_verified: Boolean(user.is_verified),
      follower_count: followerCountRaw >= 0 ? followerCountRaw : 0,
      following_count: followingCountRaw >= 0 ? followingCountRaw : 0
    };
  }

  async function fetchListPhase(which, state) {
    const userId = validateUserId(state.userId);
    const count = CFG.COUNT[which];
    if (!count) {
      throw new CrawlControlError("INVALID_INPUT", `Tipe daftar tidak dikenal: ${which}`);
    }

    const isFollowing = which === "following";
    const listKey = isFollowing ? "following" : "followers";
    const cursorKey = isFollowing ? "followingCursor" : "followersCursor";
    const doneKey = isFollowing ? "followingDone" : "followersDone";
    const pageKey = isFollowing ? "followingPage" : "followersPage";
    const seenCursorsKey = isFollowing ? "followingSeenCursors" : "followersSeenCursors";

    if (state[doneKey]) {
      return;
    }

    const list = state[listKey];
    const seenIds = new Set(list.map((u) => REL.userKey(u)).filter(Boolean));
    const seenCursors = new Set(state[seenCursorsKey] || []);
    let maxId = state[cursorKey] || null;

    while (!state[doneKey]) {
      if (stopRequested) {
        throw new CrawlControlError("STOPPED", "Proses dihentikan oleh pengguna.");
      }

      const nextPage = state[pageKey] + 1;
      const params = new URLSearchParams({ count: String(count) });
      if (which === "followers") {
        params.set("search_surface", "follow_list_page");
      }
      if (maxId !== null) {
        if (seenCursors.has(maxId)) {
          throw new CrawlControlError(
            "BAD_RESPONSE",
            `Pagination ${which} berulang (cursor duplikat). Menghentikan crawl untuk mencegah loop.`
          );
        }
        seenCursors.add(maxId);
        params.set("max_id", maxId);
      }

      const endpoint = CFG.ENDPOINTS.FRIENDSHIPS
        .replace("{userId}", encodeURIComponent(userId))
        .replace("{which}", which);
      const url = `${endpoint}?${params.toString()}`;

      state.phase = which;
      state.statusMessage = `Mengambil ${isFollowing ? "Following" : "Followers"} (halaman ${nextPage})...`;
      await persistState(state);

      const data = await fetchInstagramJson(url, state, {
        targetProfile: state.profile
      });

      if (!Array.isArray(data.users)) {
        throw new CrawlControlError(
          "BAD_RESPONSE",
          `Format respons ${which} tidak sesuai (field 'users' tidak ditemukan atau bukan array).`
        );
      }

      let chunkCount = 0;
      for (const rawUser of data.users) {
        if (!rawUser || typeof rawUser !== "object") continue;
        const cleanUser = sanitizeUser(rawUser);
        if (!cleanUser.pk || seenIds.has(cleanUser.pk)) continue;
        seenIds.add(cleanUser.pk);
        list.push(cleanUser);
        chunkCount += 1;
      }

      state[pageKey] = nextPage;
      state[seenCursorsKey] = Array.from(seenCursors);

      const nextMaxId = data.next_max_id ? String(data.next_max_id) : null;
      if (!nextMaxId) {
        state[cursorKey] = null;
        state[doneKey] = true;
      } else {
        state[cursorKey] = nextMaxId;
        maxId = nextMaxId;
      }

      state.statusMessage = `Mengambil ${isFollowing ? "Following" : "Followers"} — Halaman ${nextPage} (+${chunkCount}, total ${list.length})`;
      await persistState(state);

      if (!state[doneKey]) {
        await interruptibleSleep(randomDelayMs());
      }
    }
  }

  async function runCrawl(state) {
    isRunning = true;
    stopRequested = false;

    try {
      if (isUserOnLoginPage()) {
        throw new CrawlControlError(
          "AUTH_REQUIRED",
          "Anda sedang berada di halaman login Instagram. Silakan login terlebih dahulu."
        );
      }

      state.status = "running";
      state.errorMessage = "";
      state.requestsThisSession = 0;
      await persistState(state);

      // 1. Resolve profile jika belum tersimpan
      if (!state.userId || !state.profile) {
        state.phase = "resolving";
        const profile = await resolveProfile(state.targetUsername, state);
        state.profile = profile;
        state.userId = profile.id;
        state.statusMessage = `Akun @${profile.username} ditemukan!`;
        await persistState(state);
        await interruptibleSleep(randomDelayMs());
      }

      // 2. Fetch following
      if (!state.followingDone) {
        await fetchListPhase("following", state);
        if (!state.followersDone) {
          await interruptibleSleep(randomDelayMs());
        }
      }

      // 3. Fetch followers
      if (!state.followersDone) {
        await fetchListPhase("followers", state);
      }

      // 4. Selesai
      state.profile.following_count = state.following.length;
      state.profile.follower_count = state.followers.length;
      state.phase = "done";
      state.status = "completed";
      state.completedAt = Date.now();
      state.statusMessage = `Selesai! ${state.followers.length} followers, ${state.following.length} following diambil.`;
      await persistState(state);
    } catch (err) {
      if (err instanceof CrawlControlError) {
        if (err.code === "STOPPED") {
          state.status = "stopped";
          state.statusMessage = err.message;
          state.errorMessage = "";
        } else if (err.code === "SESSION_LIMIT") {
          state.status = "paused";
          state.statusMessage = err.message;
          state.errorMessage = "";
        } else {
          state.status = "error";
          state.errorMessage = err.message;
          state.statusMessage = "Berhenti karena kesalahan.";
        }
      } else {
        state.status = "error";
        state.errorMessage = err && err.message ? err.message : "Terjadi kesalahan tidak terduga.";
        state.statusMessage = "Berhenti karena kesalahan.";
      }
      await persistState(state);
    } finally {
      isRunning = false;
      stopRequested = false;
      activeFetchController = null;
    }
  }

  function createInitialState(username, maxRequestsPerSession) {
    return {
      status: "running",
      phase: "resolving",
      targetUsername: username,
      userId: null,
      profile: null,
      following: [],
      followers: [],
      followingCursor: null,
      followersCursor: null,
      followingDone: false,
      followersDone: false,
      followingPage: 0,
      followersPage: 0,
      followingSeenCursors: [],
      followersSeenCursors: [],
      requestsUsedTotal: 0,
      requestsThisSession: 0,
      maxRequestsPerSession,
      statusMessage: "Memulai analisis...",
      errorMessage: "",
      updatedAt: Date.now(),
      completedAt: null
    };
  }

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") {
      return false;
    }

    if (message.type === "GET_RUNTIME_STATUS") {
      sendResponse({ ok: true, isRunning });
      return false;
    }

    if (message.type === "STOP_CRAWL") {
      if (!isRunning) {
        sendResponse({ ok: true, wasRunning: false });
        return false;
      }
      stopRequested = true;
      if (activeFetchController) {
        activeFetchController.abort("USER_STOP");
      }
      sendResponse({ ok: true, wasRunning: true });
      return false;
    }

    if (message.type === "START_CRAWL") {
      if (isRunning) {
        sendResponse({ ok: false, error: "Proses sedang berjalan di tab ini." });
        return false;
      }
      try {
        const clean = normalizeUsername(message.username);
        const maxReq = Math.max(
          CFG.RATE_LIMIT.MIN_REQUESTS_PER_SESSION,
          Math.min(
            CFG.RATE_LIMIT.MAX_REQUESTS_PER_SESSION,
            Number(message.maxRequestsPerSession) || CFG.RATE_LIMIT.DEFAULT_MAX_REQUESTS_PER_SESSION
          )
        );
        const initialState = createInitialState(clean, maxReq);
        runCrawl(initialState);
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : "Username tidak valid."
        });
      }
      return false;
    }

    if (message.type === "RESUME_CRAWL") {
      if (isRunning) {
        sendResponse({ ok: false, error: "Proses sedang berjalan di tab ini." });
        return false;
      }
      storageGet(CFG.STORAGE_KEYS.CRAWL_STATE)
        .then((saved) => {
          if (!saved || !saved.targetUsername || saved.status === "completed") {
            sendResponse({ ok: false, error: "Tidak ada proses tertunda yang bisa dilanjutkan." });
            return;
          }
          const maxReq = Math.max(
            CFG.RATE_LIMIT.MIN_REQUESTS_PER_SESSION,
            Math.min(
              CFG.RATE_LIMIT.MAX_REQUESTS_PER_SESSION,
              Number(message.maxRequestsPerSession) ||
                saved.maxRequestsPerSession ||
                CFG.RATE_LIMIT.DEFAULT_MAX_REQUESTS_PER_SESSION
            )
          );
          saved.maxRequestsPerSession = maxReq;
          runCrawl(saved);
          sendResponse({ ok: true });
        })
        .catch((err) => {
          sendResponse({
            ok: false,
            error: err && err.message ? err.message : "Gagal memuat progress tersimpan."
          });
        });
      return true;
    }

    return false;
  });
})();
