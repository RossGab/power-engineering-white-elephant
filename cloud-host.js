"use strict";

(function () {
  if (window.eventSession || location.origin !== "https://rossgab.github.io" ||
      ["1", "14"].includes(new URLSearchParams(location.search).get("demo"))) return;
  if (location.hash === "#display") {
    window.eventSession = { mode: "cloud-display" };
    return;
  }

  const endpoint = "https://script.google.com/macros/s/AKfycbwQh8mwVJwBQNkBv0rvIoprncJmCLpAadkvKOFrDaTmWTX22ZEw7crAmDZ7FrhA1puA/exec";
  const { decodeSnapshot, snapshotRequests } = window.whiteElephantSnapshot;
  let secret;
  let registrations = new Map();
  let loadedRevision = -1;

  async function call(key, action, payload = {}) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ action, secret: key, ...payload }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Couldn’t reach the host database. Try again.");
    const result = await response.json();
    if (!result.ok) {
      const error = new Error(result.status === 403 ? "Check your host key and try again." : result.error);
      error.status = result.status;
      throw error;
    }
    return result.data;
  }

  async function load(key = secret) {
    const { valueRanges, mobileChoices, nameOnly, joinOnline } = await call(key, "load");
    const snapshot = decodeSnapshot(valueRanges) || {
      game: { players: [], gifts: [], phase: "setup", round: 0, current: null, blocked: null },
      revision: 0, registrations: new Map()
    };
    if (snapshot.revision >= loadedRevision) {
      loadedRevision = snapshot.revision;
      registrations = snapshot.registrations;
    }
    return { game: { ...snapshot.game, mobileChoices: mobileChoices === true, nameOnly: nameOnly === true, joinOnline }, revision: snapshot.revision };
  }

  window.eventSession = {
    mode: "cloud-host",
    joinURLs: ["https://rossgab.github.io/power-engineering-white-elephant/join/"],
    async connect(key) {
      if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error("Enter the 64-character host key.");
      const state = await load(key);
      secret = key;
      return state;
    },
    load: () => load(),
    setJoinOnline: online => call(secret, "join-mode", { online }),
    async save(game, revision, { publishDraw, reset }) {
      if (loadedRevision > revision) return { state: await load(), conflict: true };
      const nextRegistrations = new Map([...registrations].filter(([, record]) => game.players.includes(record.name)));
      let result;
      try {
        result = await call(secret, "save", {
          requests: snapshotRequests(game, nextRegistrations, revision + 1),
          revision: revision + 1,
          publishDraw,
          reset
        });
      } catch (error) {
        if (error.status === 409) return { state: await load(), conflict: true };
        throw error;
      }
      loadedRevision = revision + 1;
      registrations = nextRegistrations;
      return { state: { game, revision: revision + 1, drawEndsAt: result?.drawEndsAt }, conflict: false };
    }
  };
})();
