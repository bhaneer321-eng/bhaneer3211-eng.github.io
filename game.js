const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const root = document.querySelector(".game-root");
const scoreEl = document.querySelector(".score");
const bestHudEl = document.querySelector(".best");
const startOverlay = document.querySelector(".overlay.start");
const overOverlay = document.querySelector(".overlay.gameover");
const finalScoreEl = document.querySelector(".final-score");
const bestOverEl = document.querySelector(".best-score");
const startBtn = document.querySelector(".start-btn");
const restartBtn = document.querySelector(".restart-btn");
const muteBtn = document.querySelector(".mute");
const goAudio = document.getElementById("gameover-audio");
const startAudio = document.getElementById("start-audio");
const milestoneAudio = document.getElementById("milestone-audio");
const overBrandEl = document.querySelector(".overlay.gameover .brand");
const GAMEOVER_TRACKS = [
  "audio/kyu-re-madarchod-cid.mp3",
  "audio/kya-cheda-bhosdi.mp3"
];

const W = canvas.width;
const H = canvas.height;
const GROUND_H = 90;
const GRAVITY = 0.0014;
const JUMP_IMPULSE = -0.48;
const PIPE_SPEED = 0.22;
const PIPE_GAP = 170;
const PIPE_WIDTH = 80;
const PIPE_SPAWN_MS = 1450;

let lastTime = 0;
let running = false;
let score = 0;
let muted = false;
let audioReady = false;
const BEST_KEY = "flappy_meme_best";
let bestScore = 0;
const MAX_SCORE = 50;
let endReason = null;
const MILESTONES = {
  10: ["audio/chodu cid.MP3", "audio/chodu-cid.mp3"],
  20: ["audio/tum ek bkl.MP3", "audio/cid-tum-bkl-f.mp3"],
  30: ["audio/cid-acp-behn-choo.mp3", "audio/cid-acp-mc.mp3"],
  40: ["audio/ek-jhaat-bhar-ka-aadmi.mp3"],
  50: ["audio/cid-acp-pradyuman-chut-maari-jaari-hai-meme-made-with-Voicemod.mp3"]
};
const milestonePlayed = new Set();

const game = {
  bird: { x: W * 0.32, y: H * 0.48, vy: 0, r: 18, angle: 0, scale: 1, alive: true },
  pipes: [],
  nextSpawnAt: 0,
};

function resetGame() {
  score = 0;
  scoreEl.textContent = "0";
  bestHudEl.textContent = "Best: " + String(bestScore);
  endReason = null;
  game.bird.x = W * 0.32;
  game.bird.y = H * 0.48;
  game.bird.vy = 0;
  game.bird.angle = 0;
  game.bird.scale = 1;
  game.bird.alive = true;
  game.pipes = [];
  game.nextSpawnAt = 0;
}
function loadBest() {
  const v = Number(localStorage.getItem(BEST_KEY) || 0);
  bestScore = isNaN(v) ? 0 : v;
  bestHudEl.textContent = "Best: " + String(bestScore);
}
function saveBestIfNeeded() {
  if (score > bestScore) {
    bestScore = score;
    localStorage.setItem(BEST_KEY, String(bestScore));
  }
  bestHudEl.textContent = "Best: " + String(bestScore);
  bestOverEl.textContent = "Best: " + String(bestScore);
}

function getSpeedMultiplier() {
  return 1 + Math.min(0.6, score * 0.006);
}
function currentGap() {
  return Math.max(120, PIPE_GAP - Math.min(80, score * 0.5));
}

