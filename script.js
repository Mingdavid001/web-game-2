const GRID_ROWS = 5;
const GRID_COLS = 7;

const DIRECTIONS = {
  up: { dr: -1, dc: 0, arrow: "↑", label: "向上" },
  down: { dr: 1, dc: 0, arrow: "↓", label: "向下" },
  left: { dr: 0, dc: -1, arrow: "←", label: "向左" },
  right: { dr: 0, dc: 1, arrow: "→", label: "向右" }
};

// 食物图片
const FOOD_ASSETS = [
  "./assets/food/deb184567e258e2ffeead83d81d6cf27.jpg",
  "./assets/food/16aba53a698d2ff214291b18a63b6206.jpg",
  "./assets/food/a9669c409f2ffc5dcde1d9131577fdf8.jpg",
  "./assets/food/1f1889df68fe85f7e72427b7dfd1509f.jpg",
  "./assets/food/d119e0e41c4db9d1302fbdaabfd92e2e.jpg"
];

const ROCK_ASSET = "./assets/obstacle/stone.jpg";
const EXIT_ASSET = "./assets/obstacle/house.jpg";

// 出口固定在右上角 (row 0, col 6)
const EXIT_POS = { row: 0, col: 6 };

// 食物名称（中英文混合，更适合幼儿）
const FOOD_NAMES = ["河口凉皮", "史口烧鸡", "广饶肴驴肉", "黄河口大闸蟹", "利津水煎包"];

// 角色图片
const CHARACTER_ASSETS = [
  {
    id: "boy",
    name: "小男孩",
    sources: ["./assets/kid/0993e7b60c3f311fe03e749f12db66b3.jpg"]
  },
  {
    id: "girl",
    name: "小女孩",
    sources: ["./assets/kid/c2d150e40b4d72fb48baee898b100813.jpg"]
  }
];

const SOUND_ASSETS = {
  plan: "./audio/plan.wav",
  step: "./audio/step.wav",
  collect: "./audio/collect.wav",
  arrive: "./audio/arrive.wav",
  win: "./audio/win.wav",
  bump: "./audio/step.wav",
  exit: "./audio/win.wav"
};

const SOUND_VOLUMES = {
  plan: 0.72,
  step: 0.58,
  collect: 0.84,
  arrive: 0.82,
  win: 0.9,
  bump: 0.55,
  exit: 0.9
};

const PLAYER_CONFIG = [
  {
    id: "p1",
    label: "1",
    name: "小男孩",
    sub: "蓝色路线",
    theme: "blue",
    start: { row: 4, col: 0 }
  },
  {
    id: "p2",
    label: "2",
    name: "小女孩",
    sub: "绿色路线",
    theme: "green",
    start: { row: 4, col: 0 }
  }
];

const state = {
  mode: "single",
  soundEnabled: true,
  boards: [],
  audioContext: null,
  audioUnlocked: false,
  soundBank: new Map(),
  foodAssetSrcs: [],
  rockSrc: "",
  exitSrc: "",
  characterSrcs: new Map(),
  duoPhase: "input", // "input" | "moving" | "done"
  duoReadyCount: 0
};

const refs = {
  boards: document.getElementById("boards"),
  boardTemplate: document.getElementById("boardTemplate"),
  singleModeBtn: document.getElementById("singleModeBtn"),
  duoModeBtn: document.getElementById("duoModeBtn"),
  resetBtn: document.getElementById("resetBtn"),
  soundBtn: document.getElementById("soundBtn"),
  modeText: document.getElementById("modeText"),
  goalText: document.getElementById("goalText"),
  globalHint: document.getElementById("globalHint")
};

const characterById = new Map(CHARACTER_ASSETS.map((a) => [a.id, a]));

init();

async function init() {
  setupSoundBank();
  bindEvents();
  createBoards();
  render();
  await Promise.all([preloadFoodAssets(), preloadObstacleAssets(), preloadCharacterAssets()]);
  render();
}

