"use strict";

const storageKey = "power-engineering-white-elephant-v1";
const stealLimit = 3;
const view = document.querySelector("#view");
const titles = { dashboard: "Host controls", players: "Players", rules: "How to play" };

function newGame() {
  return { players: [], gifts: [], phase: "setup", round: 0, current: null, blocked: null };
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? newGame();
  } catch {
    return newGame();
  }
}

let game = load();

function update(focus) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(game));
  } catch {
    document.querySelector(".side-foot").textContent = "Storage unavailable · keep this tab open";
  }
  render();
  if (focus) document.querySelector(focus)?.focus();
}

function start() {
  if (game.phase !== "setup" || game.players.length < 2) return;
  game.gifts = game.players.map(() => ({ owner: null, steals: 0 }));
  game.phase = "playing";
  game.current = 0;
  update("#board-note");
}

function chooseGift(index) {
  if (game.phase !== "playing") return;
  const gift = game.gifts[index];
  if (!gift || index === game.blocked || gift.steals >= stealLimit) return;
  const previousOwner = gift.owner;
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

function dashboard() {
  view.append(document.querySelector("#dashboard-template").content.cloneNode(true));
  const { phase, players, gifts, current, blocked } = game;
  const opened = gifts.filter(gift => gift.owner !== null).length;
  setText("status", { setup: "Game setup", playing: "Game in progress", finished: "Exchange complete" }[phase]);
  setText("stat-players", players.length);
  setText("stat-open", opened + " / " + players.length);
  setText("stat-steals", gifts.reduce((total, gift) => total + gift.steals, 0));
  setText("turn-note", phase === "setup" ? "Players take turns in the order shown." : "Track each player and their gift.");
  const notes = {
    setup: "Each player brings one wrapped gift.",
    playing: current === null ? "" : players[current] + ", open a gift or steal an available one.",
    finished: "Every player has a gift."
  };
  setText("board-note", notes[phase]);
  const boardNote = document.querySelector("#board-note");
  boardNote.tabIndex = -1;
  const action = document.querySelector("#hero-action");
  if (phase === "setup") {
    action.textContent = players.length < 2 ? "Add players" : "Start exchange";
    action.onclick = players.length < 2 ? () => { location.hash = "players"; } : start;
  } else {
    action.remove();
  }

  const board = document.querySelector("#gifts");
  if (!gifts.length) board.append(element("p", "Gift slots appear when the exchange starts.", "empty"));
  gifts.forEach((gift, index) => {
    const wrapped = gift.owner === null;
    const locked = gift.steals >= stealLimit;
    const button = element("button", undefined, "gift");
    button.type = "button";
    button.disabled = phase !== "playing" || locked || index === blocked;
    const icon = element("span", wrapped ? "◇" : "◆", "gift-icon");
    icon.setAttribute("aria-hidden", "true");
    const label = "Gift " + (index + 1);
    const detail = wrapped ? "Wrapped" : players[gift.owner] + " · " +
      (locked ? "Locked" : index === blocked ? "Just stolen" : gift.steals + "/" + stealLimit + " steals");
    button.append(icon, element("strong", label), element("small", detail));
    button.setAttribute("aria-label", (wrapped ? "Open " : "Steal ") + label + ", " + detail);
    button.onclick = () => chooseGift(index);
    board.append(button);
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
  const list = element("ol", undefined, "roster");
  game.players.forEach((name, index) => {
    const row = element("li");
    row.append(element("span", (index + 1) + ". " + name));
    if (game.phase === "setup") {
      const remove = element("button", "Remove", "outline");
      remove.setAttribute("aria-label", "Remove " + name);
      remove.onclick = () => {
        game.players.splice(index, 1);
        update("#player-name");
      };
      row.append(remove);
    }
    list.append(row);
  });
  if (!game.players.length) list.append(element("li", "No players added yet."));
  panel.append(list);
  view.append(panel);
}

function rules() {
  const panel = element("section", undefined, "panel rules");
  panel.append(element("h2", "Exchange rules"));
  const steps = element("ol");
  [
    "Each player brings one wrapped gift. The host adds everyone in the agreed turn order.",
    "On your turn, open a wrapped gift or steal an unlocked gift from another player.",
    "If someone steals your gift, pick again. You can open a gift or steal a different one.",
    "A gift is locked after three steals and stays with its current owner.",
    "Opening a wrapped gift ends the round. The exchange ends when every gift has been opened."
  ].forEach(step => steps.append(element("li", step)));
  panel.append(steps);
  view.append(panel);
}

function screenDisplay() {
  const { phase, players, gifts, current, blocked } = game;
  const board = element("section", undefined, "screen-board");
  const canopy = element("div", undefined, "screen-canopy");
  canopy.setAttribute("aria-hidden", "true");
  board.append(canopy);
  const heading = element("div", undefined, "screen-heading");
  heading.setAttribute("aria-live", "polite");
  if (phase !== "setup") board.append(element("div", "POWER ENGINEERS · CHRISTMAS GET TOGETHER", "screen-brand"));
  board.append(heading);

  if (phase === "playing") {
    const opened = gifts.filter(gift => gift.owner !== null).length;
    const available = gifts.flatMap((gift, index) => gift.owner !== null &&
      gift.steals < stealLimit && index !== blocked ? [index + 1] : []);
    const action = available.length ? "Open a wrapped gift or steal an available gift." : "Open a wrapped gift.";
    heading.append(
      element("p", blocked === null ? "UP NOW" : "YOUR GIFT WAS STOLEN · PICK AGAIN", "screen-status"),
      element("h1", players[current]),
      element("p", action, "screen-action")
    );
    if (available.length) {
      board.append(element("p", "Available to steal · " + available.join(", "), "screen-gifts"));
    }
    board.append(element("p", opened + " / " + gifts.length + " gifts opened", "screen-progress"));
  } else if (phase === "finished") {
    heading.append(
      element("h1", "Exchange complete"),
      element("p", "Everyone has a gift. Happy holidays!", "screen-action")
    );
  } else {
    heading.append(
      element("h1", "Power Engineers"),
      element("p", "Christmas", "screen-script"),
      element("p", "Get Together", "screen-subtitle")
    );
    board.append(
      element("p", "December 19–20, 2026", "screen-date"),
      element("p", "Akasya Villa", "screen-venue"),
      element("p", "Waiting for White Elephant to start", "screen-waiting")
    );
  }
  view.append(board);
}

function render() {
  const route = location.hash.slice(1);
  const showingDisplay = route === "display";
  document.body.classList.toggle("display-mode", showingDisplay);
  view.replaceChildren();
  if (showingDisplay) {
    document.title = "Power Engineers | Screen display";
    screenDisplay();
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
  ({ dashboard, players: roster, rules })[page]();
}

document.querySelector("#reset").onclick = () => {
  if (!window.confirm("Reset the exchange and remove all players and gifts?")) return;
  game = newGame();
  update();
};
window.addEventListener("hashchange", render);
window.addEventListener("storage", event => {
  if (event.key === storageKey) {
    game = load();
    render();
  }
});
render();
