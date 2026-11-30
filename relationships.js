(function (root) {
  "use strict";

  /**
   * Ambil kunci unik string untuk objek user Instagram, atau null jika tidak valid.
   * @param {object} user
   * @returns {string|null}
   */
  function userKey(user) {
    if (!user || typeof user !== "object") {
      return null;
    }
    const value = user.pk !== undefined && user.pk !== null ? user.pk : user.id;
    return value !== undefined && value !== null && String(value) !== ""
      ? String(value)
      : null;
  }

  /**
   * Bandingkan daftar followers dan following menggunakan Set.
   * Mengembalikan 5 kategori: unfollowers, fans, mutuals, following, followers.
   *
   * @param {Array<object>} followers
   * @param {Array<object>} following
   * @returns {{
   *   unfollowers: Array<object>,
   *   fans: Array<object>,
   *   mutuals: Array<object>,
   *   following: Array<object>,
   *   followers: Array<object>
   * }}
   */
  function compareUserLists(followers, following) {
    const safeFollowers = Array.isArray(followers) ? followers : [];
    const safeFollowing = Array.isArray(following) ? following : [];

    const validFollowers = safeFollowers.filter((u) => userKey(u) !== null);
    const validFollowing = safeFollowing.filter((u) => userKey(u) !== null);

    const followerKeys = new Set(validFollowers.map((u) => userKey(u)));
    const followingKeys = new Set(validFollowing.map((u) => userKey(u)));

    return {
      unfollowers: validFollowing.filter((u) => !followerKeys.has(userKey(u))),
      fans: validFollowers.filter((u) => !followingKeys.has(userKey(u))),
      mutuals: validFollowing.filter((u) => followerKeys.has(userKey(u))),
      following: validFollowing,
      followers: validFollowers
    };
  }

  root.IGRelationships = Object.freeze({
    userKey,
    compareUserLists
  });
})(globalThis);