function bindEvents() {
  document.addEventListener("pointerdown", primeAudio, { passive: true });
  document.addEventListener("keydown", primeAudio);

  refs.singleModeBtn.addEventListener("click", () => switchMode("single"));
  refs.duoModeBtn.addEventListener("click", () => switchMode("duo"));
  refs.resetBtn.addEventListener("click", () => {
    playTone("plan");
    createBoards();
    render();
  });
  refs.soundBtn.addEventListener("click", toggleSound);

  refs.boards.addEventListener("click", (event) => {
    const control = event.target.closest("[data-action]");
    if (!control) return;

    const boardIndex = Number(control.dataset.boardIndex);
    if (!Number.isInteger(boardIndex)) return;

    const action = control.dataset.action;

    if (action === "direction") {
      appendDirection(boardIndex, control.dataset.direction);
      return;
    }

    if (action === "undo") {
      undoDirection(boardIndex);
      return;
    }

    if (action === "confirm") {
      confirmRoute(boardIndex);
      return;
    }

    if (action === "avatar") {
      switchBoardCharacter(boardIndex, control.dataset.character);
    }
  });
}

function switchMode(nextMode) {
  if (state.mode === nextMode) return;
  playTone("plan");
  state.mode = nextMode;
  state.duoPhase = "input";
  state.duoReadyCount = 0;
  createBoards();
  render();
}

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  refs.soundBtn.textContent = state.soundEnabled ? "声音开" : "声音关";
  refs.soundBtn.setAttribute("aria-pressed", String(state.soundEnabled));
  if (state.soundEnabled) {
    playTone("plan");
  }
}

function createBoards() {
  state.boards.forEach(cancelBoardMovement);
  const playerCount = state.mode === "single" ? 1 : 2;

  // 双人模式：先生成共享的布局，两边地图完全一致
  let sharedFoodLayout = null;
  let sharedRockPositions = null;
  if (state.mode === "duo") {
    const sharedOccupied = new Set([coordKey(EXIT_POS), coordKey({ row: 4, col: 0 })]);
    sharedFoodLayout = generateFoodLayout();
    sharedFoodLayout.forEach((f) => sharedOccupied.add(coordKey(f)));
    sharedRockPositions = generateRockLayout(sharedOccupied);
  }

  state.boards = PLAYER_CONFIG.slice(0, playerCount).map((player, index) =>
    createBoardState(player, index, sharedFoodLayout, sharedRockPositions)
  );
  state.duoPhase = "input";
  state.duoReadyCount = 0;
}

function generateFoodLayout(existingOccupied) {
  // 在网格中放置 5 个食物（随机但不与起始点、出口重叠）
  const occupied = existingOccupied || new Set([coordKey(EXIT_POS), coordKey({ row: 4, col: 0 })]);
  const foodPositions = [];

  while (foodPositions.length < 5) {
    const r = Math.floor(Math.random() * GRID_ROWS);
    const c = Math.floor(Math.random() * GRID_COLS);
    const key = coordKey({ row: r, col: c });
    if (!occupied.has(key)) {
      occupied.add(key);
      foodPositions.push({ row: r, col: c, foodIndex: foodPositions.length });
    }
  }

  return foodPositions;
}

function generateRockLayout(occupied) {
  // 放置 2 个石头（随机但不与已占用位置重叠）
  const rocks = [];
  while (rocks.length < 2) {
    const r = Math.floor(Math.random() * GRID_ROWS);
    const c = Math.floor(Math.random() * GRID_COLS);
    const key = coordKey({ row: r, col: c });
    if (!occupied.has(key)) {
      occupied.add(key);
      rocks.push({ row: r, col: c });
    }
  }
  return rocks;
}

function createBoardState(player, index, sharedFoodLayout, sharedRockPositions) {
  const start = cloneCoord(player.start);
  const foodLayout = sharedFoodLayout || generateFoodLayout();
  const rockPositions = sharedRockPositions || generateRockLayout(new Set([coordKey(EXIT_POS), coordKey(start), ...foodLayout.map((f) => coordKey(f))]));

  return {
    player,
    position: start,
    pendingEnd: start,
    visited: new Set([coordKey(start)]),
    collected: new Set(), // food indices collected
    pendingDirections: [],
    previewCells: [],
    moving: false,
    moveToken: 0,
    stepsLeft: 0,
    selectedCharacter: state.mode === "duo" ? (index === 0 ? "boy" : "girl") : "boy",
    lastConfirmedCount: 0,
    score: 0,
    won: false,
    message: "点击下方方向键输入逃跑路线，再点确定路径，躲避石头！",
    foodLayout,
    rockPositions
  };
}

