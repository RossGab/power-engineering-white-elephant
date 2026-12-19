"use strict";

const session = window.eventSession;
const demo = !session && new URLSearchParams(location.search).get("demo");
const demoPhones = demo === "14";
const demoMode = demo === "1" || demoPhones;
const cloudHost = session?.mode === "cloud-host";
const cloudDisplay = session?.mode === "cloud-display";
const liveRehearsal = session?.mode === "online" && new URLSearchParams(location.search).get("rehearsal") === "1";
const connectedHost = cloudHost || session?.mode === "host";
const storageKey = "power-engineering-white-elephant-v1" +
  (demoPhones ? "-demo14" : demoMode ? "-demo" : cloudHost || cloudDisplay ? "-cloud" : "");
const drawKey = storageKey + "-turn-draw";
const avatarPrefix = storageKey + "-portrait:";
const sadAvatarPrefix = storageKey + "-sad-portrait:";
const publishedPortraitNames = ["Allan", "Angela", "angelo", "Ayel", "benj", "Jasmile", "JC",
  "jics", "larz", "mela", "pola", "riyo", "Ross", "trisha"];
const drawDuration = 10000;
const stealLimit = 3;
const view = document.querySelector("#view");
const titles = { dashboard: "Host controls", players: "Players", rules: "How to play" };

function newGame() {
  const players = demoMode ? ["Alex", "Sam", "Jamie", "Taylor", "Casey", "Robin"] : [];
  if (demoPhones) players.push("Morgan", "Jordan", "Avery", "Riley", "Drew", "Quinn", "Cameron", "Reese");
  return { players, gifts: [], phase: "setup", round: 0, current: null, blocked: null, mobileChoices: demoPhones };
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? newGame();
  } catch {
    return newGame();
  }
}

let game = cloudHost ? newGame() : load();
let revision = -1;
let saving = false;
let savedGame = null;
let draw = readDraw();
let drawTimer;
let hostUnlocked = false;
let publishedDrawEndsAt;
let demoPlayer;
let portraitLayout;

async function saveHostState({ publishDraw, reset }) {
  if (cloudHost) return session.save(game, revision, { publishDraw, reset });
  const response = await fetch("/api/game", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game, revision, publishDraw, reset })
  });
  const state = await response.json();
  if (!response.ok && response.status !== 409) throw new Error(state.error);
  return { state, conflict: response.status === 409 };
}

async function update(focus, { publishDraw = false, reset = false } = {}) {
  if (connectedHost) {
    saving = true;
    let saved = false;
    view.inert = true;
    document.querySelector("#reset").disabled = true;
    try {
      const { state, conflict } = await saveHostState({ publishDraw, reset });
      acceptGame(state);
      if (publishDraw) publishedDrawEndsAt = state.drawEndsAt;
      saved = !conflict;
      if (conflict) window.alert("The game changed. Review it and try again.");
    } catch {
      game = structuredClone(savedGame);
      window.alert("The change could not be saved. Check the connection and try again.");
    } finally {
      saving = false;
      view.inert = false;
      document.querySelector("#reset").disabled = false;
    }
    render();
    if (focus) document.querySelector(focus)?.focus();
    return saved;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(game));
  } catch {
    document.querySelector(".side-foot").textContent = "Storage unavailable · keep this tab open";
  }
  render();
  if (focus) document.querySelector(focus)?.focus();
  return true;
}

function readDraw() {
  try {
    return JSON.parse(localStorage.getItem(drawKey));
  } catch {
    return null;
  }
}

function turnDraw() {
  if (game.phase !== "setup" || !Array.isArray(draw?.order) ||
      draw.order.length !== game.players.length ||
      draw.order.some((name, index) => name !== game.players[index])) return null;
  return draw;
}

