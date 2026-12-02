/*
 * Neon Mesa Grand Prix
 * A pseudo-3D night street race through the fictional desert gambling city of Neon Mesa.
 * Pure HTML5 canvas, no external assets: every sprite is drawn procedurally at startup.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canvas
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const WIDTH = 1024;
  const HEIGHT = 640;
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  // ---------------------------------------------------------------------------
  // Tuning
  // ---------------------------------------------------------------------------
  const STEP = 1 / 60;
  const SEGMENT_LENGTH = 200;
  const RUMBLE_LENGTH = 3;
  const ROAD_WIDTH = 2000;           // half the road width, in world units
  const LANES = 3;
  const FIELD_OF_VIEW = 100;
  const CAMERA_HEIGHT = 1000;
  const DRAW_DISTANCE = 300;
  const FOG_DENSITY = 4;
  const CAMERA_DEPTH = 1 / Math.tan((FIELD_OF_VIEW / 2) * Math.PI / 180);
  const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;

  const MAX_SPEED = SEGMENT_LENGTH / STEP;
  const ACCEL = MAX_SPEED / 5;
  const BRAKING = -MAX_SPEED;
  const DECEL = -MAX_SPEED / 5;
  const OFFROAD_DECEL = -MAX_SPEED / 2;
  const OFFROAD_LIMIT = MAX_SPEED / 4;
  const CENTRIFUGAL = 0.3;
  const NITRO_FACTOR = 1.3;

  const CAR_W = 520;                 // world width of a car
  const PLAYER_W = CAR_W / ROAD_WIDTH;
  const TOTAL_LAPS = 3;
  const NUM_RIVALS = 7;
  // Warm-up: for the first 5% of the race distance the game is forgiving: rivals are ghosts
  // you drive through, roadside objects don't stop you, corners pull less and swag is easier to grab.
  const EASY_START_FRACTION = 0.05;
  const MPH_AT_MAX = 186;

  const COLORS = {
    fog: '#2a0f45',
    light: { road: '#3a3a47', grass: '#2b1a3f', rumble: '#ff2bd6', lane: '#ffe066' },
    dark:  { road: '#33333f', grass: '#241536', rumble: '#f4f0ff', lane: null },
  };

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  const limit = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const accelerate = (v, a, dt) => v + a * dt;
  const interpolate = (a, b, p) => a + (b - a) * p;
  const easeIn = (a, b, p) => a + (b - a) * Math.pow(p, 2);
  const easeInOut = (a, b, p) => a + (b - a) * ((-Math.cos(p * Math.PI) / 2) + 0.5);
  const percentRemaining = (n, total) => (n % total) / total;
  const exponentialFog = (d, density) => 1 / Math.pow(Math.E, d * d * density);
  const increase = (start, inc, max) => {
    let r = start + inc;
    while (r >= max) r -= max;
    while (r < 0) r += max;
    return r;
  };
  const overlap = (x1, w1, x2, w2, percent = 1) => {
    const half = percent / 2;
    return !((x1 + w1 * half) < (x2 - w2 * half) || (x1 - w1 * half) > (x2 + w2 * half));
  };

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(777);
  const randRange = (a, b) => a + rand() * (b - a);
  const randChoice = (arr) => arr[Math.floor(rand() * arr.length)];

  function shade(hex, pct) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => limit(Math.round(c + (pct / 100) * 255), 0, 255);
    const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  function formatTime(t) {
    if (!isFinite(t)) return '--:--.--';
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    const cs = Math.floor((t * 100) % 100);
    return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  // ---------------------------------------------------------------------------
  // Procedural art
  // ---------------------------------------------------------------------------
  function makeCanvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    draw(g, w, h);
    return c;
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fill();
  }

  function neonText(g, text, x, y, size, color, blur = 18) {
    g.font = `bold ${size}px "Trebuchet MS", "Arial Black", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = blur;
    g.fillStyle = color;
    g.fillText(text, x, y);
    g.shadowBlur = blur / 3;
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.55;
    g.fillText(text, x, y);
    g.globalAlpha = 1;
    g.shadowBlur = 0;
  }

  function makeCar(color, plate) {
    return makeCanvas(220, 124, (g, w, h) => {
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.beginPath(); g.ellipse(w / 2, h - 8, w * 0.48, 9, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0d0d12';
      roundRect(g, 12, h - 42, 36, 36, 6);
      roundRect(g, w - 48, h - 42, 36, 36, 6);
      const body = g.createLinearGradient(0, 44, 0, h - 10);
      body.addColorStop(0, shade(color, 25));
      body.addColorStop(1, shade(color, -40));
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(8, h - 22); g.lineTo(14, 58);
      g.quadraticCurveTo(w / 2, 46, w - 14, 58);
      g.lineTo(w - 8, h - 22);
      g.quadraticCurveTo(w / 2, h - 12, 8, h - 22);
      g.fill();
      g.fillStyle = shade(color, -25);
      g.beginPath();
      g.moveTo(40, 58); g.lineTo(62, 18);
      g.quadraticCurveTo(w / 2, 10, w - 62, 18);
      g.lineTo(w - 40, 58); g.closePath(); g.fill();
      const glass = g.createLinearGradient(0, 20, 0, 56);
      glass.addColorStop(0, '#9ad7ff'); glass.addColorStop(1, '#1b2440');
      g.fillStyle = glass;
      g.beginPath();
      g.moveTo(52, 54); g.lineTo(68, 24);
      g.quadraticCurveTo(w / 2, 18, w - 68, 24);
      g.lineTo(w - 52, 54); g.closePath(); g.fill();
      g.fillStyle = '#15151c';
      g.fillRect(10, 52, w - 20, 8);
      g.shadowColor = '#ff2040'; g.shadowBlur = 16; g.fillStyle = '#ff3355';
      roundRect(g, 18, 70, 46, 12, 4);
      roundRect(g, w - 64, 70, 46, 12, 4);
      g.shadowBlur = 0;
      g.fillStyle = '#f2f2f2'; g.fillRect(w / 2 - 28, 78, 56, 18);
      g.fillStyle = '#222'; g.font = 'bold 11px monospace';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(plate, w / 2, 88);
      g.fillStyle = '#666';
      g.beginPath(); g.arc(w / 2 - 46, h - 24, 5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(w / 2 + 46, h - 24, 5, 0, Math.PI * 2); g.fill();
    });
  }

  function makePalm() {
    return makeCanvas(220, 440, (g, w, h) => {
      const topX = 120, topY = 90;
      for (let y = h - 6, i = 0; y > topY; y -= 13, i++) {
        const p = (h - y) / (h - topY);
        const x = interpolate(100, topX, p * p);
        const r = interpolate(14, 8, p);
        g.fillStyle = i % 2 ? '#5a3a2a' : '#6e4a33';
        g.beginPath(); g.ellipse(x, y, r, 8, 0, 0, Math.PI * 2); g.fill();
      }
      // magenta up-light on trunk
      const glow = g.createLinearGradient(0, h, 0, topY);
      glow.addColorStop(0, 'rgba(255,43,214,0.35)'); glow.addColorStop(1, 'rgba(255,43,214,0)');
      g.fillStyle = glow; g.fillRect(80, topY, 60, h - topY);
      g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI + (i / 8) * Math.PI + randRange(-0.1, 0.1);
        const len = randRange(80, 110);
        const ex = topX + Math.cos(a) * len;
        const ey = topY + Math.sin(a) * len * 0.5 + 50;
        const cx = topX + Math.cos(a) * len * 0.5;
        const cy = topY + Math.sin(a) * len * 0.6 - 10;
        g.strokeStyle = '#1f5a3a'; g.lineWidth = 14;
        g.beginPath(); g.moveTo(topX, topY); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
        g.strokeStyle = '#2f8a55'; g.lineWidth = 5;
        g.beginPath(); g.moveTo(topX, topY); g.quadraticCurveTo(cx, cy - 3, ex, ey - 2); g.stroke();
      }
      g.fillStyle = '#3d2a1c';
      [[-8, 6], [6, 8], [0, 14]].forEach(([dx, dy]) => {
        g.beginPath(); g.arc(topX + dx, topY + dy, 7, 0, Math.PI * 2); g.fill();
      });
    });
  }

  function makeLamp(flip) {
    return makeCanvas(110, 420, (g, w, h) => {
      if (flip) { g.translate(w, 0); g.scale(-1, 1); }
      g.fillStyle = '#4b4b5a';
      g.fillRect(14, 40, 9, h - 40);
      g.fillRect(8, h - 14, 22, 14);
      g.fillRect(14, 36, 80, 7);
      g.shadowColor = '#ffd27a'; g.shadowBlur = 30;
      g.fillStyle = '#fff2c4';
      roundRect(g, 74, 40, 30, 10, 4);
      g.shadowBlur = 0;
      const cone = g.createLinearGradient(0, 50, 0, 200);
      cone.addColorStop(0, 'rgba(255,220,140,0.35)'); cone.addColorStop(1, 'rgba(255,220,140,0)');
      g.fillStyle = cone;
      g.beginPath(); g.moveTo(76, 50); g.lineTo(102, 50); g.lineTo(110, 200); g.lineTo(58, 200); g.closePath(); g.fill();
    });
  }

  function makeCasinoSign(line1, line2, color, accent) {
    return makeCanvas(440, 400, (g, w, h) => {
      g.fillStyle = '#2c2c38';
      g.fillRect(90, 250, 22, h - 250);
      g.fillRect(w - 112, 250, 22, h - 250);
      g.fillStyle = '#120a1f';
      roundRect(g, 20, 20, w - 40, 240, 26);
      g.lineWidth = 8; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 24;
      g.beginPath(); g.moveTo(46, 20); g.arcTo(w - 20, 20, w - 20, 260, 26); g.arcTo(w - 20, 260, 20, 260, 26);
      g.arcTo(20, 260, 20, 20, 26); g.arcTo(20, 20, w - 20, 20, 26); g.closePath(); g.stroke();
      g.shadowBlur = 0;
      g.fillStyle = '#ffe9a6';
      for (let x = 46; x < w - 40; x += 22) {
        g.beginPath(); g.arc(x, 36, 4, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x, 244, 4, 0, Math.PI * 2); g.fill();
      }
      neonText(g, line1, w / 2, 96, 56, color, 26);
      neonText(g, line2, w / 2, 160, 56, accent, 26);
      neonText(g, 'CASINO \u2022 HOTEL', w / 2, 214, 26, '#ffffff', 12);
      g.fillStyle = '#1a1026';
      g.fillRect(140, 280, w - 280, 60);
      neonText(g, 'LOOSE SLOTS', w / 2, 310, 26, '#ffe066', 14);
    });
  }

  function makeTower(name, color, seed) {
    const r = mulberry32(seed);
    return makeCanvas(260, 720, (g, w, h) => {
      const body = g.createLinearGradient(0, 0, w, 0);
      body.addColorStop(0, '#1b1530'); body.addColorStop(0.5, '#2a2048'); body.addColorStop(1, '#130f24');
      g.fillStyle = body;
      g.fillRect(20, 90, w - 40, h - 90);
      g.fillStyle = '#100c1e';
      g.fillRect(50, 60, w - 100, 40);
      for (let y = 120; y < h - 20; y += 18) {
        for (let x = 34; x < w - 40; x += 16) {
          const v = r();
          if (v < 0.55) continue;
          g.fillStyle = v > 0.92 ? '#9fe8ff' : v > 0.8 ? '#ffb3ec' : '#ffd98a';
          g.fillRect(x, y, 8, 10);
        }
      }
      g.lineWidth = 6; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 20;
      g.strokeRect(20, 90, w - 40, h - 90);
      g.shadowBlur = 0;
      neonText(g, name, w / 2, 40, 50, color, 24);
    });
  }

  function makeWelcomeSign() {
    return makeCanvas(420, 440, (g, w, h) => {
      g.fillStyle = '#2c2c38';
      g.fillRect(w / 2 - 12, 250, 24, h - 250);
      g.fillStyle = '#0f1a2e';
      g.beginPath();
      g.moveTo(20, 40); g.lineTo(w - 70, 40); g.lineTo(w - 10, 145); g.lineTo(w - 70, 250);
      g.lineTo(20, 250); g.closePath(); g.fill();
      g.lineWidth = 8; g.strokeStyle = '#19e6ff'; g.shadowColor = '#19e6ff'; g.shadowBlur = 24;
      g.stroke(); g.shadowBlur = 0;
      neonText(g, 'WELCOME TO', w / 2 - 20, 80, 30, '#ffe066', 14);
      neonText(g, 'NEON MESA', w / 2 - 20, 140, 64, '#ff2bd6', 28);
      neonText(g, '\u2605 CITY OF LIGHTS \u2605', w / 2 - 20, 205, 24, '#19e6ff', 14);
    });
  }

  function makeBillboard(lines, color) {
    return makeCanvas(520, 340, (g, w, h) => {
      g.fillStyle = '#2c2c38';
      g.fillRect(110, 220, 20, h - 220);
      g.fillRect(w - 130, 220, 20, h - 220);
      const bg = g.createLinearGradient(0, 20, 0, 230);
      bg.addColorStop(0, '#1c0f33'); bg.addColorStop(1, '#3a1450');
      g.fillStyle = bg;
      g.fillRect(16, 16, w - 32, 214);
      g.lineWidth = 6; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 18;
      g.strokeRect(16, 16, w - 32, 214);
      g.shadowBlur = 0;
      neonText(g, lines[0], w / 2, 70, 40, color, 18);
      neonText(g, lines[1], w / 2, 130, 52, '#ffffff', 16);
      neonText(g, lines[2], w / 2, 190, 28, '#ffe066', 12);
    });
  }

  function makeCactus() {
    return makeCanvas(140, 220, (g, w, h) => {
      g.fillStyle = '#1f4a34';
      roundRect(g, 55, 20, 30, h - 20, 14);
      roundRect(g, 18, 80, 22, 70, 11);
      roundRect(g, 18, 130, 50, 20, 10);
      roundRect(g, 100, 50, 22, 70, 11);
      roundRect(g, 72, 100, 50, 20, 10);
    });
  }

  // Conference swag --------------------------------------------------------------
  // Each type: an icon drawn on a 64x64 canvas. `body: true` items get slapped onto the
  // car's paintwork (stickers); everything else piles up on the roof.
  const SWAG_DEFS = [
    { id: 'tshirt', label: 'T-SHIRT', glow: '#8c5bff', draw(g) {
      g.fillStyle = '#8c5bff';
      g.beginPath();
      g.moveTo(20, 10); g.lineTo(26, 13); g.quadraticCurveTo(32, 19, 38, 13); g.lineTo(44, 10);
      g.lineTo(58, 21); g.lineTo(51, 31); g.lineTo(46, 28); g.lineTo(46, 56); g.lineTo(18, 56);
      g.lineTo(18, 28); g.lineTo(13, 31); g.lineTo(6, 21); g.closePath(); g.fill();
      g.strokeStyle = '#4a2a99'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#ffe066'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('DEV', 32, 38);
    } },
    { id: 'socks', label: 'SOCKS', glow: '#ff2bd6', draw(g) {
      const sock = (x, c) => {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x, 6); g.lineTo(x + 13, 6); g.lineTo(x + 13, 42);
        g.quadraticCurveTo(x + 13, 52, x + 3, 55); g.lineTo(x - 9, 55);
        g.quadraticCurveTo(x - 15, 55, x - 15, 49); g.quadraticCurveTo(x - 15, 43, x - 7, 41);
        g.lineTo(x, 37); g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.fillRect(x, 10, 13, 4); g.fillRect(x, 18, 13, 4);
      };
      sock(24, '#ff2bd6'); sock(45, '#19e6ff');
    } },
    { id: 'plushie', label: 'PLUSHIE', glow: '#ff8a3b', draw(g) {
      g.fillStyle = '#ff8a3b';
      for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(14 + i * 9, 50, 5, 10, 0, 0, Math.PI * 2); g.fill(); }
      g.beginPath(); g.arc(32, 30, 20, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(25, 28, 6, 0, Math.PI * 2); g.arc(39, 28, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1a0b2e';
      g.beginPath(); g.arc(26, 29, 3, 0, Math.PI * 2); g.arc(40, 29, 3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ff5fa8';
      g.beginPath(); g.arc(20, 37, 3, 0, Math.PI * 2); g.arc(44, 37, 3, 0, Math.PI * 2); g.fill();
    } },
    { id: 'sticker', label: 'STICKER', glow: '#19e6ff', body: true, draw(g) {
      const hex = (r, c) => {
        g.fillStyle = c; g.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = Math.PI / 6 + i * Math.PI / 3;
          g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
        }
        g.closePath(); g.fill();
      };
      hex(29, '#ffffff'); hex(24, '#19e6ff');
      g.fillStyle = '#1a0b2e'; g.font = 'bold 18px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('</>', 32, 33);
    } },
    { id: 'pen', label: 'PEN', glow: '#3b8aff', draw(g) {
      g.save(); g.translate(32, 32); g.rotate(-Math.PI / 4);
      g.fillStyle = '#3b8aff'; roundRect(g, -26, -6, 42, 12, 4);
      g.fillStyle = '#d9d9e6'; g.beginPath(); g.moveTo(16, -6); g.lineTo(28, 0); g.lineTo(16, 6); g.closePath(); g.fill();
      g.fillStyle = '#ffe066'; g.fillRect(-22, -10, 16, 4);
      g.fillStyle = '#ffffff'; g.fillRect(-26, -2, 8, 4);
      g.restore();
    } },
    { id: 'mug', label: 'MUG', glow: '#ffe066', draw(g) {
      g.strokeStyle = '#f4f0ff'; g.lineWidth = 6;
      g.beginPath(); g.arc(46, 36, 9, -Math.PI / 2, Math.PI / 2); g.stroke();
      g.fillStyle = '#f4f0ff'; roundRect(g, 12, 20, 34, 36, 5);
      g.fillStyle = '#ff2bd6'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('\u2665', 29, 38);
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2;
      [20, 29, 38].forEach((x) => { g.beginPath(); g.moveTo(x, 16); g.quadraticCurveTo(x - 4, 10, x, 4); g.stroke(); });
    } },
    { id: 'cap', label: 'CAP', glow: '#3dff9a', draw(g) {
      g.fillStyle = '#1f9a5a';
      g.beginPath(); g.ellipse(40, 44, 22, 7, -0.1, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3dff9a';
      g.beginPath(); g.arc(28, 42, 20, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = '#1a0b2e'; g.beginPath(); g.arc(28, 22, 3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('K8S', 27, 34);
    } },
    { id: 'tote', label: 'TOTE BAG', glow: '#ffd9a0', draw(g) {
      g.strokeStyle = '#c9a26a'; g.lineWidth = 4;
      g.beginPath(); g.arc(24, 22, 8, Math.PI, 0); g.stroke();
      g.beginPath(); g.arc(40, 22, 8, Math.PI, 0); g.stroke();
      g.fillStyle = '#f2dcb3'; g.fillRect(10, 22, 44, 36);
      g.fillStyle = '#8c5bff'; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('CONF', 32, 36); g.fillText('2026', 32, 48);
    } },
    { id: 'bottle', label: 'BOTTLE', glow: '#19e6ff', draw(g) {
      g.fillStyle = '#2a2a38'; roundRect(g, 25, 4, 14, 10, 3);
      g.fillStyle = '#19e6ff'; roundRect(g, 20, 12, 24, 48, 8);
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(24, 18, 4, 34);
      g.fillStyle = '#1a0b2e'; g.fillRect(20, 32, 24, 8);
    } },
    { id: 'lanyard', label: 'LANYARD', glow: '#ff3b3b', draw(g) {
      g.strokeStyle = '#ff3b3b'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(14, 2); g.lineTo(32, 30); g.lineTo(50, 2); g.stroke();
      g.fillStyle = '#c9d6ff'; g.fillRect(29, 28, 6, 6);
      g.fillStyle = '#ffffff'; roundRect(g, 18, 32, 28, 28, 3);
      g.fillStyle = '#ff2bd6'; g.fillRect(18, 32, 28, 8);
      g.fillStyle = '#1a0b2e'; g.fillRect(23, 46, 18, 3); g.fillRect(23, 52, 12, 3);
    } },
  ];
  const SWAG_W = 470; // world width of a swag item on the road
  SWAG_DEFS.forEach((d) => {
    d.icon = makeCanvas(64, 64, (g) => d.draw(g));
    // road version: the icon floating over a glowing pad so it reads at night
    d.road = {
      w: SWAG_W,
      img: makeCanvas(96, 110, (g, w, h) => {
        const pad = g.createRadialGradient(w / 2, h - 10, 2, w / 2, h - 10, 46);
        pad.addColorStop(0, d.glow); pad.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = 0.75; g.fillStyle = pad;
        g.beginPath(); g.ellipse(w / 2, h - 10, 46, 12, 0, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
        g.shadowColor = d.glow; g.shadowBlur = 16;
        g.drawImage(d.icon, 12, 8, 72, 72);
        g.shadowBlur = 0;
      }),
    };
  });

  // Background layers -----------------------------------------------------------
  const HORIZON = Math.round(HEIGHT * 0.56);

  const SKY = makeCanvas(WIDTH, HEIGHT, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, HORIZON);
    sky.addColorStop(0, '#05010f'); sky.addColorStop(0.55, '#26093f'); sky.addColorStop(1, '#7a1d6e');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const r = mulberry32(42);
    for (let i = 0; i < 180; i++) {
      g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`;
      g.fillRect(r() * w, r() * HORIZON * 0.8, r() < 0.1 ? 2 : 1, r() < 0.1 ? 2 : 1);
    }
    g.fillStyle = '#ffeccc'; g.shadowColor = '#ffeccc'; g.shadowBlur = 30;
    g.beginPath(); g.arc(w * 0.8, 90, 34, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#05010f';
    g.beginPath(); g.arc(w * 0.8 + 14, 82, 30, 0, Math.PI * 2); g.fill();
    // searchlights
    [[0.25, -0.35], [0.6, 0.25]].forEach(([x, tilt]) => {
      const grd = g.createLinearGradient(0, HORIZON, 0, 0);
      grd.addColorStop(0, 'rgba(180,220,255,0.18)'); grd.addColorStop(1, 'rgba(180,220,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(w * x - 6, HORIZON); g.lineTo(w * x + 6, HORIZON);
      g.lineTo(w * x + tilt * 400 + 40, 0); g.lineTo(w * x + tilt * 400 - 40, 0);
      g.closePath(); g.fill();
    });
  });

  const MOUNTAINS = makeCanvas(2048, 200, (g, w, h) => {
    g.fillStyle = '#2d1248';
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) {
      const t = (x / w) * Math.PI * 2;
      const y = 110 - 40 * Math.sin(t * 3) - 25 * Math.sin(t * 7 + 1) - 12 * Math.sin(t * 13 + 2);
      g.lineTo(x, y);
    }
    g.lineTo(w, h); g.closePath(); g.fill();
  });

  const SKYLINE = makeCanvas(2048, 300, (g, w, h) => {
    const r = mulberry32(99);
    const neon = ['#ff2bd6', '#19e6ff', '#ffe066', '#8c5bff', '#3dff9a'];
    const drawBuilding = (x, bw, bh, col, windows, cap) => {
      g.fillStyle = col;
      g.fillRect(x, h - bh, bw, bh);
      for (let y = h - bh + 8; y < h - 6; y += 9) {
        for (let wx = x + 4; wx < x + bw - 5; wx += 7) {
          if (windows[(Math.floor(wx) * 31 + y * 17) % windows.length] > 0.62) {
            g.fillStyle = 'rgba(255,214,140,0.75)';
            g.fillRect(wx, y, 3, 4);
          }
        }
      }
      if (cap) {
        g.fillStyle = cap; g.shadowColor = cap; g.shadowBlur = 12;
        g.fillRect(x, h - bh - 3, bw, 3);
        g.shadowBlur = 0;
      }
    };
    const windows = Array.from({ length: 997 }, () => r());
    let x = 0;
    while (x < w) {
      const bw = 30 + r() * 70;
      const bh = 60 + r() * 200;
      const col = r() < 0.5 ? '#160d28' : '#1d1233';
      const cap = r() < 0.4 ? neon[Math.floor(r() * neon.length)] : null;
      drawBuilding(x, bw, bh, col, windows, cap);
      if (x + bw > w) drawBuilding(x - w, bw, bh, col, windows, cap);
      x += bw - 6 + r() * 12;
    }
  });

  // Sprite catalogue (w = world width) --------------------------------------
  const RIVAL_COLORS = ['#ff3b3b', '#ffd23b', '#3bff8a', '#3b8aff', '#b03bff', '#ff8a3b', '#ffffff'];
  const SPRITES = {
    player: { img: makeCar('#19e6ff', 'NM 777'), w: CAR_W },
    rivals: RIVAL_COLORS.map((c, i) => ({ img: makeCar(c, `NM ${100 + i * 111}`), w: CAR_W })),
    palm: { img: makePalm(), w: 1000, hit: 250 },
    palm2: { img: makePalm(), w: 1100, hit: 250 },
    lampL: { img: makeLamp(false), w: 380, hit: 120 },
    lampR: { img: makeLamp(true), w: 380, hit: 120 },
    cactus: { img: makeCactus(), w: 500, hit: 300 },
    welcome: { img: makeWelcomeSign(), w: 2600, hit: 300 },
    casinos: [
      makeCasinoSign('GOLDEN', 'CACTUS', '#ffe066', '#3dff9a'),
      makeCasinoSign('LUCKY', 'LIZARD', '#3dff9a', '#ff2bd6'),
      makeCasinoSign('COSMIC', 'COIN', '#19e6ff', '#ffe066'),
      makeCasinoSign('VELVET', 'ACE', '#ff2bd6', '#ffffff'),
      makeCasinoSign('SILVER', 'COYOTE', '#c9d6ff', '#19e6ff'),
      makeCasinoSign('JACKPOT', 'JUNCTION', '#ff8a3b', '#ffe066'),
    ].map((img) => ({ img, w: 2400, hit: 1400 })),
    towers: [
      makeTower('ZENITH', '#ff2bd6', 1),
      makeTower('OPAL', '#19e6ff', 2),
      makeTower('AURORA', '#3dff9a', 3),
      makeTower('HELIX', '#ffe066', 4),
    ].map((img) => ({ img, w: 2800, hit: 2400 })),
    billboards: [
      makeBillboard(['TONIGHT ONLY', 'THE AMAZING ZORBINI', 'MAGIC \u2022 MYSTERY \u2022 PIGEONS'], '#ff2bd6'),
      makeBillboard(['DOUBLE DOWN', 'DINER', 'ALL-YOU-CAN-EAT 24/7'], '#19e6ff'),
      makeBillboard(['NEON MESA', 'GRAND PRIX', '3 LAPS \u2022 NO LIMITS'], '#ffe066'),
    ].map((img) => ({ img, w: 2600, hit: 1600 })),
  };

  // ---------------------------------------------------------------------------
  // Track: "The Glitter Strip"
  // ---------------------------------------------------------------------------
  const ROAD = {
    LENGTH: { NONE: 0, SHORT: 25, MEDIUM: 50, LONG: 100 },
    HILL: { NONE: 0, LOW: 20, MEDIUM: 40, HIGH: 60 },
    CURVE: { NONE: 0, EASY: 2, MEDIUM: 4, HARD: 6 },
  };

  let segments = [];
  let trackLength = 0;

  const lastY = () => (segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y);
  const findSegment = (z) => segments[Math.floor(z / SEGMENT_LENGTH) % segments.length];

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      p1: { world: { x: 0, y: lastY(), z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
      p2: { world: { x: 0, y, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
      curve,
      sprites: [],
      cars: [],
      swags: [],
      colors: Math.floor(n / RUMBLE_LENGTH) % 2 ? COLORS.dark : COLORS.light,
      checker: -1,
      fog: 1,
      clip: 0,
      looped: false,
    });
  }

  function addRoad(enter, hold, leave, curve, y) {
    const startY = lastY();
    const endY = startY + Math.round(y || 0) * SEGMENT_LENGTH;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }

  const { LENGTH, HILL, CURVE } = ROAD;
  const addStraight = (n = LENGTH.MEDIUM) => addRoad(n, n, n, 0, 0);
  const addHill = (n = LENGTH.MEDIUM, h = HILL.MEDIUM) => addRoad(n, n, n, 0, h);
  const addCurve = (n = LENGTH.MEDIUM, c = CURVE.MEDIUM, h = HILL.NONE) => addRoad(n, n, n, c, h);
  const addSCurves = () => {
    addRoad(LENGTH.MEDIUM, LENGTH.MEDIUM, LENGTH.MEDIUM, -CURVE.EASY, HILL.NONE);
    addRoad(LENGTH.MEDIUM, LENGTH.MEDIUM, LENGTH.MEDIUM, CURVE.MEDIUM, HILL.MEDIUM);
    addRoad(LENGTH.MEDIUM, LENGTH.MEDIUM, LENGTH.MEDIUM, CURVE.EASY, -HILL.LOW);
    addRoad(LENGTH.MEDIUM, LENGTH.MEDIUM, LENGTH.MEDIUM, -CURVE.EASY, HILL.MEDIUM);
    addRoad(LENGTH.MEDIUM, LENGTH.MEDIUM, LENGTH.MEDIUM, -CURVE.MEDIUM, -HILL.MEDIUM);
  };
  const addBumps = () => {
    [5, -2, -5, 8, 5, -7, 5, -2].forEach((h) => addRoad(10, 10, 10, 0, h));
  };
  const addDownhillToEnd = (n = 200) => addRoad(n, n, n, -CURVE.EASY, -lastY() / SEGMENT_LENGTH);

  function addSprite(index, sprite, offset) {
    segments[index % segments.length].sprites.push({ source: sprite, offset });
  }

  function buildTrack() {
    segments = [];
    addStraight(LENGTH.SHORT);
    addStraight(LENGTH.LONG);                       // the Glitter Strip
    addCurve(LENGTH.MEDIUM, CURVE.MEDIUM, HILL.LOW);
    addStraight(LENGTH.MEDIUM);
    addSCurves();                                   // Fountain Chicane
    addHill(LENGTH.MEDIUM, HILL.MEDIUM);
    addCurve(LENGTH.LONG, -CURVE.MEDIUM, HILL.NONE);
    addBumps();                                     // Old Town cobbles
    addCurve(LENGTH.MEDIUM, CURVE.HARD, -HILL.LOW); // Coyote Hairpin
    addHill(LENGTH.LONG, -HILL.MEDIUM);
    addCurve(LENGTH.LONG, -CURVE.EASY, HILL.LOW);
    addCurve(LENGTH.LONG, CURVE.MEDIUM, -HILL.LOW);
    addDownhillToEnd(100);
    trackLength = segments.length * SEGMENT_LENGTH;

    // start / finish line (where the player's car sits when position == 0)
    const startIndex = findSegment(PLAYER_Z).index;
    segments[startIndex].checker = 0;
    segments[startIndex + 1].checker = 1;

    // roadside dressing
    addSprite(startIndex + 12, SPRITES.welcome, -1.25);
    addSprite(startIndex + 40, SPRITES.billboards[2], 1.3);
    const n = segments.length;
    for (let i = 20; i < n; i += 18) {
      addSprite(i, SPRITES.lampL, -1.12);
      addSprite(i + 9, SPRITES.lampR, 1.12);
    }
    for (let i = 10; i < n; i += 6) {
      const side = rand() < 0.5 ? -1 : 1;
      addSprite(i, rand() < 0.5 ? SPRITES.palm : SPRITES.palm2, side * randRange(1.35, 1.9));
    }
    let k = 0;
    for (let i = 70; i < n - 40; i += 55) {
      addSprite(i, SPRITES.casinos[k % SPRITES.casinos.length], (k % 2 ? 1 : -1) * randRange(1.45, 1.8));
      k++;
    }
    for (let i = 100; i < n - 60; i += 45) {
      const side = rand() < 0.5 ? -1 : 1;
      addSprite(i, randChoice(SPRITES.towers), side * randRange(2.6, 4.2));
    }
    for (let i = 300; i < n - 100; i += 260) {
      addSprite(i, randChoice(SPRITES.billboards), (rand() < 0.5 ? -1 : 1) * 1.5);
    }
    // the desert edge of town: a few cacti on the back stretch
    for (let i = Math.floor(n * 0.55); i < Math.floor(n * 0.75); i += 9) {
      addSprite(i, SPRITES.cactus, (rand() < 0.5 ? -1 : 1) * randRange(1.3, 2.5));
    }

    // conference swag scattered on the asphalt: single items, lines of 3, and lane-crossing diagonals
    const addSwag = (index, offset) => {
      segments[index % segments.length].swags.push({ type: Math.floor(rand() * SWAG_DEFS.length), offset, collected: false });
    };
    for (let i = startIndex + 80; i < n - 30; i += 110) {
      const lane = randChoice([-0.62, 0, 0.62]);
      const pattern = rand();
      if (pattern < 0.4) {
        for (let k = 0; k < 3; k++) addSwag(i + k * 7, lane);
      } else if (pattern < 0.7) {
        const dir = rand() < 0.5 ? 1 : -1;
        for (let k = 0; k < 3; k++) addSwag(i + k * 10, dir * (k - 1) * 0.62);
      } else {
        addSwag(i, lane + randRange(-0.15, 0.15));
      }
    }
  }

  function resetSwag() {
    segments.forEach((seg) => seg.swags.forEach((w) => { w.collected = false; }));
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  const STATE = { TITLE: 'title', COUNTDOWN: 'countdown', RACING: 'racing', FINISHED: 'finished' };
  const keys = { left: false, right: false, faster: false, slower: false, nitro: false };
  const touch = { left: false, right: false, active: false };

  const game = {
    state: STATE.TITLE,
    paused: false,
    position: 0,
    playerX: 0,
    speed: 0,
    distance: 0,
    raceTime: 0,
    lapStart: 0,
    lapTimes: [],
    lapsDone: 0,
    bestLap: Number(localStorage.getItem('neonMesa.bestLap')) || Infinity,
    nitro: 1,
    boosting: false,
    countdown: 0,
    place: NUM_RIVALS + 1,
    finalPlace: 0,
    skyOffset: 0,
    shake: 0,
    cars: [],
    flash: 0,
    swag: [],      // swag type indices, in the order they were grabbed
    popups: [],    // floating "+1 SOCKS" messages
  };

  function resetRace() {
    buildTrackCars();
    Object.assign(game, {
      position: 0, playerX: 0, speed: 0, distance: 0, raceTime: 0, lapStart: 0,
      lapTimes: [], lapsDone: 0, nitro: 1, boosting: false, countdown: 3, place: NUM_RIVALS + 1,
      finalPlace: 0, skyOffset: 0, shake: 0, swag: [], popups: [],
    });
    resetSwag();
    game.state = STATE.COUNTDOWN;
    audio.beep(440, 0.15);
  }

  function buildTrackCars() {
    segments.forEach((s) => { s.cars = []; });
    game.cars = [];
    for (let i = 0; i < NUM_RIVALS; i++) {
      const z = PLAYER_Z + SEGMENT_LENGTH * (6 + i * 5);
      const car = {
        sprite: SPRITES.rivals[i % SPRITES.rivals.length],
        offset: i % 2 ? 0.55 : -0.55,
        z,
        distance: z - PLAYER_Z,
        speed: 0,
        topSpeed: MAX_SPEED * (0.8 + i * 0.032),
      };
      findSegment(car.z).cars.push(car);
      game.cars.push(car);
    }
  }

  // ---------------------------------------------------------------------------
  // Audio (tiny WebAudio synth, started on first user gesture)
  // ---------------------------------------------------------------------------
  const audio = {
    ctx: null, engine: null, engineGain: null, filter: null, muted: false,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.engine = this.ctx.createOscillator();
      this.engine.type = 'sawtooth';
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 600;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engine.connect(this.filter).connect(this.engineGain).connect(this.ctx.destination);
      this.engine.start();
    },
    update(speedPct, boosting) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const on = !this.muted && !game.paused && (game.state === STATE.RACING || game.state === STATE.COUNTDOWN || game.state === STATE.FINISHED);
      this.engine.frequency.setTargetAtTime(50 + speedPct * 170 + (boosting ? 40 : 0), t, 0.05);
      this.engineGain.gain.setTargetAtTime(on ? 0.035 + speedPct * 0.03 : 0, t, 0.1);
    },
    beep(freq, dur) {
      if (!this.ctx || this.muted) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.value = 0.06;
      g.gain.setTargetAtTime(0, this.ctx.currentTime + dur * 0.6, dur / 4);
      o.connect(g).connect(this.ctx.destination);
      o.start(); o.stop(this.ctx.currentTime + dur);
    },
    pickup() {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      [988, 1319].forEach((f, i) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + i * 0.07);
        g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.07 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.15);
        o.connect(g).connect(this.ctx.destination);
        o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.16);
      });
    },
    crash() {
      if (!this.ctx || this.muted) return;
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      g.gain.value = 0.15;
      src.buffer = buf;
      src.connect(g).connect(this.ctx.destination);
      src.start();
    },
  };

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  function updateCarOffset(car, carSegment, playerSegment) {
    const lookahead = 20;
    const carW = CAR_W / ROAD_WIDTH;
    for (let i = 1; i < lookahead; i++) {
      const seg = segments[(carSegment.index + i) % segments.length];
      if (seg === playerSegment && car.speed > game.speed && overlap(game.playerX, PLAYER_W, car.offset, carW, 1.2)) {
        let dir;
        if (game.playerX > 0.5) dir = -1;
        else if (game.playerX < -0.5) dir = 1;
        else dir = car.offset > game.playerX ? 1 : -1;
        return dir * (1 / i) * (car.speed - game.speed) / MAX_SPEED;
      }
      for (const other of seg.cars) {
        if (other !== car && car.speed > other.speed && overlap(car.offset, carW, other.offset, carW, 1.2)) {
          let dir;
          if (other.offset > 0.5) dir = -1;
          else if (other.offset < -0.5) dir = 1;
          else dir = car.offset > other.offset ? 1 : -1;
          return dir * (1 / i) * (car.speed - other.speed) / MAX_SPEED;
        }
      }
    }
    if (car.offset < -0.85) return 0.02;
    if (car.offset > 0.85) return -0.02;
    return 0;
  }

  function updateCars(dt, playerSegment) {
    const moving = game.state === STATE.RACING || game.state === STATE.FINISHED;
    for (const car of game.cars) {
      if (!moving) continue;
      car.speed = Math.min(car.topSpeed, accelerate(car.speed, ACCEL * 0.8, dt));
      const oldSegment = findSegment(car.z);
      car.offset = limit(car.offset + updateCarOffset(car, oldSegment, playerSegment), -0.95, 0.95);
      car.z = increase(car.z, dt * car.speed, trackLength);
      car.distance += dt * car.speed;
      const newSegment = findSegment(car.z);
      if (oldSegment !== newSegment) {
        oldSegment.cars.splice(oldSegment.cars.indexOf(car), 1);
        newSegment.cars.push(car);
      }
    }
  }

  // Check every segment the car passed through this step (at nitro speed it can skip one).
  function collectSwag(fromZ, toZ) {
    let i = findSegment(fromZ).index;
    const end = findSegment(toZ).index;
    for (let guard = 0; guard < 4; guard++) {
      for (const item of segments[i].swags) {
        if (!item.collected && overlap(game.playerX, PLAYER_W, item.offset, (SWAG_W / ROAD_WIDTH) * (inWarmup() ? 1.8 : 1))) {
          item.collected = true;
          game.swag.push(item.type);
          game.nitro = Math.min(1, game.nitro + 0.12);
          game.popups.push({ text: `+1 ${SWAG_DEFS[item.type].label}`, color: SWAG_DEFS[item.type].glow, t: 0 });
          if (game.popups.length > 4) game.popups.shift();
          audio.pickup();
        }
      }
      if (i === end) break;
      i = (i + 1) % segments.length;
    }
  }

  function update(dt) {
    if (game.paused || game.state === STATE.TITLE) return;

    if (game.state === STATE.COUNTDOWN) {
      const before = Math.ceil(game.countdown);
      game.countdown -= dt;
      const after = Math.ceil(game.countdown);
      if (after !== before) {
        if (after > 0) audio.beep(440, 0.15);
        else { audio.beep(880, 0.4); game.state = STATE.RACING; }
      }
    }

    const racing = game.state === STATE.RACING;
    const controllable = racing;
    const playerSegment = findSegment(game.position + PLAYER_Z);
    const speedPct = game.speed / MAX_SPEED;
    const dx = dt * 2 * Math.min(speedPct, 1);
    const startPosition = game.position;

    updateCars(dt, playerSegment);

    game.position = increase(game.position, dt * game.speed, trackLength);
    if (racing) collectSwag(startPosition + PLAYER_Z, game.position + PLAYER_Z);

    const left = controllable && (keys.left || touch.left);
    const right = controllable && (keys.right || touch.right);
    const faster = controllable && (keys.faster || touch.active);
    const slower = controllable && keys.slower;

    if (left) game.playerX -= dx;
    else if (right) game.playerX += dx;
    const easy = inWarmup();
    game.playerX -= dx * speedPct * playerSegment.curve * CENTRIFUGAL * (easy ? 0.4 : 1);

    game.boosting = controllable && keys.nitro && game.nitro > 0 && game.speed > MAX_SPEED * 0.3;
    if (game.boosting) game.nitro = Math.max(0, game.nitro - dt * 0.33);
    else game.nitro = Math.min(1, game.nitro + dt * 0.05);
    const topSpeed = game.boosting ? MAX_SPEED * NITRO_FACTOR : MAX_SPEED;

    if (faster || game.boosting) game.speed = accelerate(game.speed, game.boosting ? ACCEL * 1.8 : ACCEL, dt);
    else if (slower) game.speed = accelerate(game.speed, BRAKING, dt);
    else game.speed = accelerate(game.speed, DECEL, dt);
    if (game.speed > topSpeed) game.speed = Math.max(topSpeed, accelerate(game.speed, DECEL * 2, dt));

    // off-road: slow down and hit things
    if (game.playerX < -1 || game.playerX > 1) {
      if (game.speed > OFFROAD_LIMIT) game.speed = accelerate(game.speed, OFFROAD_DECEL * (easy ? 0.35 : 1), dt);
      for (const sprite of (easy ? [] : playerSegment.sprites)) {
        const spriteW = (sprite.source.hit || sprite.source.w * 0.5) / ROAD_WIDTH;
        const spriteCenter = sprite.offset + (sprite.source.w / ROAD_WIDTH / 2) * (sprite.offset > 0 ? 1 : -1);
        if (overlap(game.playerX, PLAYER_W, spriteCenter, spriteW)) {
          if (game.speed > MAX_SPEED / 8) { audio.crash(); game.shake = 0.35; }
          game.speed = MAX_SPEED / 8;
          game.position = increase(playerSegment.p1.world.z, -PLAYER_Z, trackLength);
          break;
        }
      }
    }

    // bump into rival cars (they're ghosts during the warm-up)
    for (const car of (easy ? [] : playerSegment.cars)) {
      if (game.speed > car.speed && overlap(game.playerX, PLAYER_W, car.offset, CAR_W / ROAD_WIDTH, 0.8)) {
        game.speed = car.speed * (car.speed / game.speed);
        game.position = increase(car.z, -PLAYER_Z, trackLength);
        audio.crash();
        game.shake = 0.25;
        break;
      }
    }

    game.playerX = limit(game.playerX, -3, 3);
    game.speed = limit(game.speed, 0, MAX_SPEED * NITRO_FACTOR);

    // progress tracking (robust to being pushed backwards over the line)
    let moved = game.position - startPosition;
    if (moved < -trackLength / 2) moved += trackLength;
    if (moved > trackLength / 2) moved -= trackLength;
    const lapBefore = Math.floor(game.distance / trackLength);
    game.distance += moved;
    const lapAfter = Math.floor(game.distance / trackLength);

    game.skyOffset += 0.0006 * playerSegment.curve * moved / SEGMENT_LENGTH;
    game.shake = Math.max(0, game.shake - dt);
    game.flash = Math.max(0, game.flash - dt);
    game.popups.forEach((p) => { p.t += dt; });
    game.popups = game.popups.filter((p) => p.t < 1.4);

    if (racing) {
      game.raceTime += dt;
      if (lapAfter > lapBefore && lapAfter > game.lapsDone) {
        game.lapsDone = lapAfter;
        if (lapAfter < TOTAL_LAPS) resetSwag(); // fresh swag on the table every lap
        const lapTime = game.raceTime - game.lapStart;
        game.lapTimes.push(lapTime);
        game.lapStart = game.raceTime;
        game.flash = 2;
        if (lapTime < game.bestLap) {
          game.bestLap = lapTime;
          try { localStorage.setItem('neonMesa.bestLap', String(lapTime)); } catch (e) { /* storage disabled */ }
        }
        if (lapAfter >= TOTAL_LAPS) {
          game.state = STATE.FINISHED;
          game.finalPlace = computePlace();
          audio.beep(660, 0.2);
          setTimeout(() => audio.beep(990, 0.4), 220);
        } else {
          audio.beep(990, 0.15);
        }
      }
      game.place = computePlace();
    }

  }

  // How far through the warm-up we are: 0 at the start line, 1 once it's over.
  function warmupProgress() {
    if (game.state !== STATE.RACING && game.state !== STATE.COUNTDOWN) return 1;
    return limit(game.distance / (EASY_START_FRACTION * TOTAL_LAPS * trackLength), 0, 1);
  }
  const inWarmup = () => warmupProgress() < 1;

  function computePlace() {
    let ahead = 0;
    for (const car of game.cars) if (car.distance > game.distance) ahead++;
    return ahead + 1;
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function project(p, cameraX, cameraY, cameraZ) {
    p.camera.x = p.world.x - cameraX;
    p.camera.y = p.world.y - cameraY;
    p.camera.z = p.world.z - cameraZ;
    p.screen.scale = CAMERA_DEPTH / p.camera.z;
    p.screen.x = Math.round(WIDTH / 2 + p.screen.scale * p.camera.x * WIDTH / 2);
    p.screen.y = Math.round(HEIGHT / 2 - p.screen.scale * p.camera.y * HEIGHT / 2);
    p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * WIDTH / 2);
  }

  function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  function renderSegment(seg) {
    const { x: x1, y: y1, w: w1 } = seg.p1.screen;
    const { x: x2, y: y2, w: w2 } = seg.p2.screen;
    const c = seg.colors;
    const r1 = w1 / Math.max(6, 2 * LANES), r2 = w2 / Math.max(6, 2 * LANES);
    const l1 = w1 / Math.max(32, 8 * LANES), l2 = w2 / Math.max(32, 8 * LANES);

    ctx.fillStyle = c.grass;
    ctx.fillRect(0, y2, WIDTH, y1 - y2);
    polygon(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
    polygon(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
    polygon(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);

    if (seg.checker >= 0) {
      const squares = 12;
      for (let i = 0; i < squares; i++) {
        const a = i / squares, b = (i + 1) / squares;
        const col = (i + seg.checker) % 2 ? '#111' : '#f4f4f4';
        polygon(
          x1 - w1 + 2 * w1 * a, y1, x1 - w1 + 2 * w1 * b, y1,
          x2 - w2 + 2 * w2 * b, y2, x2 - w2 + 2 * w2 * a, y2, col);
      }
    } else if (c.lane) {
      const lw1 = (w1 * 2) / LANES, lw2 = (w2 * 2) / LANES;
      let lx1 = x1 - w1 + lw1, lx2 = x2 - w2 + lw2;
      for (let lane = 1; lane < LANES; lane++, lx1 += lw1, lx2 += lw2) {
        polygon(lx1 - l1 / 2, y1, lx1 + l1 / 2, y1, lx2 + l2 / 2, y2, lx2 - l2 / 2, y2, c.lane);
      }
    }

    if (seg.fog < 1) {
      ctx.globalAlpha = 1 - seg.fog;
      ctx.fillStyle = COLORS.fog;
      ctx.fillRect(0, y2, WIDTH, y1 - y2);
      ctx.globalAlpha = 1;
    }
  }

  function drawLayer(img, rotation, bottomY) {
    const w = img.width, h = img.height;
    const sx = Math.floor((((rotation % 1) + 1) % 1) * w);
    const sw = Math.min(WIDTH, w - sx);
    ctx.drawImage(img, sx, 0, sw, h, 0, bottomY - h, sw, h);
    if (sw < WIDTH) ctx.drawImage(img, 0, 0, WIDTH - sw, h, sw, bottomY - h, WIDTH - sw, h);
  }

  function drawSprite(sprite, scale, destX, destY, offsetX, offsetY, clipY) {
    const img = sprite.img;
    const destW = sprite.w * scale * WIDTH / 2;
    const destH = destW * img.height / img.width;
    destX += destW * offsetX;
    destY += destH * offsetY;
    const clipH = clipY ? Math.max(0, destY + destH - clipY) : 0;
    if (clipH < destH && destW > 0.5 && destW < WIDTH * 6) {
      ctx.drawImage(img, 0, 0, img.width, img.height - (img.height * clipH) / destH, destX, destY, destW, destH - clipH);
    }
  }

  // Pseudo-random but stable per item, so the pile doesn't shuffle every frame.
  const hash01 = (i, salt) => {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Layout of the roof pile for n items, in units of the car's width: rows that get
  // narrower as they go up; items shrink once the heap would get too tall.
  const pileCache = { n: -1, size: 0, slots: [] };
  function pileLayout(n) {
    if (pileCache.n === n) return pileCache;
    let size = 0.17;
    let slots = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      slots = [];
      let row = 0;
      while (slots.length < n) {
        const rowW = Math.max(0.24, 0.74 - row * 0.07);
        const per = Math.max(1, Math.floor(rowW / (size * 0.72)));
        for (let k = 0; k < per && slots.length < n; k++) {
          const i = slots.length;
          const x = per === 1 ? 0 : (k / (per - 1) - 0.5) * (rowW - size * 0.6);
          slots.push({
            x: x + (hash01(i, 1) - 0.5) * size * 0.25,
            y: row * size * 0.5 + hash01(i, 2) * size * 0.1,
            rot: (hash01(i, 3) - 0.5) * 0.9,
          });
        }
        row++;
      }
      if (row * size * 0.5 <= 0.34) break;
      size *= 0.92;
    }
    Object.assign(pileCache, { n, size, slots });
    return pileCache;
  }

  function drawSwagOnCar(destW, destH) {
    const roofItems = [];
    const bodyItems = [];
    game.swag.forEach((type, i) => (SWAG_DEFS[type].body ? bodyItems : roofItems).push({ type, i }));

    // stickers: slapped all over the rear panel and bumper
    const sz = destW * 0.085;
    bodyItems.forEach(({ type, i }) => {
      const x = (hash01(i, 4) - 0.5) * destW * 0.8;
      const y = -destH * (0.12 + hash01(i, 5) * 0.38);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((hash01(i, 6) - 0.5) * 0.8);
      ctx.drawImage(SWAG_DEFS[type].icon, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    });

    // everything else: a growing heap on the roof
    const layout = pileLayout(roofItems.length);
    const size = layout.size * destW;
    const roofY = -destH * 0.8;
    roofItems.forEach(({ type }, k) => {
      const slot = layout.slots[k];
      ctx.save();
      ctx.translate(slot.x * destW, roofY - slot.y * destW);
      ctx.rotate(slot.rot);
      ctx.drawImage(SWAG_DEFS[type].icon, -size / 2, -size * 0.75, size, size);
      ctx.restore();
    });
  }

  function drawPlayer(playerSegment, playerPercent) {
    const scale = CAMERA_DEPTH / PLAYER_Z;
    const camY = interpolate(playerSegment.p1.camera.y, playerSegment.p2.camera.y, playerPercent);
    const speedPct = game.speed / MAX_SPEED;
    const offroad = game.playerX < -1 || game.playerX > 1;
    const bounce = (offroad ? 4 : 1.5) * Math.random() * speedPct * (Math.random() < 0.5 ? -1 : 1);
    const destY = HEIGHT / 2 - scale * camY * HEIGHT / 2 + bounce;
    const steer = (keys.left || touch.left) ? -1 : (keys.right || touch.right) ? 1 : 0;
    const destW = SPRITES.player.w * scale * WIDTH / 2;
    const destH = destW * SPRITES.player.img.height / SPRITES.player.img.width;

    ctx.save();
    ctx.translate(WIDTH / 2, destY);
    ctx.rotate(steer * 0.04 * Math.min(1, speedPct * 2));
    if (game.boosting) {
      ctx.shadowColor = '#19e6ff';
      ctx.shadowBlur = 30;
      ctx.fillStyle = `rgba(120,220,255,${0.4 + Math.random() * 0.4})`;
      ctx.beginPath(); ctx.ellipse(-destW * 0.2, -destH * 0.12, 12, 8 + Math.random() * 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(destW * 0.2, -destH * 0.12, 12, 8 + Math.random() * 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.drawImage(SPRITES.player.img, -destW / 2, -destH, destW, destH);
    if (game.swag.length) drawSwagOnCar(destW, destH);
    ctx.restore();
  }

  function render() {
    const baseSegment = findSegment(game.position);
    const basePercent = percentRemaining(game.position, SEGMENT_LENGTH);
    const playerSegment = findSegment(game.position + PLAYER_Z);
    const playerPercent = percentRemaining(game.position + PLAYER_Z, SEGMENT_LENGTH);
    const playerY = interpolate(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
    const now = performance.now() / 1000;
    const ghostCars = inWarmup();

    ctx.save();
    if (game.shake > 0) ctx.translate((Math.random() - 0.5) * 14 * game.shake, (Math.random() - 0.5) * 14 * game.shake);

    ctx.drawImage(SKY, 0, 0);
    drawLayer(MOUNTAINS, game.skyOffset, HORIZON + 4);
    drawLayer(SKYLINE, game.skyOffset * 2, HORIZON + 6);
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, HORIZON + 6, WIDTH, HEIGHT - HORIZON);

    let maxy = HEIGHT;
    let x = 0;
    let dx = -(baseSegment.curve * basePercent);

    for (let n = 0; n < DRAW_DISTANCE; n++) {
      const seg = segments[(baseSegment.index + n) % segments.length];
      seg.looped = seg.index < baseSegment.index;
      seg.fog = exponentialFog(n / DRAW_DISTANCE, FOG_DENSITY);
      seg.clip = maxy;
      const camZ = game.position - (seg.looped ? trackLength : 0);
      project(seg.p1, game.playerX * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, camZ);
      project(seg.p2, game.playerX * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, camZ);
      x += dx;
      dx += seg.curve;
      if (seg.p1.camera.z <= CAMERA_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
      renderSegment(seg);
      maxy = seg.p1.screen.y;
    }

    for (let n = DRAW_DISTANCE - 1; n > 0; n--) {
      const seg = segments[(baseSegment.index + n) % segments.length];

      for (const car of seg.cars) {
        const pct = percentRemaining(car.z, SEGMENT_LENGTH);
        const scale = interpolate(seg.p1.screen.scale, seg.p2.screen.scale, pct);
        const cx = interpolate(seg.p1.screen.x, seg.p2.screen.x, pct) + scale * car.offset * ROAD_WIDTH * WIDTH / 2;
        const cy = interpolate(seg.p1.screen.y, seg.p2.screen.y, pct);
        if (seg.p1.camera.z > CAMERA_DEPTH) {
          if (ghostCars) ctx.globalAlpha = 0.5;
          drawSprite(car.sprite, scale, cx, cy, -0.5, -1, seg.clip);
          ctx.globalAlpha = 1;
        }
      }

      if (seg.swags.length && seg.p1.camera.z > CAMERA_DEPTH) {
        const scale = seg.p1.screen.scale;
        for (const item of seg.swags) {
          if (item.collected) continue;
          const sx = seg.p1.screen.x + scale * item.offset * ROAD_WIDTH * WIDTH / 2;
          const bob = Math.sin(now * 4 + seg.index) * 0.06;
          drawSprite(SWAG_DEFS[item.type].road, scale, sx, seg.p1.screen.y, -0.5, -1.04 + bob, seg.clip);
        }
      }

      for (const sprite of seg.sprites) {
        const scale = seg.p1.screen.scale;
        const sx = seg.p1.screen.x + scale * sprite.offset * ROAD_WIDTH * WIDTH / 2;
        const sy = seg.p1.screen.y;
        if (seg.p1.camera.z > CAMERA_DEPTH) drawSprite(sprite.source, scale, sx, sy, sprite.offset < 0 ? -1 : 0, -1, seg.clip);
      }

      if (seg === playerSegment) drawPlayer(playerSegment, playerPercent);
    }

    ctx.restore();
    renderHud();
  }

  // ---------------------------------------------------------------------------
  // HUD & screens
  // ---------------------------------------------------------------------------
  function hudText(text, x, y, size, color, align = 'left', blur = 10) {
    ctx.font = `bold ${size}px "Trebuchet MS", "Arial Black", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(10,4,24,0.6)';
    roundRect(ctx, x, y, w, h, 10);
    ctx.strokeStyle = 'rgba(255,43,214,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function renderHud() {
    if (game.state === STATE.TITLE) { renderTitle(); return; }

    const lap = Math.min(TOTAL_LAPS, Math.floor(Math.max(0, game.distance) / trackLength) + 1);
    const place = game.state === STATE.FINISHED ? game.finalPlace : game.place;

    panel(16, 14, 190, 84);
    hudText(`LAP ${lap}/${TOTAL_LAPS}`, 30, 38, 24, '#ffe066');
    hudText(`POS ${ordinal(place)}/${NUM_RIVALS + 1}`, 30, 74, 24, '#ff2bd6');

    panel(16, 106, 190, 48);
    hudText(`SWAG ${game.swag.length}`, 30, 130, 22, '#3dff9a');
    ctx.font = 'bold 22px "Trebuchet MS", "Arial Black", sans-serif';
    const iconsX = 30 + ctx.measureText(`SWAG ${game.swag.length}`).width + 8;
    const recent = game.swag.slice(-Math.max(0, Math.min(3, Math.floor((198 - iconsX) / 28))));
    recent.forEach((type, i) => ctx.drawImage(SWAG_DEFS[type].icon, iconsX + i * 28, 116, 26, 26));

    game.popups.forEach((p, i) => {
      ctx.globalAlpha = Math.max(0, 1 - p.t / 1.4);
      hudText(p.text, WIDTH / 2, HEIGHT * 0.52 - p.t * 60 - i * 8, 26, p.color, 'center', 14);
      ctx.globalAlpha = 1;
    });

    panel(WIDTH / 2 - 130, 14, 260, 84);
    hudText(formatTime(game.raceTime), WIDTH / 2, 40, 30, '#ffffff', 'center');
    hudText(`LAP ${formatTime(game.raceTime - game.lapStart)}  BEST ${formatTime(game.bestLap)}`, WIDTH / 2, 76, 14, '#19e6ff', 'center', 6);

    panel(WIDTH - 216, 14, 200, 84);
    const mph = Math.round((game.speed / MAX_SPEED) * MPH_AT_MAX);
    hudText(String(mph), WIDTH - 110, 44, 38, game.boosting ? '#19e6ff' : '#ffffff', 'right');
    hudText('MPH', WIDTH - 102, 50, 14, '#ffe066');
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(WIDTH - 200, 78, 168, 10);
    ctx.fillStyle = game.nitro > 0.25 ? '#19e6ff' : '#ff3355';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
    ctx.fillRect(WIDTH - 200, 78, 168 * game.nitro, 10);
    ctx.shadowBlur = 0;
    hudText('N2O', WIDTH - 28, 83, 11, '#ffffff', 'right', 4);

    if (inWarmup()) {
      const left = 1 - warmupProgress();
      panel(WIDTH / 2 - 150, 106, 300, 46);
      hudText('WARM-UP \u2022 NO CRASHES', WIDTH / 2, 122, 15, '#3dff9a', 'center', 8);
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(WIDTH / 2 - 120, 136, 240, 7);
      ctx.fillStyle = '#3dff9a';
      ctx.fillRect(WIDTH / 2 - 120, 136, 240 * left, 7);
    }

    if (game.state === STATE.COUNTDOWN) {
      const n = Math.ceil(game.countdown);
      overlayText(n > 0 ? String(n) : 'GO!', n > 0 ? '#ffe066' : '#3dff9a');
    } else if (game.state === STATE.RACING && game.raceTime < 1) {
      overlayText('GO!', '#3dff9a');
    } else if (game.state === STATE.RACING && game.flash > 0 && game.lapTimes.length) {
      const last = game.lapTimes[game.lapTimes.length - 1];
      const final = game.lapTimes.length === TOTAL_LAPS - 1;
      hudText(final ? 'FINAL LAP!' : `LAP ${formatTime(last)}`, WIDTH / 2, 150, 40, final ? '#ff2bd6' : '#ffe066', 'center', 20);
    }

    if (game.state === STATE.FINISHED) renderResults();
    if (game.paused) {
      ctx.fillStyle = 'rgba(10,4,24,0.6)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      overlayText('PAUSED', '#19e6ff');
      hudText('Press P to resume', WIDTH / 2, HEIGHT / 2 + 70, 20, '#ffffff', 'center');
    }
    if (audio.muted) hudText('\u{1F507} muted', 20, HEIGHT - 20, 14, '#ffffff', 'left', 0);
  }

  function overlayText(text, color) {
    hudText(text, WIDTH / 2, HEIGHT / 2 - 40, 110, color, 'center', 30);
  }

  function renderTitle() {
    ctx.fillStyle = 'rgba(10,4,24,0.55)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    hudText('NEON MESA', WIDTH / 2, 150, 96, '#ff2bd6', 'center', 36);
    hudText('GRAND PRIX', WIDTH / 2, 235, 64, '#19e6ff', 'center', 28);
    hudText('3 laps of the Glitter Strip. 8 cars. One jackpot.', WIDTH / 2, 300, 22, '#ffe066', 'center', 8);
    hudText('Grab the conference swag on the road. It all piles onto your car!', WIDTH / 2, 332, 18, '#3dff9a', 'center', 6);
    const lines = [
      'Arrow keys / WASD: drive and steer',
      'SPACE / SHIFT: nitro    P: pause    M: mute',
      'Touch: hold left / right side to steer, hold anywhere for gas',
    ];
    lines.forEach((l, i) => hudText(l, WIDTH / 2, 380 + i * 28, 18, '#ffffff', 'center', 0));
    if (isFinite(game.bestLap)) hudText(`Best lap: ${formatTime(game.bestLap)}`, WIDTH / 2, 480, 18, '#3dff9a', 'center', 6);
    if (Math.floor(performance.now() / 500) % 2 === 0) {
      hudText('PRESS ENTER OR TAP TO START', WIDTH / 2, 540, 30, '#ffe066', 'center', 18);
    }
  }

  function renderResults() {
    ctx.fillStyle = 'rgba(10,4,24,0.7)';
    ctx.fillRect(WIDTH / 2 - 300, 130, 600, 400);
    ctx.strokeStyle = '#ff2bd6';
    ctx.lineWidth = 3;
    ctx.strokeRect(WIDTH / 2 - 300, 130, 600, 400);
    const msg = game.finalPlace === 1 ? 'JACKPOT! YOU WIN!' : game.finalPlace <= 3 ? 'ON THE PODIUM!' : 'BETTER LUCK NEXT TIME';
    hudText(msg, WIDTH / 2, 190, 38, game.finalPlace === 1 ? '#ffe066' : '#ff2bd6', 'center', 20);
    hudText(`Finished ${ordinal(game.finalPlace)} of ${NUM_RIVALS + 1}`, WIDTH / 2, 245, 28, '#ffffff', 'center', 6);
    game.lapTimes.forEach((t, i) => {
      hudText(`Lap ${i + 1}: ${formatTime(t)}`, WIDTH / 2, 295 + i * 30, 22, '#19e6ff', 'center', 4);
    });
    hudText(`Total: ${formatTime(game.lapTimes.reduce((a, b) => a + b, 0))}`, WIDTH / 2, 395, 24, '#3dff9a', 'center', 6);

    const counts = SWAG_DEFS.map((d, type) => ({ d, n: game.swag.filter((t) => t === type).length })).filter((c) => c.n > 0);
    hudText(`Swag haul: ${game.swag.length} item${game.swag.length === 1 ? '' : 's'}`, WIDTH / 2, 435, 22, '#ff2bd6', 'center', 8);
    const slotW = 54;
    let x = WIDTH / 2 - (counts.length * slotW) / 2 + slotW / 2;
    counts.forEach(({ d, n }) => {
      ctx.drawImage(d.icon, x - 16, 452, 32, 32);
      hudText(`\u00d7${n}`, x, 494, 14, '#ffffff', 'center', 0);
      x += slotW;
    });
    hudText('Press ENTER or tap to race again', WIDTH / 2, 516, 18, '#ffe066', 'center', 8);
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'faster', KeyW: 'faster',
    ArrowDown: 'slower', KeyS: 'slower',
    Space: 'nitro', ShiftLeft: 'nitro', ShiftRight: 'nitro',
  };

  function startOrRestart() {
    audio.init();
    if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
    if (game.state === STATE.TITLE || game.state === STATE.FINISHED) resetRace();
  }

  window.addEventListener('keydown', (e) => {
    if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
    if (e.code === 'Enter') startOrRestart();
    if ((e.code === 'KeyP' || e.code === 'Escape') && (game.state === STATE.RACING || game.state === STATE.COUNTDOWN)) game.paused = !game.paused;
    if (e.code === 'KeyM') audio.muted = !audio.muted;
  });
  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = false; e.preventDefault(); }
  });
  window.addEventListener('blur', () => {
    Object.keys(keys).forEach((k) => { keys[k] = false; });
    if (game.state === STATE.RACING) game.paused = true;
  });

  function handlePointer(e) {
    const rect = canvas.getBoundingClientRect();
    const pts = e.touches ? Array.from(e.touches) : (e.buttons ? [e] : []);
    touch.active = pts.length > 0;
    touch.left = pts.some((p) => (p.clientX - rect.left) / rect.width < 0.33);
    touch.right = pts.some((p) => (p.clientX - rect.left) / rect.width > 0.67);
    if (e.cancelable) e.preventDefault();
  }
  canvas.addEventListener('touchstart', (e) => { startOrRestart(); handlePointer(e); }, { passive: false });
  canvas.addEventListener('touchmove', handlePointer, { passive: false });
  canvas.addEventListener('touchend', handlePointer, { passive: false });
  canvas.addEventListener('touchcancel', handlePointer, { passive: false });
  canvas.addEventListener('mousedown', () => { if (game.state === STATE.TITLE || game.state === STATE.FINISHED) startOrRestart(); });

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  buildTrack();
  buildTrackCars();

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    acc += Math.min(0.25, (now - last) / 1000);
    last = now;
    while (acc >= STEP) {
      update(STEP);
      acc -= STEP;
    }
    render();
    audio.update(Math.min(game.speed / MAX_SPEED, NITRO_FACTOR), game.boosting);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // exposed for debugging / automated smoke tests
  window.__neonMesa = { game, update, render, keys, resetRace, get trackLength() { return trackLength; }, get segments() { return segments; }, SWAG_DEFS };
})();