const AudioMan = (() => {
  let ctxA;
  let lastJumpAt = 0;
  let currentJump;
  let voices = [];
  function init() {
    if (!ctxA) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctxA = AC ? new AC() : null;
      audioReady = true;
    }
    if (window.speechSynthesis) {
      const loadVoices = () => { voices = speechSynthesis.getVoices() || []; };
      speechSynthesis.onvoiceschanged = loadVoices;
      loadVoices();
    }
  }
  function ensure() {
    if (!audioReady) init();
    if (ctxA && ctxA.state === "suspended" && !muted) ctxA.resume();
  }
  function jump() {
    const now = performance.now();
    if (now - lastJumpAt < 120) return;
    lastJumpAt = now;
    if (muted) return;
    ensure();
    if (!ctxA) return;
    if (currentJump) try { currentJump.stop(); } catch {}
    const o = ctxA.createOscillator();
    const g = ctxA.createGain();
    const f = ctxA.createBiquadFilter();
    o.type = "square";
    f.type = "lowpass";
    f.frequency.value = 1600;
    g.gain.setValueAtTime(0.0001, ctxA.currentTime);
    g.gain.exponentialRampToValueAtTime(0.6, ctxA.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, ctxA.currentTime + 0.28);
    o.frequency.setValueAtTime(720, ctxA.currentTime);
    o.frequency.exponentialRampToValueAtTime(220, ctxA.currentTime + 0.25);
    o.connect(f);
    f.connect(g);
    g.connect(ctxA.destination);
    o.start();
    currentJump = o;
    o.stop(ctxA.currentTime + 0.28);
  }
  function gameOver() {
    if (muted) return;
    ensure();
    if (goAudio && GAMEOVER_TRACKS.length) {
      let start = Math.floor(Math.random() * GAMEOVER_TRACKS.length);
      let attempts = 0;
      const tryPlay = () => {
        if (attempts >= GAMEOVER_TRACKS.length) return;
        const src = GAMEOVER_TRACKS[(start + attempts) % GAMEOVER_TRACKS.length];
        goAudio.src = src;
        try { goAudio.pause(); } catch {}
        try { goAudio.currentTime = 0; } catch {}
        goAudio.muted = muted;
        goAudio.play().catch(() => { attempts++; tryPlay(); });
      };
      tryPlay();
    }
  }
  function toggleMute() {
    muted = !muted;
    if (ctxA) {
      if (muted) ctxA.suspend();
      else ctxA.resume();
    }
    if (goAudio) goAudio.muted = muted;
    if (startAudio) startAudio.muted = muted;
    if (milestoneAudio) milestoneAudio.muted = muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  }
  return { init, jump, gameOver, toggleMute };
})();

function spawnPipe() {
  const gapH = currentGap();
  const minC = gapH / 2 + 60;
  const maxC = H - GROUND_H - gapH / 2 - 60;
  const gapCenter = minC + Math.random() * Math.max(0, (maxC - minC));
  const pipe = {
    x: W + 20,
    gapY: gapCenter,
    gapH: gapH,
    w: PIPE_WIDTH,
    scored: false,
  };
  game.pipes.push(pipe);
}

function collide(b, p) {
  const inX = b.x + b.r > p.x && b.x - b.r < p.x + p.w;
  if (!inX) return false;
  const topH = p.gapY - p.gapH / 2;
  const bottomY = p.gapY + p.gapH / 2;
  if (b.y - b.r < topH) return true;
  if (b.y + b.r > bottomY) return true;
  return false;
}

function update(dt) {
  if (!game.bird.alive) return;
  game.bird.vy += GRAVITY * dt;
  game.bird.y += game.bird.vy * dt;
  game.bird.angle = Math.max(-0.5, Math.min(0.8, game.bird.angle + 0.0025 * dt));
  game.bird.scale += (1 - game.bird.scale) * Math.min(1, dt * 0.01);
  if (game.bird.y + game.bird.r > H - GROUND_H) {
    game.bird.y = H - GROUND_H - game.bird.r;
    game.bird.alive = false;
  }
  if (game.bird.y - game.bird.r < 0) {
    game.bird.y = game.bird.r;
    game.bird.vy = 0;
  }
  if (game.nextSpawnAt <= 0) {
    spawnPipe();
    game.nextSpawnAt = PIPE_SPAWN_MS;
  } else {
    game.nextSpawnAt -= dt;
  }
  for (let i = 0; i < game.pipes.length; i++) {
    const p = game.pipes[i];
    p.x -= (PIPE_SPEED * getSpeedMultiplier()) * dt;
    if (!p.scored && p.x + p.w < game.bird.x - game.bird.r) {
      p.scored = true;
      score += 1;
      scoreEl.textContent = String(score);
      if (MILESTONES[score] && !milestonePlayed.has(score) && milestoneAudio) {
        milestonePlayed.add(score);
        const list = MILESTONES[score];
        let idx = 0;
        const tryPlayMilestone = () => {
          if (idx >= list.length) return;
          milestoneAudio.src = list[idx++];
          try { milestoneAudio.pause(); } catch {}
          try { milestoneAudio.currentTime = 0; } catch {}
          milestoneAudio.muted = muted;
          milestoneAudio.play().catch(() => tryPlayMilestone());
        };
        tryPlayMilestone();
      }
      if (score >= MAX_SCORE && !endReason) {
        endReason = "win";
        running = false;
        showGameOver();
        return;
      }
    }
    if (collide(game.bird, p)) {
      game.bird.alive = false;
      endReason = "lose";
    }
  }
  game.pipes = game.pipes.filter(p => p.x + p.w > -40);
  if (!game.bird.alive) {
    running = false;
    if (endReason === "lose") {
      AudioMan.gameOver();
      showGameOver();
      root.classList.remove("shake");
      void root.offsetWidth;
      root.classList.add("shake");
    } else {
      showGameOver();
    }
  }
}