function shuffled(items) {
  const order = [...items];
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

async function drawTurnOrder() {
  if (saving || game.phase !== "setup" || game.players.length < 2 || turnDraw()?.endsAt > Date.now()) return;
  const order = shuffled(game.players);
  game.players = order;
  if (!await update(undefined, { publishDraw: true })) return;
  draw = { order: [...order], endsAt: publishedDrawEndsAt || Date.now() + drawDuration };
  try {
    localStorage.setItem(drawKey, JSON.stringify(draw));
  } catch {
    window.alert("This browser couldn’t share the spin with the presentation tab. The shuffled order is saved.");
  }
  render();
}

function acceptGame(state) {
  revision = state.revision;
  game = state.game;
  savedGame = structuredClone(game);
  if (cloudHost) {
    try {
      // The display receives game fields only. Credentials and registration records stay in memory.
      localStorage.setItem(storageKey, JSON.stringify(game));
    } catch {
      document.querySelector(".side-foot").textContent = "Browser storage unavailable · display updates are paused";
    }
  }
}

async function loadHostState() {
  if (cloudHost) return session.load();
  const response = await fetch("/api/game", { cache: "no-store" });
  if (!response.ok) throw new Error();
  return response.json();
}

async function refreshGame() {
  if (saving) return;
  try {
    const state = await loadHostState();
    if (saving || state.revision < revision ||
        (state.revision === revision && state.game.joinOnline === game.joinOnline)) return;
    const input = document.querySelector("#player-name");
    const restoreFocus = input && document.activeElement === input;
    acceptGame(state);
    render();
    const replacement = document.querySelector("#player-name");
    if (replacement && input) {
      replacement.value = input.value;
      if (restoreFocus) replacement.focus();
    }
    view.inert = false;
    document.querySelector("#reset").disabled = false;
  } catch {
    if (revision < 0) view.textContent = "Waiting for the local game server.";
  }
}

function start() {
  if (game.phase !== "setup" || game.players.length < 2 || turnDraw()?.endsAt > Date.now()) return;
  game.gifts = game.players.map(() => ({ owner: null, steals: 0 }));
  game.phase = "playing";
  game.current = 0;
  update("#board-note");
}

function chooseGift(index, chosenBy) {
  if (demoPhones && chosenBy !== undefined) game = load();
  if (game.phase !== "playing" || (game.mobileChoices && (!demoPhones || game.players[game.current] !== chosenBy)) ||
      game.reveal?.nextTurnAt > Date.now()) return;
  const gift = game.gifts[index];
  if (!gift || index === game.blocked || gift.steals >= stealLimit || gift.owner === game.current) return;
  const previousOwner = gift.owner;
  if (demoPhones) {
    const now = Date.now();
    game.reveal = {
      actor: chosenBy, giftId: index + 1, action: previousOwner === null ? "pick" : "steal",
      revealAt: now + 5500, nextTurnAt: now + 9000
    };
  }
  gift.owner = game.current;
  if (previousOwner !== null) {
    gift.steals++;
    game.current = previousOwner;
    game.blocked = index;
  } else {
    game.round++;
    game.blocked = null;
    if (game.round === game.players.length) {
      game.phase = "finished";
      game.current = null;
    } else {
      game.current = game.round;
    }
  }
  update("#board-note");
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function playerPortrait(name, className, prefix = avatarPrefix) {
  if (!name) return null;
  let source;
  try {
    source = localStorage.getItem(prefix + name);
  } catch {}
  if (!/^data:image\/(webp|png);base64,/.test(source || "")) {
    if (prefix !== avatarPrefix || demoMode) return null;
    return publishedPortrait(name, className);
  }
  const image = element("img", undefined, className);
  image.src = source;
  image.alt = "";
  return image;
}

function publishedPortrait(name, className) {
  const filename = publishedPortraitNames.find(candidate => candidate.toLowerCase() === name.trim().toLowerCase());
  if (!filename) return null;
  const image = element("img", undefined, className);
  image.src = "portraits/" + filename + ".png";
  image.alt = "";
  return image;
}

async function assignPortrait(name, file, prefix) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  const portrait = await createImageBitmap(file).catch(() => {
    throw new Error("That image could not be opened.");
  });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 320 / Math.max(portrait.width, portrait.height));
    canvas.width = Math.max(1, Math.round(portrait.width * scale));
    canvas.height = Math.max(1, Math.round(portrait.height * scale));
    canvas.getContext("2d").drawImage(portrait, 0, 0, canvas.width, canvas.height);
    if (!game.players.includes(name)) return;
    localStorage.setItem(prefix + name, canvas.toDataURL("image/webp", 0.88));
  } finally {
    portrait.close();
  }
}

function clearPortrait(name, prefix) {
  try {
    localStorage.removeItem(prefix + name);
  } catch {}
}

function portraitControls(actions, name, notice, prefix, label, current) {
  const file = element("input");
  file.type = "file";
  file.accept = "image/png,image/jpeg,image/webp";
  file.hidden = true;
  const assign = element("button", (current ? "Change " : "Assign ") + label, "outline");
  assign.setAttribute("aria-label", assign.textContent + " for " + name);
  assign.onclick = () => file.click();
  file.onchange = async () => {
    const image = file.files[0];
    if (!image) return;
    assign.disabled = true;
    notice.textContent = "";
    try {
      await assignPortrait(name, image, prefix);
      render();
    } catch (error) {
      notice.textContent = error.name === "QuotaExceededError" ? "This browser has run out of room for images." : error.message;
      file.value = "";
      assign.disabled = false;
    }
  };
  actions.append(assign, file);
  if (current) {
    const clear = element("button", "Clear " + label, "outline");
    clear.setAttribute("aria-label", clear.textContent + " for " + name);
    clear.onclick = () => {
      clearPortrait(name, prefix);
      render();
    };
    actions.append(clear);
  }
}

