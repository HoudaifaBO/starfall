"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const W = 390;
const H = 700;
const STORAGE = {
  best: "starfall_best",
  credits: "starfall_credits",
  upgrades: "starfall_upgrades",
};

const DEFAULT_UPGRADES = {
  armor: 0,
  fire: 0,
  pulse: 0,
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const rand = (min, max) => Math.random() * (max - min) + min;

function readNumber(key, fallback = 0) {
  if (typeof window === "undefined") return fallback;
  const value = Number(localStorage.getItem(key));
  return Number.isFinite(value) ? value : fallback;
}

function readUpgrades() {
  if (typeof window === "undefined") return DEFAULT_UPGRADES;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE.upgrades) || "{}");
    return {
      armor: clamp(Number(parsed.armor) || 0, 0, 4),
      fire: clamp(Number(parsed.fire) || 0, 0, 4),
      pulse: clamp(Number(parsed.pulse) || 0, 0, 4),
    };
  } catch {
    return DEFAULT_UPGRADES;
  }
}

function vibrate(pattern) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(pattern);
  }
}

function playTone(kind = "shot", muted = false) {
  if (muted || typeof window === "undefined") return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;

  const ctx = new Ctx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const now = ctx.currentTime;

  const profiles = {
    shot: [620, 0.025, "square", 0.018],
    hit: [130, 0.08, "sawtooth", 0.045],
    coin: [880, 0.06, "sine", 0.035],
    pulse: [220, 0.18, "sine", 0.06],
    boss: [85, 0.22, "sawtooth", 0.065],
    power: [720, 0.12, "triangle", 0.045],
  };
  const [freq, duration, type, volume] = profiles[kind] || profiles.shot;

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (kind === "pulse") {
    osc.frequency.exponentialRampToValueAtTime(720, now + duration);
  }

  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
  osc.onended = () => ctx.close();
}

function circleHit(a, b, padding = 0) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const rr = (a.r || 0) + (b.r || 0) + padding;
  return dx * dx + dy * dy <= rr * rr;
}

function makeStars(count = 75) {
  return Array.from({ length: count }, () => ({
    x: rand(0, W),
    y: rand(0, H),
    s: rand(0.6, 2.4),
    v: rand(12, 45),
    a: rand(0.15, 0.8),
  }));
}

function createGame(upgrades) {
  return {
    running: true,
    paused: false,
    time: 0,
    lastTime: 0,
    sectorTime: 0,
    sector: 1,
    score: 0,
    runCredits: 0,
    combo: 1,
    comboTimer: 0,
    kills: 0,
    nextBossAt: 4,
    bossActive: false,
    spawnTimer: 0,
    enemyShotTimer: 0,
    fireTimer: 0,
    powerTimer: 0,
    rapidTimer: 0,
    invuln: 0,
    shake: 0,
    flash: 0,
    message: "Swipe to move. Auto-fire is active.",
    pulseCooldown: 0,
    pulseCooldownMax: Math.max(5.2, 9 - upgrades.pulse * 0.8),
    player: {
      x: W / 2,
      y: H - 92,
      r: 15,
      hp: 3 + upgrades.armor,
      maxHp: 3 + upgrades.armor,
      targetX: W / 2,
      targetY: H - 92,
    },
    bullets: [],
    enemyBullets: [],
    enemies: [],
    pickups: [],
    particles: [],
    texts: [],
    stars: makeStars(),
    upgrades,
  };
}