async function preloadFoodAssets() {
  const jobs = FOOD_ASSETS.map(async (src) => {
    const ok = await probeImage(src);
    return ok ? src : "";
  });
  state.foodAssetSrcs = await Promise.all(jobs);
}

async function preloadObstacleAssets() {
  state.rockSrc = (await probeImage(ROCK_ASSET)) ? ROCK_ASSET : "";
  state.exitSrc = (await probeImage(EXIT_ASSET)) ? EXIT_ASSET : "";
}

async function preloadCharacterAssets() {
  const jobs = CHARACTER_ASSETS.map(async (asset) => {
    const rawSrc = await resolveLocalImage(asset.sources);
    asset.rawSrc = rawSrc;
    asset.src = rawSrc ? await makeTransparentPortrait(rawSrc) : "";
    state.characterSrcs.set(asset.id, asset);
  });
  await Promise.all(jobs);
}

function setupSoundBank() {
  state.soundBank.clear();
  Object.entries(SOUND_ASSETS).forEach(([key, src]) => {
    const audio = new Audio(src);
    audio.preload = "auto";
    audio.volume = SOUND_VOLUMES[key] ?? 0.75;
    state.soundBank.set(key, audio);
  });
}

function primeAudio() {
  if (state.audioUnlocked) return;
  state.audioUnlocked = true;
  state.soundBank.forEach((audio) => audio.load());

  const primer = state.soundBank.get("plan");
  if (primer) {
    const clone = primer.cloneNode();
    clone.volume = 0.01;
    clone.play().then(() => {
      setTimeout(() => {
        clone.pause();
        clone.currentTime = 0;
      }, 20);
    }).catch(() => {});
  }
  ensureAudioContext();
}

async function resolveLocalImage(sources) {
  for (const source of sources) {
    if (await probeImage(source)) return source;
  }
  return "";
}

function probeImage(source) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = source;
  });
}

function makeTransparentPortrait(source) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, 420 / img.naturalWidth);
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) { resolve(source); return; }

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const dominant = g - Math.max(r, b);
          const isGreenScreen = g > 120 && dominant > 35 && g > r * 1.18 && g > b * 1.18;
          if (!isGreenScreen) continue;
          const softness = Math.min(1, dominant / 120);
          const alphaScale = Math.max(0, 1 - softness * 1.2);
          data[i + 3] = Math.round(data[i + 3] * alphaScale);
          if (data[i + 3] < 24) data[i + 3] = 0;
        }

        ctx.putImageData(imageData, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(source);
      }
    };
    img.onerror = () => resolve(source);
    img.src = source;
  });
}

function render() {
  refs.boards.dataset.mode = state.mode;
  refs.singleModeBtn.classList.toggle("is-active", state.mode === "single");
  refs.duoModeBtn.classList.toggle("is-active", state.mode === "duo");
  refs.modeText.textContent = state.mode === "single" ? "单屏逃脱" : "双人竞速";
  refs.goalText.textContent = state.mode === "single"
    ? "收集美食并跑进小房子获得胜利！"
    : "各自输入路线，美食多者胜，同分则箭头少者胜";
  refs.globalHint.textContent = state.mode === "single"
    ? "点击下方方向键输入逃跑路线，再点确定路径。躲避石头障碍！"
    : "两位选手分别输入箭头路线，到达小房子后比一比谁收集的美食更多！";

  refs.boards.innerHTML = "";
  state.boards.forEach((board, index) => {
    const node = renderBoard(board, index);
    if (board.won) node.classList.add("is-finished");
    refs.boards.appendChild(node);
  });
}