function drawBackground() {
  ctx.clearRect(0, 0, W, H);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#a7f3d0");
  sky.addColorStop(1, "#6ee7b7");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#facc15";
  ctx.fillRect(0, H - GROUND_H, W, GROUND_H);
  ctx.fillStyle = "#fde047";
  for (let i = 0; i < W; i += 18) {
    ctx.fillRect(i, H - GROUND_H + 8, 10, 6);
  }
}

function drawPipes() {
  for (const p of game.pipes) {
    ctx.fillStyle = "#22c55e";
    const topH = p.gapY - p.gapH / 2;
    ctx.fillRect(p.x, 0, p.w, topH);
    const bottomY = p.gapY + p.gapH / 2;
    ctx.fillRect(p.x, bottomY, p.w, H - GROUND_H - bottomY);
    ctx.fillStyle = "#16a34a";
    ctx.fillRect(p.x - 3, topH - 12, p.w + 6, 16);
    ctx.fillRect(p.x - 3, bottomY - 4, p.w + 6, 16);
  }
}

function drawBird() {
  const b = game.bird;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  ctx.scale(b.scale, b.scale);
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.arc(0, 0, b.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f97316";
  ctx.beginPath();
  ctx.moveTo(b.r - 6, -6);
  ctx.lineTo(b.r + 12, 0);
  ctx.lineTo(b.r - 6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(-6, -6, 6, 0, Math.PI * 2);
  ctx.arc(6, -4, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(-6, -6, 2, 0, Math.PI * 2);
  ctx.arc(6, -4, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function render() {
  drawBackground();
  drawPipes();
  drawBird();
}

function frame(ts) {
  if (!running) return;
  if (!lastTime) lastTime = ts;
  const dt = Math.min(32, ts - lastTime);
  lastTime = ts;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

function startGame() {
  resetGame();
  startOverlay.classList.add("hidden");
  overOverlay.classList.add("hidden");
  running = true;
  lastTime = 0;
  bestOverEl.textContent = "Best: " + String(bestScore);
  if (startAudio) {
    try { startAudio.pause(); } catch {}
    try { startAudio.currentTime = 0; } catch {}
    startAudio.muted = muted;
    startAudio.play().catch(() => {});
  }
  requestAnimationFrame(frame);
}

function showGameOver() {
  finalScoreEl.textContent = "Score: " + String(score);
  saveBestIfNeeded();
  if (overBrandEl) {
    overBrandEl.textContent = endReason === "win" ? "Victory! " + String(MAX_SCORE) + "/" + String(MAX_SCORE) + " 🎉" : "Game Over, Mitron!";
  }
  overOverlay.classList.remove("hidden");
}

function jump() {
  if (!game.bird.alive) return;
  game.bird.vy = JUMP_IMPULSE;
  game.bird.angle = -0.5;
  game.bird.scale = 1.16;
  AudioMan.jump();
}

startBtn.addEventListener("click", () => {
  AudioMan.init();
  startGame();
});
restartBtn.addEventListener("click", () => {
  AudioMan.init();
  startGame();
});
muteBtn.addEventListener("click", () => {
  AudioMan.toggleMute();
});

canvas.addEventListener("pointerdown", () => {
  if (!running) return;
  jump();
});
document.addEventListener("keydown", (e) => {
  if (e.code === "Space") {
    e.preventDefault();
    if (!startOverlay.classList.contains("hidden") && !running) {
      AudioMan.init();
      startGame();
      return;
    }
    if (running) jump();
  }
});

render();
loadBest();