function drawShip(ctx, x, y, r, invuln, tilt = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  if (invuln > 0 && Math.floor(invuln * 12) % 2 === 0) ctx.globalAlpha = 0.35;

  ctx.shadowBlur = 18;
  ctx.shadowColor = "#74f7ff";
  ctx.strokeStyle = "#bffcff";
  ctx.fillStyle = "#0b2634";
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.moveTo(0, -r * 1.45);
  ctx.lineTo(r * 0.92, r * 0.92);
  ctx.lineTo(0, r * 0.48);
  ctx.lineTo(-r * 0.92, r * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 12;
  ctx.shadowColor = "#34e7ff";
  ctx.fillStyle = "#75f8ff";
  ctx.beginPath();
  ctx.moveTo(-r * 0.33, r * 0.55);
  ctx.lineTo(0, r * 1.35 + Math.random() * 5);
  ctx.lineTo(r * 0.33, r * 0.55);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawEnemy(ctx, enemy) {
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  ctx.rotate(enemy.rot || 0);

  if (enemy.type === "boss") {
    ctx.shadowBlur = 24;
    ctx.shadowColor = "#ff4d7d";
    ctx.strokeStyle = "#ff7a9e";
    ctx.fillStyle = "#31101e";
    ctx.lineWidth = 3;

    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 - Math.PI / 2;
      const rr = i % 2 === 0 ? enemy.r : enemy.r * 0.66;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ff426f";
    ctx.beginPath();
    ctx.arc(0, 0, 9 + Math.sin(enemy.phase) * 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (enemy.type === "spinner") {
    ctx.strokeStyle = "#ffcc66";
    ctx.fillStyle = "#39250b";
    ctx.lineWidth = 2;
    ctx.shadowBlur = 14;
    ctx.shadowColor = "#ffb84d";
    ctx.beginPath();
    ctx.rect(-enemy.r * 0.7, -enemy.r * 0.7, enemy.r * 1.4, enemy.r * 1.4);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-enemy.r * 0.45, -enemy.r * 0.45, enemy.r * 0.9, enemy.r * 0.9);
  } else {
    ctx.strokeStyle = "#ff5f84";
    ctx.fillStyle = "#32111c";
    ctx.lineWidth = 2;
    ctx.shadowBlur = 14;
    ctx.shadowColor = "#ff416c";
    ctx.beginPath();
    ctx.moveTo(0, enemy.r);
    ctx.lineTo(enemy.r, -enemy.r * 0.45);
    ctx.lineTo(0, -enemy.r);
    ctx.lineTo(-enemy.r, -enemy.r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawPickup(ctx, pickup) {
  ctx.save();
  ctx.translate(pickup.x, pickup.y);
  ctx.rotate(pickup.rot);
  const colors = {
    credit: "#ffe27a",
    shield: "#7af7ff",
    rapid: "#b995ff",
  };
  const color = colors[pickup.type];
  ctx.shadowBlur = 16;
  ctx.shadowColor = color;
  ctx.strokeStyle = color;
  ctx.fillStyle = `${color}22`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(-pickup.r * 0.7, -pickup.r * 0.7, pickup.r * 1.4, pickup.r * 1.4);
  ctx.fill();
  ctx.stroke();

  ctx.rotate(-pickup.rot);
  ctx.fillStyle = color;
  ctx.font = "800 11px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(pickup.type === "credit" ? "C" : pickup.type === "shield" ? "+" : "R", 0, 0);
  ctx.restore();
}

export default function Home() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const rafRef = useRef(null);
  const pointerRef = useRef({ active: false, x: W / 2, y: H - 90 });
  const uiTickRef = useRef(0);

  const [screen, setScreen] = useState("menu");
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const [best, setBest] = useState(0);
  const [credits, setCredits] = useState(0);
  const [upgrades, setUpgrades] = useState(DEFAULT_UPGRADES);
  const [hud, setHud] = useState({
    score: 0,
    sector: 1,
    hp: 3,
    maxHp: 3,
    combo: 1,
    pulse: 1,
    bossHp: null,
    bossMaxHp: null,
    runCredits: 0,
    message: "Swipe to move.",
  });
  const [finalRun, setFinalRun] = useState({ score: 0, sector: 1, credits: 0 });

  useEffect(() => {
    setBest(readNumber(STORAGE.best, 0));
    setCredits(readNumber(STORAGE.credits, 0));
    setUpgrades(readUpgrades());
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const saveUpgrades = useCallback((next) => {
    setUpgrades(next);
    localStorage.setItem(STORAGE.upgrades, JSON.stringify(next));
  }, []);

  const buyUpgrade = useCallback(
    (key) => {
      const current = upgrades[key];
      if (current >= 4) return;
      const base = key === "armor" ? 90 : key === "fire" ? 110 : 100;
      const cost = base * (current + 1);
      if (credits < cost) {
        vibrate(30);
        return;
      }
      const nextCredits = credits - cost;
      const next = { ...upgrades, [key]: current + 1 };
      setCredits(nextCredits);
      localStorage.setItem(STORAGE.credits, String(nextCredits));
      saveUpgrades(next);
      playTone("power", mutedRef.current);
      vibrate(18);
    },
    [credits, upgrades, saveUpgrades]
  );

  const startGame = useCallback(() => {
    const game = createGame(upgrades);
    gameRef.current = game;
    pointerRef.current = { active: false, x: W / 2, y: H - 92 };
    uiTickRef.current = 0;
    setHud({
      score: 0,
      sector: 1,
      hp: game.player.hp,
      maxHp: game.player.maxHp,
      combo: 1,
      pulse: 1,
      bossHp: null,
      bossMaxHp: null,
      runCredits: 0,
      message: game.message,
    });
    setScreen("playing");
  }, [upgrades]);

  const finishGame = useCallback((game) => {
    if (!game || !game.running) return;
    game.running = false;
    cancelAnimationFrame(rafRef.current);

    const finalScore = Math.floor(game.score);
    const earned = game.runCredits;
    const nextBest = Math.max(readNumber(STORAGE.best, 0), finalScore);
    const nextCredits = readNumber(STORAGE.credits, 0) + earned;

    localStorage.setItem(STORAGE.best, String(nextBest));
    localStorage.setItem(STORAGE.credits, String(nextCredits));
    setBest(nextBest);
    setCredits(nextCredits);
    setFinalRun({ score: finalScore, sector: game.sector, credits: earned });
    setScreen("gameover");
  }, []);

  const addParticles = useCallback((game, x, y, color, count = 12, force = 100) => {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(force * 0.3, force);
      game.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: rand(0.25, 0.7),
        max: 0.7,
        size: rand(1.5, 4.5),
        color,
      });
    }
  }, []);

  const triggerPulse = useCallback(() => {
    const game = gameRef.current;
    if (!game || screen !== "playing" || game.paused || game.pulseCooldown > 0) return;

    game.pulseCooldown = game.pulseCooldownMax;
    game.flash = 0.32;
    game.shake = 0.2;
    game.message = "EMP PULSE — threat field disrupted.";
    let destroyed = 0;

    game.enemyBullets = [];
    game.enemies.forEach((enemy) => {
      if (enemy.type !== "boss" && enemy.y > 80) {
        enemy.hp = 0;
        destroyed += 1;
        addParticles(game, enemy.x, enemy.y, "#75f8ff", 9, 120);
      } else if (enemy.type === "boss") {
        enemy.hp -= 12 + game.upgrades.pulse * 3;
      }
    });

    if (destroyed) {
      game.score += destroyed * 45 * game.combo;
      game.runCredits += Math.floor(destroyed / 3);
    }

    playTone("pulse", mutedRef.current);
    vibrate([18, 25, 35]);
  }, [screen, addParticles]);

  useEffect(() => {
    if (screen !== "playing") return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let disposed = false;

    const spawnEnemy = (game) => {
      const difficulty = 1 + game.sector * 0.13 + game.time * 0.004;
      const roll = Math.random();
      const type = roll > 0.78 ? "spinner" : "drone";
      const r = type === "spinner" ? 16 : 14;
      game.enemies.push({
        type,
        x: rand(24, W - 24),
        y: -30,
        r,
        hp: type === "spinner" ? 2 + Math.floor(game.sector / 4) : 1 + Math.floor(game.sector / 6),
        maxHp: type === "spinner" ? 2 + Math.floor(game.sector / 4) : 1 + Math.floor(game.sector / 6),
        vy: rand(78, 118) * difficulty,
        vx: type === "spinner" ? rand(-30, 30) : rand(-12, 12),
        rot: rand(0, Math.PI * 2),
        phase: rand(0, Math.PI * 2),
        value: type === "spinner" ? 130 : 80,
        shot: rand(0.4, 1.6),
      });
    };

    const spawnBoss = (game) => {
      game.bossActive = true;
      const hp = 42 + game.sector * 8;
      game.enemies.push({
        type: "boss",
        x: W / 2,
        y: -70,
        r: 44,
        hp,
        maxHp: hp,
        vy: 54,
        vx: 0,
        rot: 0,
        phase: 0,
        value: 1800,
        shot: 0.8,
        targetY: 118,
      });
      game.message = `WARNING — SECTOR ${game.sector} BOSS INBOUND`;
      playTone("boss", mutedRef.current);
      vibrate([40, 30, 60]);
    };

    const enemyShoot = (game, enemy) => {
      if (enemy.type === "boss") {
        const count = game.sector >= 8 ? 10 : 8;
        for (let i = 0; i < count; i++) {
          const a = (Math.PI * 2 * i) / count + enemy.phase * 0.3;
          game.enemyBullets.push({
            x: enemy.x,
            y: enemy.y + 8,
            vx: Math.cos(a) * 88,
            vy: Math.sin(a) * 88 + 30,
            r: 4.5,
          });
        }
      } else {
        const dx = game.player.x - enemy.x;
        const dy = game.player.y - enemy.y;
        const len = Math.hypot(dx, dy) || 1;
        const speed = 135 + game.sector * 5;
        game.enemyBullets.push({
          x: enemy.x,
          y: enemy.y,
          vx: (dx / len) * speed,
          vy: (dy / len) * speed,
          r: 4,
        });
      }
    };

    const maybeDrop = (game, enemy) => {
      const roll = Math.random();
      if (roll < 0.19) {
        const type = roll < 0.12 ? "credit" : roll < 0.155 ? "rapid" : "shield";
        game.pickups.push({
          type,
          x: enemy.x,
          y: enemy.y,
          r: 11,
          vy: 105,
          rot: 0,
        });
      }
    };

    const render = (game) => {
      ctx.save();
      const sx = game.shake > 0 ? rand(-5, 5) : 0;
      const sy = game.shake > 0 ? rand(-3, 3) : 0;
      ctx.translate(sx, sy);

      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#070b18");
      grad.addColorStop(0.55, "#090c15");
      grad.addColorStop(1, "#05070c");
      ctx.fillStyle = grad;
      ctx.fillRect(-10, -10, W + 20, H + 20);

      ctx.strokeStyle = "rgba(76,246,255,0.045)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 39) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y <= H; y += 39) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      game.stars.forEach((star) => {
        ctx.globalAlpha = star.a;
        ctx.fillStyle = "#d6ecff";
        ctx.fillRect(star.x, star.y, star.s, star.s * 2.1);
      });
      ctx.globalAlpha = 1;

      game.pickups.forEach((p) => drawPickup(ctx, p));

      ctx.shadowBlur = 12;
      ctx.shadowColor = "#75f8ff";
      ctx.fillStyle = "#bffcff";
      game.bullets.forEach((b) => {
        ctx.fillRect(b.x - 1.5, b.y - 10, 3, 15);
      });
      ctx.shadowBlur = 0;

      ctx.shadowBlur = 12;
      ctx.shadowColor = "#ff4f78";
      ctx.fillStyle = "#ff6f91";
      game.enemyBullets.forEach((b) => {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.shadowBlur = 0;

      game.enemies.forEach((enemy) => {
        drawEnemy(ctx, enemy);
        if (enemy.type === "boss") {
          const width = 190;
          const ratio = clamp(enemy.hp / enemy.maxHp, 0, 1);
          ctx.fillStyle = "rgba(255,255,255,0.08)";
          ctx.fillRect((W - width) / 2, 30, width, 7);
          ctx.fillStyle = "#ff557f";
          ctx.fillRect((W - width) / 2, 30, width * ratio, 7);
        }
      });

      game.particles.forEach((p) => {
        ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      });
      ctx.globalAlpha = 1;

      game.texts.forEach((t) => {
        ctx.globalAlpha = clamp(t.life / 0.8, 0, 1);
        ctx.fillStyle = t.color;
        ctx.font = "800 14px system-ui";
        ctx.textAlign = "center";
        ctx.fillText(t.text, t.x, t.y);
      });
      ctx.globalAlpha = 1;

      const tilt = clamp((game.player.targetX - game.player.x) * 0.008, -0.28, 0.28);
      drawShip(ctx, game.player.x, game.player.y, game.player.r, game.invuln, tilt);

      if (game.flash > 0) {
        ctx.globalAlpha = clamp(game.flash / 0.32, 0, 0.34);
        ctx.fillStyle = "#7af7ff";
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      }

      const vignette = ctx.createRadialGradient(W / 2, H / 2, 130, W / 2, H / 2, 430);
      vignette.addColorStop(0, "rgba(0,0,0,0)");
      vignette.addColorStop(1, "rgba(0,0,0,0.52)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, W, H);

      ctx.restore();
    };

    const update = (game, dt) => {
      if (game.paused) return;

      game.time += dt;
      game.sectorTime += dt;
      game.spawnTimer -= dt;
      game.fireTimer -= dt;
      game.powerTimer -= dt;
      game.rapidTimer = Math.max(0, game.rapidTimer - dt);
      game.invuln = Math.max(0, game.invuln - dt);
      game.shake = Math.max(0, game.shake - dt);
      game.flash = Math.max(0, game.flash - dt);
      game.pulseCooldown = Math.max(0, game.pulseCooldown - dt);
      game.comboTimer = Math.max(0, game.comboTimer - dt);
      if (game.comboTimer === 0 && game.combo > 1) {
        game.combo = Math.max(1, game.combo - dt * 0.7);
      }

      if (game.sectorTime >= 18 && !game.bossActive) {
        game.sector += 1;
        game.sectorTime = 0;
        game.message = `Sector ${game.sector}. Enemy signal increasing.`;
        if (game.sector % 4 === 0) {
          spawnBoss(game);
        }
      }

      const spawnRate = Math.max(0.25, 0.9 - game.sector * 0.055);
      if (!game.bossActive && game.spawnTimer <= 0) {
        spawnEnemy(game);
        if (game.sector > 5 && Math.random() < 0.22) spawnEnemy(game);
        game.spawnTimer = spawnRate;
      }

      const fireRate = Math.max(
        0.075,
        (game.rapidTimer > 0 ? 0.105 : 0.18) - game.upgrades.fire * 0.018
      );
      if (game.fireTimer <= 0) {
        game.bullets.push({ x: game.player.x - 5, y: game.player.y - 19, vy: -450, r: 3 });
        game.bullets.push({ x: game.player.x + 5, y: game.player.y - 19, vy: -450, r: 3 });
        game.fireTimer = fireRate;
      }

      const pointer = pointerRef.current;
      const targetX = pointer.x;
      const targetY = pointer.active ? clamp(pointer.y, 290, H - 55) : H - 92;
      game.player.targetX = clamp(targetX, 24, W - 24);
      game.player.targetY = targetY;

      const follow = 1 - Math.pow(0.0009, dt);
      game.player.x += (game.player.targetX - game.player.x) * follow;
      game.player.y += (game.player.targetY - game.player.y) * follow;

      game.stars.forEach((star) => {
        star.y += star.v * dt * (1 + game.sector * 0.03);
        if (star.y > H + 4) {
          star.y = -6;
          star.x = rand(0, W);
        }
      });

      game.bullets.forEach((b) => {
        b.y += b.vy * dt;
      });
      game.bullets = game.bullets.filter((b) => b.y > -30);

      game.enemyBullets.forEach((b) => {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      });
      game.enemyBullets = game.enemyBullets.filter(
        (b) => b.x > -40 && b.x < W + 40 && b.y > -40 && b.y < H + 50
      );

      game.enemies.forEach((enemy) => {
        enemy.phase += dt * 3.1;
        enemy.rot += dt * (enemy.type === "spinner" ? 2.7 : 0.7);

        if (enemy.type === "boss") {
          if (enemy.y < enemy.targetY) {
            enemy.y += enemy.vy * dt;
          } else {
            enemy.x = W / 2 + Math.sin(enemy.phase * 0.55) * 118;
          }
          enemy.shot -= dt;
          if (enemy.shot <= 0) {
            enemyShoot(game, enemy);
            enemy.shot = Math.max(0.35, 0.82 - game.sector * 0.025);
          }
        } else {
          enemy.y += enemy.vy * dt;
          enemy.x += enemy.vx * dt + Math.sin(enemy.phase) * 11 * dt;
          enemy.shot -= dt;
          if (enemy.shot <= 0 && enemy.y > 80 && enemy.y < H * 0.62 && Math.random() < 0.34) {
            enemyShoot(game, enemy);
            enemy.shot = rand(1.2, 2.7);
          }
        }
      });

      game.pickups.forEach((p) => {
        p.y += p.vy * dt;
        p.rot += dt * 2.8;
      });
      game.pickups = game.pickups.filter((p) => p.y < H + 30);

      game.particles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.pow(0.05, dt);
        p.vy *= Math.pow(0.05, dt);
        p.life -= dt;
      });
      game.particles = game.particles.filter((p) => p.life > 0);

      game.texts.forEach((t) => {
        t.y -= 28 * dt;
        t.life -= dt;
      });
      game.texts = game.texts.filter((t) => t.life > 0);

      for (let bi = game.bullets.length - 1; bi >= 0; bi--) {
        const bullet = game.bullets[bi];
        let hit = false;

        for (let ei = game.enemies.length - 1; ei >= 0; ei--) {
          const enemy = game.enemies[ei];
          if (circleHit({ ...bullet, r: 3 }, enemy, -2)) {
            enemy.hp -= 1;
            game.bullets.splice(bi, 1);
            hit = true;
            addParticles(game, bullet.x, bullet.y, "#9afcff", 3, 45);

            if (enemy.hp <= 0) {
              const bossKilled = enemy.type === "boss";
              const value = enemy.value * game.combo;
              game.score += value;
              game.kills += 1;
              game.combo = Math.min(8, game.combo + (bossKilled ? 1.5 : 0.18));
              game.comboTimer = 2.8;
              game.texts.push({
                x: enemy.x,
                y: enemy.y,
                life: 0.8,
                text: `+${Math.round(value)}`,
                color: bossKilled ? "#ffe27a" : "#8ff9ff",
              });
              addParticles(
                game,
                enemy.x,
                enemy.y,
                bossKilled ? "#ff5f84" : "#ff718e",
                bossKilled ? 34 : 12,
                bossKilled ? 175 : 90
              );
              maybeDrop(game, enemy);
              game.enemies.splice(ei, 1);

              if (bossKilled) {
                game.bossActive = false;
                game.runCredits += 15 + game.sector * 2;
                game.score += 900;
                game.message = "BOSS DOWN — bonus credits secured.";
                game.enemyBullets = [];
                playTone("power", mutedRef.current);
                vibrate([30, 20, 30]);
              }
            }
            break;
          }
        }

        if (hit) continue;
      }

      if (game.invuln <= 0) {
        const hazards = [
          ...game.enemies.map((e) => ({ obj: e, type: "enemy" })),
          ...game.enemyBullets.map((b) => ({ obj: b, type: "bullet" })),
        ];

        for (const hazard of hazards) {
          if (circleHit(game.player, hazard.obj, -3)) {
            game.player.hp -= 1;
            game.invuln = 1.25;
            game.combo = 1;
            game.comboTimer = 0;
            game.shake = 0.24;
            game.message = "Hull hit! Keep moving.";
            addParticles(game, game.player.x, game.player.y, "#ff607f", 18, 135);
            playTone("hit", mutedRef.current);
            vibrate([45, 20, 30]);

            if (hazard.type === "bullet") {
              const index = game.enemyBullets.indexOf(hazard.obj);
              if (index >= 0) game.enemyBullets.splice(index, 1);
            } else if (hazard.obj.type !== "boss") {
              const index = game.enemies.indexOf(hazard.obj);
              if (index >= 0) game.enemies.splice(index, 1);
            }

            if (game.player.hp <= 0) {
              finishGame(game);
              return;
            }
            break;
          }
        }
      }

      for (let i = game.pickups.length - 1; i >= 0; i--) {
        const p = game.pickups[i];
        if (circleHit(game.player, p, 3)) {
          if (p.type === "credit") {
            game.runCredits += 3;
            game.score += 120 * game.combo;
            game.message = "+3 credits";
            playTone("coin", mutedRef.current);
          } else if (p.type === "shield") {
            game.player.hp = Math.min(game.player.maxHp, game.player.hp + 1);
            game.message = "Hull repaired.";
            playTone("power", mutedRef.current);
          } else {
            game.rapidTimer = 8;
            game.message = "Rapid fire online — 8 seconds.";
            playTone("power", mutedRef.current);
          }
          vibrate(15);
          addParticles(game, p.x, p.y, "#ffe27a", 12, 85);
          game.pickups.splice(i, 1);
        }
      }

      game.enemies = game.enemies.filter((enemy) => {
        if (enemy.type === "boss") return enemy.hp > 0;
        if (enemy.y > H + 40) {
          game.combo = 1;
          return false;
        }
        return enemy.hp > 0;
      });

      const boss = game.enemies.find((e) => e.type === "boss");
      uiTickRef.current -= dt;
      if (uiTickRef.current <= 0) {
        setHud({
          score: Math.floor(game.score),
          sector: game.sector,
          hp: game.player.hp,
          maxHp: game.player.maxHp,
          combo: game.combo,
          pulse: game.pulseCooldown <= 0 ? 1 : 1 - game.pulseCooldown / game.pulseCooldownMax,
          bossHp: boss ? Math.max(0, Math.ceil(boss.hp)) : null,
          bossMaxHp: boss ? boss.maxHp : null,
          runCredits: game.runCredits,
          message: game.message,
        });
        uiTickRef.current = 0.09;
      }
    };

    const loop = (timestamp) => {
      if (disposed) return;
      const game = gameRef.current;
      if (!game || !game.running) return;

      if (!game.lastTime) game.lastTime = timestamp;
      const dt = Math.min(0.033, (timestamp - game.lastTime) / 1000);
      game.lastTime = timestamp;

      update(game, dt);
      render(game);
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafRef.current);
    };
  }, [screen, finishGame, addParticles]);

  useEffect(() => {
    if (screen !== "playing") return;
    const onVisibility = () => {
      const game = gameRef.current;
      if (!game) return;
      if (document.hidden) {
        game.paused = true;
        setScreen("paused");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [screen]);

  const pointerPosition = (event) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: W / 2, y: H - 92 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * W,
      y: ((event.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (event) => {
    if (screen !== "playing") return;
    const p = pointerPosition(event);
    pointerRef.current = { active: true, x: p.x, y: p.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event) => {
    if (screen !== "playing" || !pointerRef.current.active) return;
    const p = pointerPosition(event);
    pointerRef.current = { active: true, x: p.x, y: p.y };
  };

  const onPointerUp = () => {
    pointerRef.current.active = false;
  };

  const pauseGame = () => {
    const game = gameRef.current;
    if (!game || screen !== "playing") return;
    game.paused = true;
    setScreen("paused");
  };

  const resumeGame = () => {
    const game = gameRef.current;
    if (!game) return;
    game.paused = false;
    game.lastTime = 0;
    setScreen("playing");
  };

  const upgradeInfo = [
    {
      key: "armor",
      title: "ARMOR CORE",
      text: "+1 starting hull",
      base: 90,
      icon: "◆",
    },
    {
      key: "fire",
      title: "TWIN CANNONS",
      text: "Faster auto-fire",
      base: 110,
      icon: "⌁",
    },
    {
      key: "pulse",
      title: "EMP CELL",
      text: "Shorter pulse cooldown",
      base: 100,
      icon: "◉",
    },
  ];

  return (
    <main className="gameShell">
      <div className="noise" aria-hidden="true" />

      <section className="phoneStage">
        <header className="appHeader">
          <div className="brand">
            <span className="brandMark">S</span>
            <div>
              <strong>STARFALL</strong>
              <small>NEON STRIKE</small>
            </div>
          </div>
          <button
            className="soundButton"
            onClick={() => setMuted((value) => !value)}
            aria-label={muted ? "Turn sound on" : "Turn sound off"}
          >
            {muted ? "MUTED" : "SOUND"}
          </button>
        </header>

        {screen === "menu" && (
          <section className="menuScreen">
            <div className="heroVisual">
              <div className="planetGlow" />
              <div className="heroShip">
                <i />
                <i />
                <i />
              </div>
              <div className="orbit orbitA" />
              <div className="orbit orbitB" />
              <div className="heroCopy">
                <span className="kicker">TOUCH-FIRST ARCADE</span>
                <h1>DODGE.<br />BLAST.<br /><em>SURVIVE.</em></h1>
                <p>
                  Drag your ship with one finger. Weapons fire automatically.
                  Destroy bosses, chain combos and upgrade your craft.
                </p>
              </div>
            </div>

            <div className="menuStats">
              <div>
                <span>BEST RUN</span>
                <strong>{best.toLocaleString()}</strong>
              </div>
              <div>
                <span>CREDITS</span>
                <strong>{credits}</strong>
              </div>
            </div>

            <button className="playButton" onClick={startGame}>
              <span>START MISSION</span>
              <b>›</b>
            </button>

            <div className="gestureTips">
              <div><span className="gestureIcon">↔</span><b>DRAG</b><small>move ship</small></div>
              <div><span className="gestureIcon">◎</span><b>PULSE</b><small>clear danger</small></div>
              <div><span className="gestureIcon">⚡</span><b>AUTO</b><small>weapons fire</small></div>
            </div>

            <section className="garage">
              <div className="sectionTitle">
                <div>
                  <span>GARAGE</span>
                  <strong>PERMANENT UPGRADES</strong>
                </div>
                <small>saved on this device</small>
              </div>

              <div className="upgradeList">
                {upgradeInfo.map((item) => {
                  const level = upgrades[item.key];
                  const maxed = level >= 4;
                  const cost = item.base * (level + 1);
                  const canBuy = credits >= cost && !maxed;
                  return (
                    <button
                      key={item.key}
                      className={`upgradeCard ${canBuy ? "canBuy" : ""}`}
                      onClick={() => buyUpgrade(item.key)}
                      disabled={maxed}
                    >
                      <span className="upgradeIcon">{item.icon}</span>
                      <span className="upgradeCopy">
                        <strong>{item.title}</strong>
                        <small>{item.text}</small>
                        <i>
                          {[0, 1, 2, 3].map((n) => (
                            <b key={n} className={n < level ? "filled" : ""} />
                          ))}
                        </i>
                      </span>
                      <span className="upgradePrice">
                        {maxed ? "MAX" : `${cost} C`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </section>
        )}

        {(screen === "playing" || screen === "paused") && (
          <section className="playScreen">
            <div className="hudTop">
              <div className="scoreBox">
                <span>SCORE</span>
                <strong>{hud.score.toLocaleString()}</strong>
              </div>
              <div className="sectorBadge">
                <span>SECTOR</span>
                <strong>{hud.sector}</strong>
              </div>
              <button className="pauseButton" onClick={pauseGame}>Ⅱ</button>
            </div>

            <div className="barsRow">
              <div className="hullBar">
                <span>HULL</span>
                <div>
                  {Array.from({ length: hud.maxHp }).map((_, index) => (
                    <i key={index} className={index < hud.hp ? "active" : ""} />
                  ))}
                </div>
              </div>
              <div className="comboBox">
                <span>COMBO</span>
                <strong>x{hud.combo.toFixed(1)}</strong>
              </div>
              <div className="creditBox">
                <span>RUN C</span>
                <strong>{hud.runCredits}</strong>
              </div>
            </div>

            <div className="canvasWrap">
              <canvas
                ref={canvasRef}
                width={W}
                height={H}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                aria-label="STARFALL gameplay area. Drag your finger to move the ship."
              />

              <div className="missionMessage" aria-live="polite">
                {hud.message}
              </div>

              <button
                className={`pulseButton ${hud.pulse >= 1 ? "ready" : ""}`}
                onPointerDown={(event) => {
                  event.preventDefault();
                  triggerPulse();
                }}
                aria-label="Activate EMP pulse"
              >
                <span
                  className="pulseRing"
                  style={{ "--pulse-progress": `${Math.round(hud.pulse * 360)}deg` }}
                />
                <b>EMP</b>
                <small>{hud.pulse >= 1 ? "READY" : `${Math.round(hud.pulse * 100)}%`}</small>
              </button>

              {screen === "paused" && (
                <div className="pauseOverlay">
                  <div className="pauseCard">
                    <span className="kicker">MISSION PAUSED</span>
                    <h2>Signal frozen.</h2>
                    <button className="playButton compact" onClick={resumeGame}>
                      <span>RESUME</span><b>›</b>
                    </button>
                    <button className="ghostButton" onClick={() => setScreen("menu")}>
                      ABANDON RUN
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {screen === "gameover" && (
          <section className="gameOverScreen">
            <div className="deathMark">×</div>
            <span className="kicker">MISSION TERMINATED</span>
            <h2>Signal lost.</h2>
            <p>Your credits were recovered and saved to this device.</p>

            <div className="finalScore">
              <span>FINAL SCORE</span>
              <strong>{finalRun.score.toLocaleString()}</strong>
            </div>

            <div className="resultGrid">
              <div><span>SECTOR</span><strong>{finalRun.sector}</strong></div>
              <div><span>CREDITS</span><strong>+{finalRun.credits}</strong></div>
              <div><span>BEST</span><strong>{best.toLocaleString()}</strong></div>
            </div>

            <button className="playButton" onClick={startGame}>
              <span>FLY AGAIN</span><b>↻</b>
            </button>
            <button className="ghostButton" onClick={() => setScreen("menu")}>
              RETURN TO GARAGE
            </button>
          </section>
        )}

        <footer className="appFooter">
          <span>NO ACCOUNT</span>
          <i />
          <span>NO DATABASE</span>
          <i />
          <span>LOCAL SAVE</span>
        </footer>
      </section>
    </main>
  );
}