function dashboard() {
  view.append(document.querySelector("#dashboard-template").content.cloneNode(true));
  const { phase, players, gifts, current, blocked } = game;
  const claimed = gifts.filter(gift => gift.owner !== null).length;
  setText("status", { setup: demoMode ? "Demo game" : "Game setup", playing: "Game in progress", finished: "Exchange complete" }[phase]);
  setText("stat-players", players.length);
  setText("stat-claimed", claimed + " / " + players.length);
  setText("stat-steals", gifts.reduce((total, gift) => total + gift.steals, 0));
  setText("turn-note", phase === "setup" ? "Players take turns in the order shown." : "Track each player and their gift.");
  const notes = {
    setup: "Each player brings one gift. Keep all gifts wrapped.",
    playing: game.mobileChoices ? "The current player chooses on their phone." :
      current === null ? "" : players[current] + ", pick an unclaimed gift or steal an available one.",
    finished: "Every player has a gift."
  };
  setText("board-note", notes[phase]);
  const boardNote = document.querySelector("#board-note");
  boardNote.tabIndex = -1;
  const action = document.querySelector("#hero-action");
  if (cloudHost && typeof game.joinOnline === "boolean") {
    const online = game.joinOnline;
    const control = element("div", undefined, "join-mode-control");
    const label = element("p", "Phone join page · " + (online ? "Online" : "Offline"));
    const toggle = element("button", online ? "Set offline" : "Set online", "outline");
    const message = element("p");
    message.setAttribute("role", "status");
    control.append(label, toggle, message);
    action.closest(".hero").after(control);
    toggle.onclick = async () => {
      if (saving) return;
      saving = true;
      toggle.disabled = true;
      try {
        const result = await session.setJoinOnline(!online);
        acceptGame({ game: { ...game, joinOnline: result.joinOnline }, revision });
        render();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        saving = false;
        toggle.disabled = false;
      }
    };
  }
  if (phase === "setup") {
    action.textContent = players.length < 2 ? "Add players" : "Start exchange";
    action.onclick = players.length < 2 ? () => { location.hash = "players"; } : start;
    if (players.length >= 2) {
      const active = turnDraw();
      const spinning = active?.endsAt > Date.now();
      const roulette = element("button", spinning ? "Drawing turn order…" : active ? "Spin again" : "Spin for turn order", "outline draw-button");
      roulette.onclick = drawTurnOrder;
      roulette.disabled = spinning;
      action.disabled = spinning;
      action.after(roulette);
    }
  } else {
    action.remove();
  }

  const board = document.querySelector("#gifts");
  if (!gifts.length) board.append(element("p", "Gift slots appear when the exchange starts.", "empty"));
  gifts.forEach((gift, index) => {
    const unclaimed = gift.owner === null;
    const locked = gift.steals >= stealLimit;
    const card = element(game.mobileChoices ? "div" : "button", undefined, "gift");
    const icon = element("span", unclaimed ? "◇" : "◆", "gift-icon");
    icon.setAttribute("aria-hidden", "true");
    const label = "Gift " + (index + 1);
    const detail = unclaimed ? "Unclaimed" : players[gift.owner] + " · " +
      (locked ? "Locked" : index === blocked ? "Just stolen" : gift.steals + "/" + stealLimit + " steals");
    card.append(icon, element("strong", label), element("small", detail));
    if (!game.mobileChoices) {
      card.type = "button";
      card.disabled = phase !== "playing" || locked || index === blocked;
      card.setAttribute("aria-label", (unclaimed ? "Pick " : "Steal ") + label + ", " + detail);
      card.onclick = () => chooseGift(index);
    }
    board.append(card);
  });

  const turns = document.querySelector("#turns");
  players.forEach((name, index) => {
    const holding = gifts.findIndex(gift => gift.owner === index);
    const row = element("li", undefined, index === current ? "current" : "");
    if (index === current) row.setAttribute("aria-current", "step");
    row.append(element("span", String(index + 1).padStart(2, "0"), "ordinal"), element("strong", name));
    if (index === current || holding >= 0) {
      row.append(element("small", index === current ? "Picking now" : "Gift " + (holding + 1)));
    }
    turns.append(row);
  });
  if (!players.length) turns.append(element("li", "No players added yet."));
}

function roster() {
  const panel = element("section", undefined, "panel");
  panel.append(element("h2", "Player roster"), element("p", game.phase === "setup"
    ? "Add players in the order they’ll take their first turn."
    : "The roster is locked once the exchange starts."));
  if (game.phase === "setup" && connectedHost) {
    const links = element("div", undefined, "join-links");
    links.append(element("p", cloudHost ? "Share the registration link with guests." : "Share the registration link with guests on the same Wi-Fi."));
    const addresses = element("ul");
    session.joinURLs.forEach(url => {
      const row = element("li");
      const link = element("a", url);
      link.href = url;
      row.append(link);
      addresses.append(row);
    });
    links.append(addresses);
    panel.append(links);
  }
  if (game.phase === "setup") {
    const form = element("form", undefined, "player-form");
    const input = element("input");
    input.id = "player-name";
    input.placeholder = "Player name";
    input.setAttribute("aria-label", "Player name");
    input.required = true;
    input.maxLength = 50;
    const add = element("button", "Add player", "primary");
    form.append(input, add);
    input.oninput = () => input.setCustomValidity("");
    form.onsubmit = event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name || game.players.some(player => player.toLowerCase() === name.toLowerCase())) {
        input.setCustomValidity(name ? "That name is already on the roster." : "Enter a player name.");
        input.reportValidity();
        return;
      }
      game.players.push(name);
      update("#player-name");
    };
    panel.append(form);
  }
  const notice = element("p");
  notice.setAttribute("role", "status");
  const list = element("ol", undefined, "roster");
  game.players.forEach((name, index) => {
    const row = element("li");
    const identity = element("div", undefined, "roster-identity");
    const portrait = playerPortrait(name, "roster-portrait");
    const sadPortrait = playerPortrait(name, "roster-portrait roster-sad-portrait", sadAvatarPrefix);
    if (portrait) identity.append(portrait);
    if (sadPortrait) identity.append(sadPortrait);
    identity.append(element("span", (index + 1) + ". " + name));
    const actions = element("div", undefined, "roster-actions");
    portraitControls(actions, name, notice, avatarPrefix, "image", portrait);
    portraitControls(actions, name, notice, sadAvatarPrefix, "sad image", sadPortrait);
    if (game.phase === "setup") {
      const remove = element("button", "Remove", "outline");
      remove.setAttribute("aria-label", "Remove " + name);
      remove.onclick = async () => {
        game.players.splice(index, 1);
        if (await update("#player-name")) {
          clearPortrait(name, avatarPrefix);
          clearPortrait(name, sadAvatarPrefix);
        }
      };
      actions.append(remove);
    }
    row.append(identity, actions);
    list.append(row);
  });
  if (!game.players.length) list.append(element("li", "No players added yet."));
  panel.append(notice, list);
  view.append(panel);
}

function appendScreenPortrait(heading, name) {
  const portrait = playerPortrait(name, "screen-portrait");
  if (portrait) heading.append(portrait);
}

