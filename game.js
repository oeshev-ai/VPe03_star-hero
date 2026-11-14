(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const levelEl = document.getElementById("level-num");
  const scoreEl = document.getElementById("score-num");
  const inventoryEl = document.getElementById("inventory");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayScore = document.getElementById("overlay-score");
  const overlayHint = document.getElementById("overlay-hint");
  const startScreen = document.getElementById("start-screen");
  const startBtn = document.getElementById("start-btn");

  const PARTICLE_TYPES = [
    { id: "proton", name: "Протоны", color: "#5ce1ff", points: 10, r: 8 },
    { id: "neutron", name: "Нейтроны", color: "#a78bfa", points: 12, r: 8 },
    { id: "electron", name: "Электроны", color: "#7dffb3", points: 8, r: 6 },
    { id: "quark", name: "Кварки", color: "#ff6bcb", points: 18, r: 7 },
    { id: "quasar", name: "Квазары", color: "#ffd166", points: 35, r: 10 },
    { id: "neutrino", name: "Нейтрино", color: "#9ad0ff", points: 15, r: 5 },
  ];

  const GRAVITY = 0.55;
  const MOVE_SPEED = 4.2;
  const JUMP_FORCE = -11.8;
  const FRICTION = 0.82;
  const TILE = 40;
  const GROUND_Y = H - TILE * 1.5;

  const keys = Object.create(null);
  let running = false;
  let transitioning = false;
  let level = 1;
  let score = 0;
  let levelScore = 0;
  let cameraX = 0;
  let levelWidth = 3200;
  let platforms = [];
  let collectibles = [];
  let starsBg = [];
  let inventory = createEmptyInventory();
  let goal = null;
  let player = null;
  let lastTime = 0;
  let animT = 0;

  function createEmptyInventory() {
    return Object.fromEntries(PARTICLE_TYPES.map((p) => [p.id, 0]));
  }

  function rand(min, max) {
    return Math.random() * (max - min) + min;
  }

  function randInt(min, max) {
    return Math.floor(rand(min, max + 1));
  }

  function pick(arr) {
    return arr[randInt(0, arr.length - 1)];
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function makeStars() {
    starsBg = Array.from({ length: 90 }, () => ({
      x: Math.random() * levelWidth,
      y: Math.random() * H,
      s: Math.random() * 1.8 + 0.4,
      a: Math.random() * 0.6 + 0.25,
      tw: Math.random() * Math.PI * 2,
    }));
  }

  function generateLevel(n) {
    platforms = [];
    collectibles = [];
    levelScore = 0;
    cameraX = 0;

    const difficulty = Math.min(n, 12);
    levelWidth = 2800 + difficulty * 220;

    platforms.push({ x: 0, y: GROUND_Y, w: 280, h: H - GROUND_Y, kind: "ground" });

    let x = 300;
    while (x < levelWidth - 420) {
      const gap = randInt(70, 110 + difficulty * 6);
      x += gap;

      const isGround = Math.random() < 0.55;
      if (isGround) {
        const w = randInt(140, 280 + Math.floor(difficulty * 8));
        platforms.push({
          x,
          y: GROUND_Y,
          w,
          h: H - GROUND_Y,
          kind: "ground",
        });

        if (Math.random() < 0.55) {
          const floatW = randInt(70, 130);
          const floatX = x + rand(20, Math.max(30, w - floatW - 20));
          const floatY = GROUND_Y - randInt(90, 170);
          platforms.push({ x: floatX, y: floatY, w: floatW, h: 18, kind: "float" });
          sprinkleCollectibles(floatX, floatY - 28, floatW, 1 + randInt(0, 2));
        }

        sprinkleCollectibles(x + 20, GROUND_Y - 30, w - 40, 2 + randInt(0, 3));
        x += w;
      } else {
        const steps = randInt(2, 4);
        let py = GROUND_Y - randInt(70, 120);
        for (let i = 0; i < steps; i++) {
          const w = randInt(80, 140);
          platforms.push({ x, y: py, w, h: 18, kind: "float" });
          sprinkleCollectibles(x + 10, py - 28, w - 20, 1 + randInt(0, 2));
          x += w + randInt(40, 90);
          py -= randInt(40, 70);
          if (py < 120) py = GROUND_Y - randInt(80, 140);
        }
      }
    }

    const finishPadW = 260;
    const finishX = levelWidth - finishPadW - 20;
    platforms.push({
      x: finishX,
      y: GROUND_Y,
      w: finishPadW,
      h: H - GROUND_Y,
      kind: "ground",
    });

    goal = {
      x: finishX + finishPadW / 2 - 18,
      y: GROUND_Y - 110,
      w: 36,
      h: 110,
    };

    // Safety floating platforms near goal
    platforms.push({
      x: finishX - 160,
      y: GROUND_Y - 100,
      w: 100,
      h: 18,
      kind: "float",
    });

    // Bonus quasar near finish sometimes
    if (Math.random() < 0.7) {
      const type = PARTICLE_TYPES.find((p) => p.id === "quasar");
      collectibles.push({
        ...type,
        x: finishX + 40,
        y: GROUND_Y - 50,
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    makeStars();

    player = {
      x: 60,
      y: GROUND_Y - 36,
      w: 28,
      h: 28,
      vx: 0,
      vy: 0,
      onGround: false,
      facing: 1,
      spin: 0,
    };
  }

  function sprinkleCollectibles(x, y, span, count) {
    if (span <= 20 || count <= 0) return;
    for (let i = 0; i < count; i++) {
      const type =
        Math.random() < 0.08
          ? PARTICLE_TYPES.find((p) => p.id === "quasar")
          : pick(PARTICLE_TYPES.filter((p) => p.id !== "quasar"));
      collectibles.push({
        ...type,
        x: x + (span / (count + 1)) * (i + 1),
        y: y - rand(0, 18),
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function renderInventory() {
    inventoryEl.innerHTML = PARTICLE_TYPES.map((p) => {
      const count = inventory[p.id] || 0;
      return `
        <div class="inv-item" title="+${p.points} очков">
          <span class="inv-dot" style="background:${p.color};color:${p.color}"></span>
          <span>${p.name}</span>
          <span class="inv-count">${count}</span>
        </div>`;
    }).join("");
  }

  function updateHud() {
    levelEl.textContent = String(level);
    scoreEl.textContent = String(score);
    renderInventory();
  }

  function handleInput() {
    const left = keys.ArrowLeft || keys.a || keys.A;
    const right = keys.ArrowRight || keys.d || keys.D;
    const jump = keys[" "] || keys.ArrowUp || keys.w || keys.W;

    if (left) {
      player.vx = -MOVE_SPEED;
      player.facing = -1;
    } else if (right) {
      player.vx = MOVE_SPEED;
      player.facing = 1;
    } else {
      player.vx *= FRICTION;
      if (Math.abs(player.vx) < 0.08) player.vx = 0;
    }

    if (jump && player.onGround) {
      player.vy = JUMP_FORCE;
      player.onGround = false;
    }
  }

  function resolveCollisions() {
    player.onGround = false;
    player.x += player.vx;
    player.y += player.vy;

    for (const p of platforms) {
      if (!rectsOverlap(player, p)) continue;

      const prevBottom = player.y - player.vy + player.h;
      const prevTop = player.y - player.vy;
      const prevLeft = player.x - player.vx;
      const prevRight = player.x - player.vx + player.w;

      // Landing on top
      if (player.vy >= 0 && prevBottom <= p.y + 4) {
        player.y = p.y - player.h;
        player.vy = 0;
        player.onGround = true;
        continue;
      }

      // Hit ceiling
      if (player.vy < 0 && prevTop >= p.y + p.h - 4) {
        player.y = p.y + p.h;
        player.vy = 0;
        continue;
      }

      // Side collisions
      if (player.vx > 0 && prevRight <= p.x + 2) {
        player.x = p.x - player.w;
        player.vx = 0;
      } else if (player.vx < 0 && prevLeft >= p.x + p.w - 2) {
        player.x = p.x + p.w;
        player.vx = 0;
      }
    }

    // World bounds
    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    }
    if (player.x + player.w > levelWidth) {
      player.x = levelWidth - player.w;
      player.vx = 0;
    }

    // Fell into void
    if (player.y > H + 40) {
      respawn();
    }
  }

  function respawn() {
    player.x = 60;
    player.y = GROUND_Y - 36;
    player.vx = 0;
    player.vy = 0;
    cameraX = 0;
  }

  function collectParticles() {
    const hitbox = {
      x: player.x + 2,
      y: player.y + 2,
      w: player.w - 4,
      h: player.h - 4,
    };

    for (const c of collectibles) {
      if (c.collected) continue;
      const box = { x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 };
      if (!rectsOverlap(hitbox, box)) continue;
      c.collected = true;
      inventory[c.id] += 1;
      score += c.points;
      levelScore += c.points;
      updateHud();
    }
  }

  function checkGoal() {
    if (transitioning) return;
    if (rectsOverlap(player, goal)) {
      completeLevel();
    }
  }

  function completeLevel() {
    transitioning = true;
    running = false;
    overlayTitle.textContent = `Уровень ${level} пройден!`;
    overlayScore.textContent = `Очки за уровень: ${levelScore} · Всего: ${score}`;
    overlayHint.textContent = "Следующий уровень через мгновение…";
    overlay.classList.remove("hidden");

    setTimeout(() => {
      level += 1;
      generateLevel(level);
      updateHud();
      overlay.classList.add("hidden");
      transitioning = false;
      running = true;
      lastTime = performance.now();
      requestAnimationFrame(loop);
    }, 2200);
  }

  function update(dt) {
    animT += dt;
    handleInput();
    player.vy += GRAVITY;
    if (player.vy > 16) player.vy = 16;
    resolveCollisions();
    player.spin += 0.12 + Math.abs(player.vx) * 0.04;
    collectParticles();
    checkGoal();

    const targetCam = player.x - W * 0.35;
    cameraX += (targetCam - cameraX) * 0.12;
    cameraX = Math.max(0, Math.min(cameraX, levelWidth - W));
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#050814");
    g.addColorStop(0.45, "#0b1230");
    g.addColorStop(1, "#140a28");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Nebula blobs
    const nebulae = [
      { x: 180 - cameraX * 0.15, y: 90, r: 160, c: "rgba(88, 60, 180, 0.18)" },
      { x: 620 - cameraX * 0.1, y: 220, r: 200, c: "rgba(40, 140, 180, 0.12)" },
      { x: 900 - cameraX * 0.2, y: 80, r: 140, c: "rgba(180, 60, 140, 0.1)" },
    ];
    for (const n of nebulae) {
      const grd = ctx.createRadialGradient(n.x, n.y, 10, n.x, n.y, n.r);
      grd.addColorStop(0, n.c);
      grd.addColorStop(1, "transparent");
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const s of starsBg) {
      const sx = s.x - cameraX * 0.35;
      if (sx < -4 || sx > W + 4) continue;
      const twinkle = 0.55 + Math.sin(animT * 2.2 + s.tw) * 0.45;
      ctx.globalAlpha = s.a * twinkle;
      ctx.fillStyle = "#dff6ff";
      ctx.fillRect(sx, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }

  function drawPlatforms() {
    for (const p of platforms) {
      const x = p.x - cameraX;
      if (x + p.w < -20 || x > W + 20) continue;

      if (p.kind === "ground") {
        const grd = ctx.createLinearGradient(0, p.y, 0, H);
        grd.addColorStop(0, "#2a1f55");
        grd.addColorStop(0.2, "#1a2748");
        grd.addColorStop(1, "#0c1428");
        ctx.fillStyle = grd;
        ctx.fillRect(x, p.y, p.w, p.h);

        ctx.fillStyle = "#5ce1ff";
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x, p.y, p.w, 5);
        ctx.globalAlpha = 1;

        // brick pattern
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = 1;
        for (let bx = 0; bx < p.w; bx += 32) {
          ctx.strokeRect(x + bx, p.y + 8, 30, 18);
        }
      } else {
        ctx.fillStyle = "#243056";
        roundRect(x, p.y, p.w, p.h, 6);
        ctx.fill();
        ctx.fillStyle = "#a78bfa";
        roundRect(x, p.y, p.w, 5, 4);
        ctx.fill();
        ctx.shadowColor = "rgba(167,139,250,0.45)";
        ctx.shadowBlur = 12;
        roundRect(x, p.y, p.w, 5, 4);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCollectibles() {
    for (const c of collectibles) {
      if (c.collected) continue;
      const x = c.x - cameraX;
      if (x < -20 || x > W + 20) continue;
      const bob = Math.sin(animT * 3 + c.phase) * 4;
      const y = c.y + bob;

      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = c.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = c.color;

      if (c.id === "quasar") {
        // star shape
        drawStarPath(0, 0, 5, c.r + 2, c.r * 0.45);
        ctx.fill();
        ctx.fillStyle = "#fff8d6";
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.id === "electron") {
        ctx.beginPath();
        ctx.ellipse(0, 0, c.r, c.r * 0.55, animT * 2 + c.phase, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.5)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, c.r + 4, c.r * 0.9, -animT + c.phase, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, c.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.beginPath();
        ctx.arc(-c.r * 0.25, -c.r * 0.25, c.r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawStarPath(cx, cy, spikes, outer, inner) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outer);
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
      rot += step;
    }
    ctx.lineTo(cx, cy - outer);
    ctx.closePath();
  }

  function drawGoal() {
    const x = goal.x - cameraX;
    if (x < -40 || x > W + 40) return;

    // Portal / finish beacon
    const pulse = 0.55 + Math.sin(animT * 3) * 0.25;
    const gx = x + goal.w / 2;
    const gy = goal.y + goal.h;

    const grd = ctx.createRadialGradient(gx, gy - 40, 4, gx, gy - 40, 50);
    grd.addColorStop(0, `rgba(255, 209, 102, ${0.55 * pulse})`);
    grd.addColorStop(1, "transparent");
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(gx, gy - 40, 50, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(92, 225, 255, ${0.4 + pulse * 0.4})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(gx, gy - 40, 16, 36, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#ffd166";
    ctx.shadowColor = "#ffd166";
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(gx, gy - 70, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "rgba(232,241,255,0.85)";
    ctx.font = "600 12px 'Space Grotesk', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("ФИНИШ", gx, goal.y - 8);
  }

  function drawPlayer() {
    const x = player.x - cameraX + player.w / 2;
    const y = player.y + player.h / 2;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(player.spin * 0.15 * player.facing);

    ctx.shadowColor = "#ffd166";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#ffd166";
    drawStarPath(0, 0, 5, 15, 7);
    ctx.fill();

    ctx.fillStyle = "#fff6c8";
    ctx.shadowBlur = 0;
    drawStarPath(0, 0, 5, 8, 3.5);
    ctx.fill();

    // cute eyes
    ctx.fillStyle = "#1a1430";
    ctx.beginPath();
    ctx.arc(-3.5, -1, 1.6, 0, Math.PI * 2);
    ctx.arc(3.5, -1, 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // soft glow under star
    ctx.fillStyle = "rgba(255, 209, 102, 0.15)";
    ctx.beginPath();
    ctx.ellipse(x, player.y + player.h + 4, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw() {
    drawBackground();
    drawPlatforms();
    drawGoal();
    drawCollectibles();
    drawPlayer();

    // vignette
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
    v.addColorStop(0, "transparent");
    v.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.033, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function startGame() {
    startScreen.classList.add("hidden");
    level = 1;
    score = 0;
    inventory = createEmptyInventory();
    generateLevel(level);
    updateHud();
    overlay.classList.add("hidden");
    transitioning = false;
    running = true;
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    keys[e.key] = true;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
      e.preventDefault();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.key] = false;
  });

  startBtn.addEventListener("click", startGame);

  // Idle preview on start screen
  inventory = createEmptyInventory();
  generateLevel(1);
  updateHud();
  draw();
})();