function renderBoard(board, boardIndex) {
  const node = refs.boardTemplate.content.firstElementChild.cloneNode(true);
  node.dataset.theme = board.player.theme;
  node.dataset.boardIndex = String(boardIndex);

  node.querySelector(".player-badge__label").textContent =
    `${board.player.sub} · ${getCharacter(board.selectedCharacter).name}`;
  node.querySelector(".player-badge__sub").textContent = board.player.name;
  node.querySelector(".board-score").textContent = `${board.score} 分`;
  node.querySelector(".board-steps").textContent = getBoardStepsText(board);
  node.querySelector(".board-status").textContent = summarizeBoardStatus(board);
  node.querySelector(".board-tip").textContent = board.message;
  node.querySelector(".board-arrow-count").textContent = String(board.lastConfirmedCount);

  // Food progress strip
  const stampStrip = node.querySelector(".stamp-strip");
  stampStrip.innerHTML = board.foodLayout.map((f, i) => {
    const collected = board.collected.has(i);
    const src = state.foodAssetSrcs[f.foodIndex] || "";
    const thumb = src
      ? `<div class="stamp-thumb"><img src="${src}" alt="${FOOD_NAMES[f.foodIndex]}"></div>`
      : `<div class="stamp-thumb stamp-thumb--fallback">${FOOD_NAMES[f.foodIndex]}</div>`;
    return `
      <div class="stamp-item ${collected ? "is-collected" : ""}">
        ${thumb}
        <div class="stamp-name">${FOOD_NAMES[f.foodIndex]}</div>
        <div class="stamp-check">✓</div>
      </div>
    `;
  }).join("");

  // Avatar switch
  const avatarSwitch = node.querySelector(".board-avatar-switch");
  avatarSwitch.innerHTML = CHARACTER_ASSETS.map((char) => `
    <button
      class="mini-avatar-btn ${board.selectedCharacter === char.id ? "is-active" : ""}"
      type="button"
      data-action="avatar"
      data-board-index="${boardIndex}"
      data-character="${char.id}"
      aria-label="切换为${char.name}"
    >
      ${char.name}
    </button>
  `).join("");

  const grid = node.querySelector(".board-grid");
  grid.innerHTML = buildGridMarkup(board);

  node.querySelectorAll("[data-action]").forEach((control) => {
    control.dataset.boardIndex = String(boardIndex);
  });

  return node;
}

function getBoardStepsText(board) {
  if (board.moving) return `执行中 ${board.stepsLeft} 步`;
  if (board.pendingDirections.length > 0) return `${board.pendingDirections.length} 个箭头`;
  return "待输入";
}

function summarizeBoardStatus(board) {
  if (board.won) return "太棒了，到达小房子啦！";
  if (board.collected.size === board.foodLayout.length) return "美食已全部收集！快去小房子！";
  if (board.pendingDirections.length > 0) return `待确认 ${board.pendingDirections.length} 个箭头`;
  return `还差 ${board.foodLayout.length - board.collected.size} 种美食`;
}

function buildGridMarkup(board) {
  const previewsByCell = new Map();
  board.previewCells.forEach((preview) => {
    const key = coordKey(preview);
    if (!previewsByCell.has(key)) previewsByCell.set(key, []);
    previewsByCell.get(key).push(preview);
  });

  const exitKey = coordKey(EXIT_POS);

  const markup = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const cellKey = coordKey({ row, col });
      const isVisited = board.visited.has(cellKey);
      const hasPlayer = board.position.row === row && board.position.col === col;
      const isRock = board.rockPositions.some((r) => coordKey(r) === cellKey);
      const isExit = exitKey === cellKey;
      const foodItem = board.foodLayout.find((f) => coordKey(f) === cellKey);
      const cellPreviews = previewsByCell.get(cellKey) || [];

      const classes = ["grid-cell"];
      if (isVisited) classes.push("is-visited");
      if (isRock) classes.push("is-rock");
      if (isExit) classes.push("is-exit");

      markup.push(`
        <div class="${classes.join(" ")}" role="gridcell" aria-label="第${row + 1}行第${col + 1}列">
          ${isRock && state.rockSrc ? `<div class="landmark-card"><img src="${state.rockSrc}" alt="石头"></div>` : ""}
          ${isRock && !state.rockSrc ? `<div class="landmark-fallback">石块</div>` : ""}
          ${isExit ? (state.exitSrc ? `<div class="landmark-card"><img src="${state.exitSrc}" alt="小房子"></div>` : `<div class="landmark-fallback">小房子</div>`) : ""}
          ${foodItem && !board.collected.has(foodItem.foodIndex) && !isExit
            ? `<div class="landmark-card"><img src="${state.foodAssetSrcs[foodItem.foodIndex] || ""}" alt="${FOOD_NAMES[foodItem.foodIndex]}"></div>`
            : ""}
          ${cellPreviews.map((p, i) => `
            <div class="path-arrow" style="animation-delay:${p.delay}ms; --stack-offset:${Math.min(i * 18, 36)}px;" aria-hidden="true">
              ${p.arrow}
            </div>
          `).join("")}
          ${hasPlayer ? renderTraveler(board) : ""}
        </div>
      `);
    }
  }
  return markup.join("");
}