function addScreenPortraitRows(board, heading, players, loadPortrait = playerPortrait) {
  const portraitsByName = new Map(players.flatMap(name => {
    const portrait = loadPortrait(name, "finale-portrait");
    if (!portrait) return [];
    portrait.alt = name;
    return [[name, portrait]];
  }));
  if (!portraitsByName.size) {
    portraitLayout = null;
    return;
  }
  const names = [...portraitsByName.keys()].sort();
  const signature = JSON.stringify([game.phase, names]);
  if (portraitLayout?.signature !== signature) {
    portraitLayout = { signature, order: shuffled(names) };
  }
  const portraits = portraitLayout.order.map(name => portraitsByName.get(name));

  board.classList.add("screen-finale");
  const midway = Math.ceil(portraits.length / 2);
  const rows = [portraits.slice(0, midway), portraits.slice(midway)];
  rows.forEach((portraitsInRow, rowIndex) => {
    if (!portraitsInRow.length) return;
    const row = element("ul", undefined, "finale-portraits");
    row.setAttribute("aria-label", rowIndex ? "More player portraits" : "Player portraits");
    portraitsInRow.forEach((portrait, index) => {
      const slot = element("li");
      portrait.style.setProperty("--portrait-delay", -((index * 245 + rowIndex * 390) % 1400) + "ms");
      slot.append(portrait);
      row.append(slot);
    });
    if (rowIndex === 0) heading.before(row);
    else board.append(row);
  });
}

function stealTransfer(from, to, giftId, revealAt) {
  const transfer = element("div", undefined, "steal-transfer");
  transfer.style.setProperty("--steal-delay", -Math.min(3000, Math.max(0, Date.now() - revealAt)) + "ms");
  for (const [name, recipient] of [[from, false], [to, true]]) {
    const player = element("div", undefined, "steal-player " + (recipient ? "steal-winner" : "steal-loser"));
    const face = element("div", undefined, "steal-face");
    const portrait = playerPortrait(name, "steal-portrait") ||
      element("span", Array.from(name || "?")[0].toUpperCase(), "steal-initials");
    const sadPortrait = !recipient && playerPortrait(name, "steal-sad-portrait", sadAvatarPrefix);
    if (sadPortrait) portrait.classList.add("steal-normal-frame");
    face.append(portrait);
    const effect = element("div", undefined, recipient ? "steal-confetti" : "steal-tears");
    effect.setAttribute("aria-hidden", "true");
    const count = recipient ? 8 : 4;
    for (let index = 0; index < count; index++) effect.append(element("span"));
    if (recipient) {
      face.append(effect);
    } else {
      const sadFace = element("div", undefined, "steal-sad-face");
      sadFace.setAttribute("aria-hidden", "true");
      if (sadPortrait) sadFace.append(sadPortrait);
      else sadFace.append(element("span", undefined, "sad-brow sad-brow-left"),
        element("span", undefined, "sad-brow sad-brow-right"), element("span", undefined, "sad-mouth"), effect);
      face.append(sadFace);
    }
    player.append(face, element("small", recipient ? "THE GIFT SNATCHER" : "THE EX-OWNER"),
      element("strong", name || "Previous player"),
      element("span", recipient ? "A Christmas miracle. For me." : "I had plans for that box.", "steal-quip"));
    transfer.append(player);
  }
  const gift = element("div", undefined, "reveal-gift steal-gift");
  gift.setAttribute("aria-hidden", "true");
  gift.append(element("span", String(giftId)), element("span", "YOINK!", "steal-yoink"));
  transfer.append(gift);
  return transfer;
}

function rules() {
  const panel = element("section", undefined, "panel rules");
  panel.append(element("h2", "Exchange rules"));
  const steps = element("ol");
  [
    "Each player brings one wrapped gift. The host can spin to draw the turn order before the exchange starts.",
    "On your turn, pick an unclaimed gift or steal an unlocked gift from another player. Keep gifts wrapped.",
    "If someone steals your gift, pick again. You can pick an unclaimed gift or steal a different one.",
    "A gift is locked after three steals and stays with its current owner.",
    "Picking an unclaimed gift ends the round. The exchange ends when everyone has a gift."
  ].forEach(step => steps.append(element("li", step)));
  panel.append(steps);
  view.append(panel);
}

function drawSlotMachine({ order, endsAt }) {
  const machine = element("div", undefined, "draw-machine");
  machine.setAttribute("aria-hidden", "true");
  machine.style.setProperty("--draw-duration", drawDuration - 900 + "ms");
  machine.style.setProperty("--draw-delay", Math.min(0, endsAt - Date.now() - drawDuration) + "ms");

  const cards = order.map(name => {
    const card = element("div", undefined, "draw-card");
    const portrait = playerPortrait(name, "draw-portrait");
    card.append(portrait || element("span", Array.from(name)[0], "draw-initial"),
      element("span", name, "draw-name"));
    return card;
  });

  // Stagger the reels' starting positions and land all three on the first pick.
  [1, 2, 0].forEach((offset, index) => {
    const reel = element("div", undefined, "draw-reel");
    const track = element("div", undefined, "draw-track");
    const start = offset % order.length;
    const steps = order.length * (index + 2) - start;
    track.style.setProperty("--draw-travel", -(steps / (steps + 1) * 100) + "%");
    for (let step = 0; step <= steps; step++) {
      track.append(cards[(start + step) % cards.length].cloneNode(true));
    }
    reel.append(track);
    machine.append(reel);
  });
  return machine;
}

function presentationBoard() {
  const board = element("section", undefined, "screen-board");
  const canopy = element("div", undefined, "screen-canopy");
  const palms = element("div", undefined, "screen-palms");
  canopy.setAttribute("aria-hidden", "true");
  palms.setAttribute("aria-hidden", "true");
  board.append(palms, canopy);
  const heading = element("div", undefined, "screen-heading");
  heading.setAttribute("aria-live", "polite");
  return { board, heading };
}

function giftReminder() {
  document.body.classList.add("display-mode");
  document.title = "White Elephant Gift Reminders | Power Engineers";
  const { board, heading } = presentationBoard();
  board.classList.add("gift-reminder");
  heading.append(element("h1", "White Elephant Gift Reminders"),
    element("p", "December 19–20, 2026 · Akasya Villa", "screen-progress"),
    element("p", "Something useful sa bahay", "screen-action"),
    element("p", "Mga bawal: picture frame, walis tambo, arinola, sandok, at mga bagay na ayaw ninyong matanggap 💕", "screen-progress"));
  board.append(element("p", "Power Engineers · Christmas Get Together", "screen-brand"), heading);
  addScreenPortraitRows(board, heading, publishedPortraitNames, publishedPortrait);
  board.append(joinBrowserNote());
  view.replaceChildren(board);
}

