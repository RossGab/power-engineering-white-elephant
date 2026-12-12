"use strict";
(function (root) {
  const tabs = [
    { id: 20101, name: "Players", headers: ["Player ID", "Email address", "Nickname", "Turn order", "Registration status", "Current gift ID"] },
    { id: 20102, name: "Gifts", headers: ["Gift ID", "Current owner ID", "Steal count", "Status"] },
    { id: 20103, name: "Game", headers: ["Session ID", "Phase", "Current player ID", "Round", "Last stolen gift ID", "Revision"] }
  ];
  function decodeSnapshot(valueRanges, identifyEmail = email => email) {
    const data = tabs.map((tab, index) => {
      const [header, ...rows] = valueRanges[index].values || [];
      if (!header || tab.headers.some((expected, i) => expected !== header[i])) {
        throw new Error("Unexpected headers in the " + tab.name + " tab.");
      }
      return rows;
    });

    const [playerRows, giftRows, gameRows] = data;
    if (!playerRows.length && !giftRows.length && !gameRows.length) return null;
    const state = gameRows[0] || [];
    const [, , , , , , , , revealId, revealAt, nextTurnAt, actor, giftId, action] = state;
    const index = value => value === "" || value == null ? null : Number(value) - 1;
    if (gameRows.length !== 1 || state[0] !== "white-elephant" ||
        !["setup", "playing", "finished"].includes(state[1]) ||
        !Number.isInteger(state[3]) || !Number.isInteger(state[5]) ||
        playerRows.some((row, i) => {
          const turnOrder = row[3] === "" || row[3] == null ? row[0] : row[3];
          return row[0] !== i + 1 || turnOrder !== i + 1 || typeof row[2] !== "string";
        }) ||
        giftRows.some((row, i) => row[0] !== i + 1 || !Number.isInteger(row[2]))) {
      throw new Error("The spreadsheet contains an invalid game snapshot.");
    }
    const registrations = new Map();
    for (const [, email, name, , , , deviceId] of playerRows) {
      if (email || deviceId) {
        registrations.set(email ? identifyEmail(email) : "device:" + deviceId, { email, name, deviceId });
      }
    }
    return {
      revision: state[5],
      registrations,
      game: {
        players: playerRows.map(row => row[2]),
        gifts: giftRows.map(row => ({ owner: index(row[1]), steals: row[2] })),
        phase: state[1], current: index(state[2]), round: state[3], blocked: index(state[4]),
        reveal: revealId ? { id: revealId, revealAt, nextTurnAt, actor, giftId, action } : undefined
      }
    };
  }
  function snapshotRequests(game, registrations, revision) {
    const byName = new Map([...registrations.values()].map(record => [record.name, record]));
    const held = new Map(game.gifts.map((gift, index) => [gift.owner, index + 1]));
    const id = index => index === null ? "" : index + 1;
    const data = [
      game.players.map((name, index) => {
        const record = byName.get(name);
        const status = record?.deviceId ? "Joined" : record?.email ? "Email verified" : "Host added";
        const row = [index + 1, record?.email || "", name, index + 1, status, held.get(index) || ""];
        if (game.nameOnly) row.push(record?.deviceId || "");
        return row;
      }),
      game.gifts.map((gift, index) => [
        index + 1, id(gift.owner), gift.steals, gift.owner === null ? "Unclaimed" : gift.steals >= 3 ? "Locked" : "Claimed"
      ]),
      [["white-elephant", game.phase, id(game.current), game.round, id(game.blocked), revision]]
    ];
    if (data.some(rows => rows.length > 999)) throw new Error("The sheet has reached its 999-row event limit.");
    return tabs.map((tab, index) => ({
      updateCells: {
        range: { sheetId: tab.id, startRowIndex: 1, endRowIndex: 1000, startColumnIndex: 0, endColumnIndex: tab.headers.length + (index === 0 && game.nameOnly ? 1 : 0) },
        rows: data[index].map(row => ({
          values: row.map(value => ({ userEnteredValue: typeof value === "number" ? { numberValue: value } : { stringValue: value } }))
        })),
        fields: "userEnteredValue"
      }
    }));
  }
  const snapshot = { tabs, decodeSnapshot, snapshotRequests };
  if (typeof module === "object" && module.exports) module.exports = snapshot;
  else root.whiteElephantSnapshot = snapshot;
})(globalThis);