function renderTraveler(board) {
  const character = getCharacter(board.selectedCharacter);
  const portrait = character.src
    ? `<img class="traveler__portrait" src="${character.src}" alt="${character.name}">`
    : `<div class="traveler__fallback">${board.player.label}</div>`;

  return `
    <div class="traveler" aria-hidden="true">
      <div class="traveler__glow"></div>
      <div class="traveler__frame">
        ${portrait}
        <span class="traveler__badge">${board.player.label}</span>
      </div>
    </div>
  `;
}

function getCharacter(characterId) {
  return characterById.get(characterId) || CHARACTER_ASSETS[0];
}

function switchBoardCharacter(boardIndex, characterId) {
  const board = state.boards[boardIndex];
  if (!board || board.selectedCharacter === characterId) return;

  board.selectedCharacter = characterId;
  playTone("plan");
  render();
}

function simulatePendingPath(start, directions, board) {
  let row = start.row;
  let col = start.col;
  const path = [cloneCoord(start)];
  const previewCells = [];
  const rockKeys = new Set(board.rockPositions.map((r) => coordKey(r)));

  for (let i = 0; i < directions.length; i += 1) {
    const direction = DIRECTIONS[directions[i]];
    if (!direction) continue;

    const nextRow = row + direction.dr;
    const nextCol = col + direction.dc;

    if (!isInsideGrid(nextRow, nextCol)) {
      return { valid: false, end: cloneCoord(path[path.length - 1]), path, previewCells, blocked: "boundary" };
    }

    if (rockKeys.has(coordKey({ row: nextRow, col: nextCol }))) {
      return { valid: false, end: cloneCoord(path[path.length - 1]), path, previewCells, blocked: "rock" };
    }

    row = nextRow;
    col = nextCol;
    const coord = { row, col };
    path.push(coord);
    previewCells.push({
      row, col,
      arrow: direction.arrow,
      delay: (i + 1) * 70
    });
  }

  return { valid: true, end: cloneCoord(path[path.length - 1]), path, previewCells, blocked: null };
}

function appendDirection(boardIndex, direction) {
  const board = state.boards[boardIndex];
  if (!board || board.moving || board.won) return;

  const simulation = simulatePendingPath(board.position, [...board.pendingDirections, direction], board);

  if (!simulation.valid) {
    board.message = simulation.blocked === "rock"
      ? "前面有石头挡路，请换个方向！"
      : "这一步会走出地图，请换个方向。";
    playTone("bump");
    // 添加短暂震动效果类
    board.shakeCell = simulation.end;
    setTimeout(() => { board.shakeCell = null; render(); }, 400);
    render();
    return;
  }

  board.pendingDirections.push(direction);
  board.previewCells = simulation.previewCells;
  board.pendingEnd = simulation.end;
  board.message = `已输入 ${board.pendingDirections.length} 个箭头。`;
  playTone("plan");
  render();
}

function undoDirection(boardIndex) {
  const board = state.boards[boardIndex];
  if (!board || board.moving || board.won) return;

  if (board.pendingDirections.length === 0) {
    board.message = "当前没有可撤回的箭头。";
    render();
    return;
  }

  board.pendingDirections.pop();
  const simulation = simulatePendingPath(board.position, board.pendingDirections, board);
  board.previewCells = simulation.previewCells;
  board.pendingEnd = simulation.end;
  board.message = board.pendingDirections.length > 0
    ? `已撤回，还剩 ${board.pendingDirections.length} 个箭头。`
    : "路径已清空，请重新输入。";
  playTone("plan");
  render();
}