function joinBrowserNote() {
  return element("p", "Open this link in Safari or Chrome. If you’re in Messenger, use its menu to open the link in your browser.", "screen-progress");
}

function screenDisplay() {
  const { phase, players, gifts, current, blocked } = game;
  const { board, heading } = presentationBoard();
  const banner = phase === "setup" ? "CHRISTMAS GET TOGETHER" : "POWER ENGINEERS · CHRISTMAS GET TOGETHER";
  board.append(element("div", banner, "screen-brand"), heading);

  const active = turnDraw();
  const reveal = game.reveal;
  if (reveal?.nextTurnAt > Date.now()) {
    const suspense = Date.now() < reveal.revealAt;
    board.classList.add("screen-gift-reveal");
    if (!suspense && reveal.action === "steal") {
      heading.append(element("h1", "Gift stolen"),
        stealTransfer(players[current], reveal.actor, reveal.giftId, reveal.revealAt),
        element("p", reveal.actor + " stole gift " + reveal.giftId, "screen-action"));
    } else {
      heading.append(element("p", suspense ? "CHOICE LOCKED IN" : "GIFT PICKED", "screen-status"));
      appendScreenPortrait(heading, reveal.actor);
      heading.append(element("h1", reveal.actor));
      const gift = element("div", suspense ? "?" : String(reveal.giftId), "reveal-gift" + (suspense ? " reveal-suspense" : ""));
      gift.setAttribute("aria-hidden", "true");
      heading.append(gift, element("p", suspense ? "The choice will be revealed in a moment…" :
        "Picked gift " + reveal.giftId, "screen-action"));
    }
  } else if (active) {
    if (active.endsAt > Date.now()) {
      board.classList.add("screen-draw");
      heading.append(element("h1", "Drawing the turn order"), drawSlotMachine(active));
    } else {
      heading.append(element("p", "FIRST TO PICK", "screen-status"));
      appendScreenPortrait(heading, players[0]);
      heading.append(element("h1", players[0]));
      const order = element("ol", undefined, "screen-order");
      order.setAttribute("aria-label", "Turn order");
      players.forEach(name => order.append(element("li", name)));
      board.append(order);
    }
  } else if (phase === "playing") {
    const claimed = gifts.filter(gift => gift.owner !== null).length;
    const available = gifts.flatMap((gift, index) => gift.owner !== null &&
      gift.steals < stealLimit && index !== blocked ? [index + 1] : []);
    const action = game.mobileChoices ? "Choose your gift on your phone." :
      available.length ? "Pick an unclaimed gift or steal an available gift." : "Pick a wrapped gift. Keep it wrapped.";
    heading.append(element("p", blocked === null ? "UP NOW" : "YOUR GIFT WAS STOLEN · PICK AGAIN", "screen-status"));
    appendScreenPortrait(heading, players[current]);
    heading.append(
      element("h1", players[current]),
      element("p", action, "screen-action")
    );
    if (available.length) {
      board.append(element("p", "Available to steal · " + available.join(", "), "screen-gifts"));
    }
    board.append(element("p", claimed + " / " + gifts.length + " gifts claimed", "screen-progress"));
  } else {
    const finished = phase === "finished";
    heading.append(
      element("h1", finished ? "Exchange complete" : "Power Engineers"),
      element("p", finished ? "Everyone has a gift. Happy holidays!" : "Waiting for the host to start White Elephant.", "screen-action")
    );
    if (!finished) board.append(element("p", "December 19–20, 2026 · Akasya Villa", "screen-progress"));
    addScreenPortraitRows(board, heading, cloudDisplay && !players.length ? publishedPortraitNames : players);
  }
  view.append(board);
}

