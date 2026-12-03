(function (root) {
  "use strict";

  const CONFIG = {
    BASE_URL: "https://www.instagram.com",

    ENDPOINTS: {
      BULK_ROUTE_DEFINITIONS: "https://www.instagram.com/ajax/bulk-route-definitions/",
      FRIENDSHIPS: "https://www.instagram.com/api/v1/friendships/{userId}/{which}/",
      PROFILE_WEB: "https://www.instagram.com/{username}/"
    },

    /**
     * Header yang diizinkan oleh Fetch API browser (same-origin).
     * Catatan: user-agent, cookie, origin, referer, dan sec-fetch-*
     * adalah forbidden headers dan ditangani otomatis oleh browser.
     */
    HEADERS: {
      accept: "*/*",
      "x-ig-app-id": "936619743392459",
      "x-requested-with": "XMLHttpRequest"
    },

    COMET_HEADERS: {
      accept: "*/*",
      "content-type": "application/x-www-form-urlencoded",
      "x-asbd-id": "359341",
      "x-ig-d": "www"
    },

    COUNT: {
      followers: 200,
      following: 200
    },

    VALIDATION: {
      USERNAME_RE: /^[A-Za-z0-9._]{1,30}$/,
      USER_ID_RE: /^[0-9]+$/
    },

    RATE_LIMIT: {
      MIN_DELAY_MS: 1000,
      MAX_DELAY_MS: 3000,
      DEFAULT_MAX_REQUESTS_PER_SESSION: 40,
      MIN_REQUESTS_PER_SESSION: 5,
      MAX_REQUESTS_PER_SESSION: 300,
      MAX_RETRIES_429: 3,
      MAX_RETRIES_TRANSIENT: 3,
      BASE_429_BACKOFF_MS: 5000,
      BASE_TRANSIENT_BACKOFF_MS: 2000,
      RETRYABLE_STATUSES: [429, 500, 502, 503],
      REQUEST_TIMEOUT_MS: 30000
    },

    STORAGE_KEYS: {
      CRAWL_STATE: "ig_unfollower_crawl_state",
      SETTINGS: "ig_unfollower_settings"
    }
  };

  root.IGUnfollowerConfig = Object.freeze(CONFIG);
})(globalThis);