// BFS 计算最短路径
function bfsShortestPath(start, goal, board) {
  const rockKeys = new Set(board.rockPositions.map((r) => coordKey(r)));
  const queue = [[start]];
  const visited = new Set([coordKey(start)]);

  while (queue.length > 0) {
    const path = queue.shift();
    const current = path[path.length - 1];

    if (current.row === goal.row && current.col === goal.col) {
      return path;
    }

    for (const dir of Object.values(DIRECTIONS)) {
      const nextRow = current.row + dir.dr;
      const nextCol = current.col + dir.dc;
      const nextKey = coordKey({ row: nextRow, col: nextCol });

      if (!isInsideGrid(nextRow, nextCol)) continue;
      if (visited.has(nextKey)) continue;
      if (rockKeys.has(nextKey)) continue;

      visited.add(nextKey);
      queue.push([...path, { row: nextRow, col: nextCol }]);
    }
  }

  return null;
}

async function confirmRoute(boardIndex) {
  const board = state.boards[boardIndex];
  if (!board || board.moving || board.won) return;

  if (board.pendingDirections.length === 0) {
    board.message = "请先按方向键输入路径，再点击确定路径。";
    render();
    return;
  }

  const simulation = simulatePendingPath(board.position, board.pendingDirections, board);
  if (!simulation.valid) {
    board.message = "当前路径无效，请先撤回再调整。";
    render();
    return;
  }

  // 开始计时（单人模式或双人中先确认的那个）

  const activeToken = board.moveToken + 1;
  board.moveToken = activeToken;
  board.moving = true;
  board.stepsLeft = board.pendingDirections.length;
  board.lastConfirmedCount = board.pendingDirections.length;
  board.message = `已确认 ${board.pendingDirections.length} 个箭头，正在逃跑中...`;
  playTone("plan");
  render();

  // 双人模式：等待双方都确认
  if (state.mode === "duo") {
    state.duoReadyCount += 1;
    if (state.duoReadyCount < state.boards.length) {
      board.message = `已确认，等待对方...`;
      board.pendingDirections = [];
      board.previewCells = [];
      board.moving = false;
      render();
      return;
    }
    // 双方都确认，同时开始移动
    state.duoPhase = "moving";
    board.message = "双方确认完毕，开始同时前进！";
    render();
    await wait(400);
  }

  // 动画移动
  for (let i = 1; i < simulation.path.length; i += 1) {
    await wait(280);
    if (board.moveToken !== activeToken) return;

    board.position = cloneCoord(simulation.path[i]);
    board.visited.add(coordKey(board.position));
    board.stepsLeft = simulation.path.length - 1 - i;

    // 检查是否收集食物
    collectFoodAt(board);

    const isExit = board.position.row === EXIT_POS.row && board.position.col === EXIT_POS.col;

    if (isExit) {
      board.won = true;
      board.message = `到达小房子！收集了 ${board.collected.size} 种美食，共 ${board.score} 分！`;
      playTone("win");
    } else if (board.stepsLeft > 0) {
      board.message = `还剩 ${board.stepsLeft} 步，快到小房子了！`;
      playTone("step");
    } else {
      board.message = `路线完成，收集了 ${board.collected.size} 种美食，共 ${board.score} 分。还没到小房子！`;
      playTone("arrive");
    }

    render();

    if (board.won) break;
  }

  if (board.moveToken !== activeToken) return;

  board.moving = false;
  board.pendingDirections = [];
  board.pendingEnd = cloneCoord(board.position);
  board.stepsLeft = 0;

  if (state.mode === "duo" && !board.won) {
    // 检查另一块板是否也完成了
    const otherBoard = state.boards.find((b, i) => i !== boardIndex);
    if (otherBoard && otherBoard.won) {
      resolveDuoWinner();
    } else if (state.duoPhase !== "done") {
      state.duoPhase = "done";
      resolveDuoWinner();
    }
  }

  render();
}