function render() {
  window.clearTimeout(drawTimer);
  const active = turnDraw();
  const now = Date.now();
  const nextTransition = [active?.endsAt, game.reveal?.revealAt, game.reveal?.nextTurnAt]
    .filter(time => time > now).sort((a, b) => a - b)[0];
  if (nextTransition) drawTimer = window.setTimeout(render, nextTransition - now + 15);
  const route = location.hash.slice(1);
  const showingDemoPhone = demoPhones && route === "phone";
  const joining = ["join", "online", "preview"].includes(session?.mode);
  document.body.classList.toggle("join-mode", joining || showingDemoPhone);
  if (joining || showingDemoPhone) {
    document.body.classList.remove("display-mode");
    if (showingDemoPhone) renderDemoPhone();
    else if (session.mode === "online" && session.online === false) giftReminder();
    else registration();
    return;
  }
  const showingDisplay = cloudDisplay || route === "display";
  document.body.classList.toggle("display-mode", showingDisplay);
  view.replaceChildren();
  if (showingDisplay) {
    document.title = "Power Engineers | Screen display";
    screenDisplay();
    return;
  }
  if (cloudHost && !hostUnlocked) {
    unlockHost();
    return;
  }

  document.title = "Power Engineers | White Elephant";
  const page = Object.hasOwn(titles, route) ? route : "dashboard";
  setText("page-title", titles[page]);
  document.querySelectorAll("[data-page]").forEach(link => {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelector("#reset").hidden = game.players.length === 0;
  const phoneLink = document.querySelector("#demo-phone-link");
  if (phoneLink) phoneLink.hidden = !demoPhones;
  ({ dashboard, players: roster, rules })[page]();
}

function renderDemoPhone() {
  document.title = "Demo player phone | Power Engineers";
  const panel = element("section", undefined, "panel join-panel");
  panel.append(element("p", "14-player simulation", "join-event"), element("h1", "Player phone"));
  const select = element("select", undefined, "demo-player");
  select.id = "demo-player";
  const label = element("label", "Play as", "demo-player-label");
  label.htmlFor = select.id;
  for (const name of game.players) {
    const option = element("option", name);
    option.value = name;
    select.append(option);
  }
  if (!game.players.includes(demoPlayer)) demoPlayer = game.players[0];
  select.value = demoPlayer || "";
  select.onchange = () => {
    demoPlayer = select.value;
    render();
    document.querySelector("#demo-player")?.focus();
  };
  panel.append(label, select);
  const current = game.players[game.current];
  const revealing = game.reveal?.nextTurnAt > Date.now();
  const yourTurn = game.phase === "playing" && !revealing && current === demoPlayer;
  const active = turnDraw();
  if (active && active.endsAt <= Date.now()) {
    const position = game.players.indexOf(demoPlayer);
    if (position >= 0) panel.append(element("p", "You’re #" + (position + 1) + " in the turn order.", "phone-position"));
  }
  const message = element("p", revealing ? "Choice locked in. Watch the big screen." :
    game.phase === "finished" ? "The exchange is complete. Happy holidays!" :
    yourTurn ? "You’re up! Choose a gift." :
    current ? "Waiting for " + current + " to choose." : "Waiting for the host to start.", "phone-turn-message");
  message.setAttribute("role", "status");
  panel.append(message);
  if (!revealing && current && !yourTurn && game.phase === "playing") {
    const switchPlayer = element("button", "Switch to " + current, "outline");
    switchPlayer.onclick = () => {
      demoPlayer = current;
      render();
    };
    panel.append(switchPlayer);
  }
  if (yourTurn) {
    const grid = element("div", undefined, "phone-choice-grid");
    game.gifts.forEach((gift, index) => {
      if (index === game.blocked || gift.steals >= stealLimit || gift.owner === game.current) return;
      const choice = { id: index + 1, action: gift.owner === null ? "Pick" : "Steal", owner: game.players[gift.owner] };
      grid.append(phoneChoiceButton(grid, choice, () => chooseGift(index, demoPlayer)));
    });
    panel.append(grid);
  }
  view.replaceChildren(panel);
}

function phoneChoiceButton(grid, choice, onConfirm) {
  const action = choice.action === "Steal" ? "Steal" : "Pick";
  const button = element("button", undefined, "outline phone-choice");
  button.type = "button";
  button.append(element("strong", action + " gift " + choice.id));
  if (choice.owner) button.append(element("small", "From " + choice.owner));
  button.onclick = () => {
    const prompt = element("div", undefined, "phone-confirm");
    prompt.setAttribute("role", "group");
    prompt.setAttribute("aria-label", "Confirm gift choice");
    const question = action + " gift " + choice.id + (choice.owner ? " from " + choice.owner : "") + "?";
    const cancel = element("button", "Cancel", "outline");
    const confirm = element("button", "Confirm " + action.toLowerCase(), "primary");
    cancel.type = confirm.type = "button";
    const actions = element("div", undefined, "phone-confirm-actions");
    actions.append(cancel, confirm);
    prompt.append(element("p", question), actions);
    function close() {
      prompt.remove();
      grid.hidden = false;
    }
    cancel.onclick = () => {
      close();
      button.focus();
    };
    prompt.onkeydown = event => {
      if (event.key === "Escape") cancel.click();
    };
    confirm.onclick = () => {
      close();
      onConfirm();
    };
    grid.hidden = true;
    grid.after(prompt);
    cancel.focus();
  };
  return button;
}

function unlockHost() {
  setText("page-title", "Host controls");
  document.querySelector("#reset").hidden = true;
  const panel = element("section", undefined, "panel");
  const form = element("form", undefined, "host-unlock");
  const label = element("label", "Host key");
  label.htmlFor = "host-key";
  const input = element("input");
  input.type = "password";
  input.id = "host-key";
  input.required = true;
  input.autocomplete = "off";
  const button = element("button", "Unlock host controls", "primary");
  const status = element("p");
  status.setAttribute("role", "status");
  form.append(label, input, button);
  panel.append(element("h2", "Connect to the live game"), form, status);
  view.append(panel);

  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = "Connecting to Google Sheets…";
    const key = input.value.trim();
    input.value = "";
    try {
      acceptGame(await session.connect(key));
      hostUnlocked = true;
      document.querySelector(".side-foot").textContent = "Google Sheets · live game";
      window.setInterval(refreshGame, game.mobileChoices ? 2500 : 5000);
      render();
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
      input.focus();
    }
  };
}

async function onlineRegistration(action, data = {}) {
  const response = await fetch(session.endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify({ action: "join:" + action, ...data }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Registration is temporarily unavailable. Try again.");
  const result = await response.json();
  if (!result.ok) {
    const error = new Error(result.error || "Registration is temporarily unavailable. Try again.");
    error.status = result.status;
    throw error;
  }
  return result.data;
}

const phoneSessionKey = "power-engineering-white-elephant-player";
const phoneDeviceKey = "power-engineering-white-elephant-device";
let temporaryPhoneDevice;

function phoneDevice() {
  try {
    const saved = sessionStorage.getItem(phoneDeviceKey);
    if (saved) return saved;
  } catch {}
  if (!temporaryPhoneDevice) {
    temporaryPhoneDevice = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, "0")).join("");
  }
  try {
    sessionStorage.setItem(phoneDeviceKey, temporaryPhoneDevice);
  } catch {}
  return temporaryPhoneDevice;
}

function readPhoneSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(phoneSessionKey));
    if (saved?.endpoint === session.endpoint && typeof saved.name === "string" &&
        typeof saved.token === "string" && Number(saved.token.split(".")[1]) > Date.now()) return saved;
    sessionStorage.removeItem(phoneSessionKey);
  } catch {}
  return null;
}

function savePhoneSession(value) {
  try {
    if (value) sessionStorage.setItem(phoneSessionKey, JSON.stringify(value));
    else sessionStorage.removeItem(phoneSessionKey);
  } catch {}
}

function watchPhonePosition(panel, status, playerSession, signedOut) {
  const { token } = playerSession;
  let lastTurn;
  let choosing = false;
  const turnPanel = element("section", undefined, "phone-turn");
  status.after(turnPanel);

  function showTurn(draw) {
    const turn = [draw.phase, draw.revealing, draw.revision, draw.yourTurn].join(":");
    if (!draw.phase || turn === lastTurn) return;
    lastTurn = turn;
    if (liveRehearsal) {
      document.title = (draw.yourTurn ? "Your turn · " : "") + playerSession.name + " | White Elephant";
    }
    const message = element("p", draw.revealing ? "Choice locked in. Watch the big screen." :
      draw.phase === "finished" ? "The exchange is complete. Happy holidays!" :
      draw.yourTurn ? "You’re up! Choose a gift." :
      draw.current ? "Waiting for " + draw.current + " to choose." : "Waiting for the host to start.", "phone-turn-message");
    message.setAttribute("role", "status");
    turnPanel.replaceChildren(message);
    if (!draw.yourTurn) return;
    const grid = element("div", undefined, "phone-choice-grid");
    for (const choice of draw.choices) {
      const button = phoneChoiceButton(grid, choice, async () => {
        if (choosing) return;
        choosing = true;
        grid.inert = true;
        message.textContent = "Submitting your choice…";
        try {
          await onlineRegistration("choose", { token, giftId: choice.id, revision: draw.revision });
          grid.remove();
          message.textContent = "Choice locked in. Watch the big screen.";
        } catch (error) {
          message.textContent = error.message;
          grid.inert = false;
        } finally {
          choosing = false;
        }
      });
      grid.append(button);
    }
    turnPanel.append(grid);
  }

  async function check() {
    if (!panel.isConnected) return;
    let nextCheck = true;
    try {
      const closed = phoneAccessMessage();
      if (closed) {
        status.textContent = closed;
        return;
      }
      if (!document.hidden && !choosing) {
        const draw = await onlineRegistration("position", { token });
        if (!panel.isConnected || choosing) return;
        if (draw.drawId) {
          status.classList.add("phone-position");
          const position = "You’re #" + draw.position + " in the turn order (" + draw.count + " players).";
          if (status.textContent !== position) status.textContent = position;
          if (draw.drawId !== playerSession.lastDrawId) {
            playerSession.lastDrawId = draw.drawId;
            savePhoneSession(playerSession);
            navigator.vibrate?.([180, 100, 180]);
          }
        } else if (!draw.drawId && (!draw.phase || draw.phase === "setup")) {
          status.classList.remove("phone-position");
          status.textContent = "Keep this page open. Your turn number will appear after the spin.";
          if (playerSession.lastDrawId) {
            delete playerSession.lastDrawId;
            savePhoneSession(playerSession);
          }
        }
        showTurn(draw);
      }
    } catch (error) {
      if (error.status === 401) {
        savePhoneSession(null);
        nextCheck = false;
        signedOut(error.message);
      } else if (error.status === 423) {
        session.online = false;
        render();
      } else if (error.status === 403) {
        status.textContent = error.message;
        turnPanel.replaceChildren();
        nextCheck = false;
      }
    } finally {
      if (nextCheck && panel.isConnected && !phoneAccessMessage()) window.setTimeout(check, 3000);
    }
  }
  check();
}

const eventOpensAt = Date.parse("2026-12-19T00:00:00+08:00");
const eventClosesAt = Date.parse("2026-12-21T00:00:00+08:00");
function phoneAccessMessage(now = Date.now()) {
  if (now < eventOpensAt && !session?.allowEarlyTest) return "Come back on December 19 to sign in. See you there!";
  if (now >= eventClosesAt) return "The December 19–20 White Elephant event has ended. Sign-in is closed.";
  return "";
}