function collectFoodAt(board) {
  const foodHere = board.foodLayout.find(
    (f) => coordKey(f) === coordKey(board.position) && !board.collected.has(f.foodIndex)
  );
  if (foodHere) {
    board.collected.add(foodHere.foodIndex);
    board.score += 10;
    playTone("collect");
  }
}

function resolveDuoWinner() {
  const results = state.boards.map((b, i) => ({
    index: i,
    score: b.score,
    arrows: b.lastConfirmedCount,
    won: b.won
  }));

  // 先按是否到达出口排序（到达的排前面）
  results.sort((a, b) => {
    if (a.won !== b.won) return b.won ? 1 : -1;
    if (a.score !== b.score) return b.score - a.score;
    return a.arrows - b.arrows; // 同分则箭头少者胜
  });

  const winner = results[0];
  const winnerBoard = state.boards[winner.index];

  if (winner.won) {
    state.boards.forEach((b, i) => {
      if (i === winner.index) {
        b.message = `冠军！美食积分 ${b.score} 分，箭头 ${b.arrows} 个！`;
      } else {
        const other = results.find((r) => r.index === i);
        if (other.won) {
          b.message = `也很棒！美食积分 ${b.score} 分，箭头 ${b.arrows} 个。`;
        } else {
          b.message = `未能到达小房子。继续加油！`;
        }
      }
    });
  } else {
    state.boards.forEach((b, i) => {
      const r = results.find((x) => x.index === i);
      b.message = `美食积分 ${r.score} 分，箭头 ${r.arrows} 个。`;
    });
  }

  playTone("win");
  render();
}

function cancelBoardMovement(board) {
  board.moveToken += 1;
  board.moving = false;
  board.stepsLeft = 0;
}

function isInsideGrid(row, col) {
  return row >= 0 && row < GRID_ROWS && col >= 0 && col < GRID_COLS;
}

function cloneCoord(coord) {
  return { row: coord.row, col: coord.col };
}

function coordKey(coord) {
  return `${coord.row}-${coord.col}`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function playTone(type) {
  if (!state.soundEnabled) return;
  if (!state.audioUnlocked) primeAudio();

  const audio = state.soundBank.get(type) || state.soundBank.get("plan");
  if (audio && state.audioUnlocked) {
    const clone = audio.cloneNode();
    clone.volume = SOUND_VOLUMES[type] ?? audio.volume ?? 0.75;
    clone.play().catch(() => playSynthFallback(type));
    return;
  }

  playSynthFallback(type);
}

function ensureAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!state.audioContext) {
    state.audioContext = new AudioCtx();
  }
  if (state.audioContext.state === "suspended") {
    state.audioContext.resume().catch(() => {});
  }
  return state.audioContext;
}

function playSynthFallback(type) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const patterns = {
    plan: [{ frequency: 523, duration: 0.08, delay: 0, gain: 0.08 }],
    step: [{ frequency: 659, duration: 0.07, delay: 0, gain: 0.07 }],
    collect: [
      { frequency: 740, duration: 0.1, delay: 0, gain: 0.09 },
      { frequency: 988, duration: 0.1, delay: 0.1, gain: 0.07 }
    ],
    arrive: [
      { frequency: 659, duration: 0.1, delay: 0, gain: 0.085 },
      { frequency: 880, duration: 0.12, delay: 0.1, gain: 0.07 }
    ],
    win: [
      { frequency: 659, duration: 0.12, delay: 0, gain: 0.09 },
      { frequency: 784, duration: 0.14, delay: 0.12, gain: 0.08 },
      { frequency: 1047, duration: 0.18, delay: 0.26, gain: 0.075 }
    ],
    bump: [{ frequency: 200, duration: 0.1, delay: 0, gain: 0.06 }]
  };

  const tones = patterns[type] || patterns.step;
  const now = ctx.currentTime;

  tones.forEach((tone) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = tone.frequency;
    gain.gain.setValueAtTime(0.0001, now + tone.delay);
    gain.gain.exponentialRampToValueAtTime(tone.gain, now + tone.delay + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.delay + tone.duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + tone.delay);
    osc.stop(now + tone.delay + tone.duration + 0.02);
  });
}