function registration() {
  const preview = session.mode === "preview";
  const restored = session.mode === "online" ? readPhoneSession() : null;
  document.title = "Join White Elephant | Power Engineers";
  const panel = element("section", undefined, "panel join-panel");
  const status = element("p");
  status.setAttribute("role", "status");
  const form = element("form", undefined, "player-form");
  const art = element("img", undefined, "join-art");
  art.src = "christmas-paper-cut.png";
  art.alt = "";
  panel.append(
    element("p", "Christmas Get Together", "join-event"),
    element("h1", "Power Engineers"),
    element("h2", "Join White Elephant"),
    element("p", "December 19–20, 2026 · Akasya Villa")
  );
  if (preview) panel.append(element("p", "Phone preview. Use a sample email."));
  if (liveRehearsal) {
    const another = element("a", "Open another player tab", "outline rehearsal-link");
    another.href = location.href;
    another.target = "_blank";
    another.rel = "noopener";
    panel.append(element("p", "Live rehearsal. These players are added to the event roster."), another);
  }
  panel.append(form, status, art);
  if (session.mode === "online") panel.append(joinBrowserNote());
  view.replaceChildren(panel);
  const accessMessage = !preview && (phoneAccessMessage() || (!restored && session.connectionError));
  if (accessMessage) {
    form.hidden = true;
    status.textContent = accessMessage;
    return;
  }
  if (session.mode === "online" && session.accepting === false) {
    status.textContent = session.nameOnly ? "New players can join when the game is in setup." :
      "New registrations are closed. Registered players can still sign in.";
  }

  let challengeId;

  function field(id, title, type) {
    const input = element("input");
    input.id = id;
    input.type = type;
    input.required = true;
    const label = element("label", title);
    label.htmlFor = id;
    form.append(label, input);
    return input;
  }

  function step(buttonLabel, action) {
    const submit = element("button", buttonLabel, "primary");
    form.append(submit);
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = "";
      try {
        await action();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    };
  }

  async function post(route, data) {
    const closed = phoneAccessMessage();
    if (closed) throw new Error(closed);
    if (session.mode === "online") return onlineRegistration(route, data);
    let response;
    try {
      response = await fetch("/api/join/" + route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
    } catch {
      throw new Error("Couldn’t reach the host. Check your Wi-Fi and try again.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  function complete(name, positionToken, restoredDrawId) {
    form.replaceChildren();
    form.hidden = true;
    panel.prepend(element("p", name, "player-nickname"));
    status.textContent = preview
      ? "Preview complete. A live registration would appear on the host roster."
      : "You’re on the roster, " + name + ". Watch the presentation screen for your turn.";
    if (positionToken && session.mode === "online") {
      if (liveRehearsal) document.title = name + " | White Elephant";
      const playerSession = { endpoint: session.endpoint, token: positionToken, name, lastDrawId: restoredDrawId };
      savePhoneSession(playerSession);
      status.textContent = "You’re on the roster, " + name + ". Keep this page open for your turn number.";
      watchPhonePosition(panel, status, playerSession, message => {
        registration();
        const nextStatus = view.querySelector(".join-panel [role='status']");
        if (nextStatus) nextStatus.textContent = message;
      });
    }
  }

  function enterName() {
    form.replaceChildren();
    const name = field("guest-name", "Your name on the roster", "text");
    name.autocomplete = "name";
    name.maxLength = 50;
    step("Complete registration", async () => {
      if (!name.value.trim()) throw new Error("Enter your name on the roster.");
      if (preview) return complete(name.value);
      const result = await post("finish", { challengeId, name: name.value, device: phoneDevice() });
      complete(result.name, result.positionToken);
    });
    name.focus();
  }

  function verifyEmail() {
    form.replaceChildren();
    status.textContent = preview ? "Use sample code 123456." : "Check your email for a six-digit code.";
    const code = field("email-code", "Sign-in code", "text");
    code.autocomplete = "one-time-code";
    code.inputMode = "numeric";
    code.maxLength = 6;
    code.pattern = "[0-9]{6}";
    step("Verify email", async () => {
      if (preview) {
        if (code.value !== "123456") throw new Error("Use sample code 123456.");
        return enterName();
      }
      const result = await post("verify", { challengeId, code: code.value });
      if (result.name) return complete(result.name, result.positionToken);
      challengeId = result.challengeId;
      enterName();
    });
    code.focus();
  }

  if (restored) {
    complete(restored.name, restored.token, restored.lastDrawId);
    return;
  }

  if (session.nameOnly) {
    const name = field("guest-name", "Nickname", "text");
    name.autocomplete = "nickname";
    name.maxLength = 50;
    step("Join the game", async () => {
      const result = await post("name", { name: name.value, device: phoneDevice() });
      complete(result.name, result.positionToken);
    });
    return;
  }

  const email = field("guest-email", "Email address", "email");
  email.autocomplete = "email";
  email.maxLength = 254;
  step("Send sign-in code", async () => {
    if (!preview) {
      const result = await post("email", { email: email.value });
      challengeId = result.challengeId;
    }
    verifyEmail();
  });
}

document.querySelector("#reset").onclick = () => {
  if (!window.confirm("Reset turns and gifts? All registered players will stay on the roster.")) return;
  const { players, mobileChoices, nameOnly, joinOnline } = game;
  game = { ...newGame(), players: [...players], mobileChoices, nameOnly, joinOnline };
  update(undefined, { reset: true }).then(saved => {
    if (!saved) return;
    draw = null;
    try { localStorage.removeItem(drawKey); } catch {}
    render();
  });
};
window.addEventListener("hashchange", render);
window.addEventListener("storage", event => {
  if ((event.key?.startsWith(avatarPrefix) || event.key?.startsWith(sadAvatarPrefix)) &&
      (cloudDisplay || location.hash === "#display" || location.hash === "#players")) {
    render();
  } else if (event.key === drawKey) {
    draw = readDraw();
    if (location.hash === "#display" || location.hash === "#dashboard" || location.hash === "#phone" || !location.hash) render();
  } else if ((!session || cloudDisplay) && event.key === storageKey) {
    game = load();
    render();
  }
});
function openOnlineRegistration() {
  if (phoneAccessMessage()) {
    render();
    return;
  }
  document.body.classList.add("join-mode");
  view.textContent = "Opening White Elephant registration…";
  onlineRegistration("status").then(result => {
    session.online = result.online;
    session.accepting = result.accepting;
    session.nameOnly = result.nameOnly === true;
  }).catch(() => {
    session.connectionError = "Sign-in is temporarily unavailable. Refresh the page to try again.";
  }).finally(render);
}

async function refreshJoinMode() {
  if (document.hidden) return;
  try {
    const result = await onlineRegistration("status");
    if (session.online === result.online) return;
    session.online = result.online;
    session.accepting = result.accepting;
    session.nameOnly = result.nameOnly === true;
    delete session.connectionError;
    render();
  } catch {}
}

if (session?.mode === "online") {
  openOnlineRegistration();
  window.setInterval(refreshJoinMode, 10000);
  const untilOpen = eventOpensAt - Date.now();
  if (!session.allowEarlyTest && untilOpen > 0 && untilOpen < 2147483647) {
    window.setTimeout(openOnlineRegistration, untilOpen);
  }
} else if (session?.mode === "host") {
  view.inert = true;
  document.querySelector("#reset").disabled = true;
  refreshGame();
  window.setInterval(refreshGame, 1000);
} else {
  render();
}
