/* ===================================================
   サンタのえんとつ便 - ゲーム本体
   そりは一定の位置を飛び、町が右から左へ流れる。
   タップでプレゼントをまっすぐ下に落とし、えんとつに入れる。
=================================================== */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // ---------- 定数 ----------
  const W = 360, H = 480, GROUND = 442;      // 盤面の大きさと、雪の地面の高さ
  const SANTA_X = 104, SANTA_Y = 70;          // そりの位置（プレゼントは SANTA_X の真下に落ちる）
  const DROP_Y = SANTA_Y + 26;                // プレゼントが手をはなれる高さ
  const G = 1000;                             // 重力（px/秒²）
  const V0 = 135, V1 = 265;                   // 町が流れる速さ（はじめ → おわり、px/秒）
  const HOUSES = 24, PRESENTS = 30;
  const SPARE = PRESENTS - HOUSES;            // 予備のプレゼントの数
  const PS = 8;                               // プレゼントの半分の大きさ
  const RIM = 5;                              // えんとつのふちの厚み
  const CHIM_H = 26;                          // えんとつが屋根から出ている高さ
  const CENTER = 0.35;                        // ど真ん中とみなす範囲（口の半幅に対する割合）
  const COOLDOWN = 0.14;                      // 連打よけ（秒）
  const BEST_KEY = "santa-best";
  const TAU = Math.PI * 2;

  const RANKS = [
    { min: 24, name: "伝説のサンタクロース", comment: "24軒すべてに配達。今夜、泣く子はひとりもいない。" },
    { min: 21, name: "ベテランサンタ", comment: "ほぼ完ぺき。トナカイも安心してついてくる。" },
    { min: 16, name: "一人前のサンタ", comment: "だいたい届いた。届かなかった家には、あとで歩いて行こう。" },
    { min: 10, name: "見習いサンタ", comment: "半分くらいは届いた。落ちるまでの時間を読むのがコツ。" },
    { min: 4, name: "あわてんぼうサンタ", comment: "屋根と庭がプレゼントだらけ。もう少し手前で落としてみよう。" },
    { min: 0, name: "トナカイと交代", comment: "今夜はトナカイが配ったほうが早いかもしれない。" },
  ];
  const WALLS = ["#c9704c", "#d8b483", "#7fa2b8", "#b6585c", "#8fae80", "#c7a0b6", "#d6c9b4"];
  const GIFTS = [["#e23b4e", "#ffd76a"], ["#2f9e62", "#ffffff"], ["#3f7fd9", "#ffe08a"], ["#f2b632", "#d21f3c"], ["#9a5bd0", "#ffffff"]];
  const LIGHTS = ["#ff5a5a", "#ffd76a", "#6fe38a", "#6ab8ff"];

  const rnd = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const frac = (v) => v - Math.floor(v);

  const board = $("board");
  const ctx = board.getContext("2d");

  const state = {
    phase: "start",   // start / play / ending / result
    items: [],        // 町にならぶもの（家・ビル・木）
    endCam: 1,        // 最後の家のえんとつがそりの真下に来るカメラ位置
    cam: 0,           // 町がどれだけ流れたか
    speed: V0,
    t: 0,             // 経過時間（秒）
    presents: [],     // 落ちているプレゼント
    floats: [],       // うかぶ文字
    parts: [],        // きらきら・雪けむり
    left: PRESENTS,
    delivered: 0,
    passed: 0,        // 届けられずに通りすぎた家
    wasted: 0,        // えんとつに入らなかったプレゼント
    centers: 0,
    combo: 0,
    maxCombo: 0,
    score: 0,
    cool: 0,
    throwT: 0,        // 投げるしぐさの残り時間
    dropped: false,   // 1個でも落としたか（最初の案内を消す）
    endT: 0,
    endMsg: "",
    last: 0,
    raf: 0,
    shareText: "",
  };

  // 夜空の星と、ちらつく雪（位置は固定の乱数）
  const stars = Array.from({ length: 46 }, () => ({ x: rnd(0, W), y: rnd(0, 330), r: rnd(0.5, 1.4), ph: rnd(0, TAU) }));
  const flakes = Array.from({ length: 44 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.8, 2), vy: rnd(18, 46), dr: rnd(-8, 8) }));

  // ---------- 音 ----------
  let actx = null;
  function audio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === "suspended") actx.resume();
    return actx;
  }
  function tone(type, f0, f1, dur, vol, delay) {
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(a.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  const sfx = {
    drop() { tone("sine", 880, 420, 0.12, 0.12); },
    hit() { tone("triangle", 1320, 1320, 0.16, 0.2); tone("triangle", 1760, 1760, 0.24, 0.16, 0.07); },
    center() { this.hit(); tone("sine", 2640, 2640, 0.32, 0.1, 0.14); },
    miss() { tone("triangle", 220, 110, 0.14, 0.2); },
    pass() { tone("sine", 300, 200, 0.2, 0.08); },
    dup() { tone("square", 520, 420, 0.08, 0.05); },
    empty() { tone("square", 160, 140, 0.1, 0.07); },
    end() { [784, 988, 1175, 1568].forEach((f, i) => tone("triangle", f, f, 0.22, 0.16, i * 0.11)); },
  };

  // ---------- 町をつくる ----------
  function makeHouse(i, x) {
    const k = i / (HOUSES - 1);
    const w = rnd(94, 128), bodyH = rnd(62, 150), roofH = rnd(34, 46);
    // えんとつの位置。棟の真上は避ける
    let rel = rnd(0.2, 0.8);
    if (Math.abs(rel - 0.5) < 0.1) rel += rel < 0.5 ? -0.12 : 0.12;
    // 口の半幅。はじめの3軒は広く、だんだんせまく
    const open = i < 3 ? 19 : lerp(18, 13, k) + rnd(-1.5, 1.5);
    const cx = w * rel;
    const roofAtChimney = GROUND - bodyH - roofH * (1 - Math.abs(cx - w / 2) / (w / 2 + 8));
    return { kind: "house", i, x, w, bodyH, roofH, cx, open, ct: roofAtChimney - CHIM_H, color: pick(WALLS), done: false, passed: false };
  }
  function buildRoute() {
    const items = [];
    let x = W + 130;   // 最初の家が来るまで、ひと呼吸おく
    for (let i = 0; i < HOUSES; i++) {
      const h = makeHouse(i, x);
      items.push(h);
      x += h.w;
      if (i === HOUSES - 1) break;
      if (i >= 2 && Math.random() < 0.22) {
        // えんとつのないビル
        const bw = rnd(62, 84);
        items.push({ kind: "block", x: x + 26, w: bw, h: rnd(120, 200), seed: Math.random() });
        x += 26 + bw + 26;
      } else {
        const gap = rnd(64, 130);
        if (gap > 80) items.push({ kind: "tree", x: x + gap / 2, w: 0, h: rnd(46, 78) });
        x += gap;
      }
    }
    const lastHouse = items.filter((it) => it.kind === "house").pop();
    state.items = items;
    state.endCam = lastHouse.x + lastHouse.cx - SANTA_X;
  }

  const roofY = (h, sx, px) => GROUND - h.bodyH - h.roofH * Math.max(0, 1 - Math.abs(px - (sx + h.w / 2)) / (h.w / 2 + 8));

  // 横位置 px の真下で、いちばん上にある面をさがす
  function surfaceAt(px) {
    let best = { y: GROUND, type: "ground", item: null, d: 0 };
    for (const it of state.items) {
      const sx = it.x - state.cam;
      if (sx > W + 40 || sx + it.w < -60) continue;
      let cand = null;
      if (it.kind === "house") {
        const d = Math.abs(px - (sx + it.cx));
        if (d <= it.open) cand = { y: it.ct, type: "open", item: it, d };
        else if (d <= it.open + RIM + PS) cand = { y: it.ct, type: "rim", item: it, d: px - (sx + it.cx) };
        else if (px >= sx - 8 - PS / 2 && px <= sx + it.w + 8 + PS / 2) cand = { y: roofY(it, sx, px), type: "roof", item: it, d: 0 };
      } else if (it.kind === "block") {
        if (px >= sx - PS && px <= sx + it.w + PS) cand = { y: GROUND - it.h, type: "block", item: it, d: 0 };
      }
      if (cand && cand.y < best.y) best = cand;
    }
    return best;
  }

  // ---------- 進行 ----------
  function startGame() {
    audio();
    buildRoute();
    Object.assign(state, {
      phase: "play", cam: 0, speed: V0, t: 0, presents: [], floats: [], parts: [],
      left: PRESENTS, delivered: 0, passed: 0, wasted: 0, centers: 0, combo: 0, maxCombo: 0, score: 0,
      cool: 0, throwT: 0, dropped: false, endT: 0, endMsg: "", last: 0,
    });
    updateHud();
    showScreen("play");
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(frame);
  }

  function drop() {
    if (state.phase !== "play" || state.cool > 0) return;
    if (state.left <= 0) {
      sfx.empty();
      const box = $("hud-left-box");
      box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake");
      return;
    }
    state.left--;
    state.cool = COOLDOWN;
    state.throwT = 0.2;
    state.dropped = true;
    state.presents.push({ x: SANTA_X, y: DROP_Y + bob(), vy: 30, vx: 0, rot: 0, spin: rnd(-3, 3), kind: Math.floor(Math.random() * GIFTS.length), st: "fall", t: 0, item: null });
    sfx.drop();
    updateHud();
  }

  const bob = () => Math.sin(state.t * 3) * 3;

  function addFloat(sx, y, text, color, size) {
    state.floats.push({ wx: sx + state.cam, y, text, color, size: size || 15, t: 0 });
  }
  function burst(sx, y, n, colors, speed, up) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU), v = rnd(speed * 0.3, speed);
      state.parts.push({ wx: sx + state.cam, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, t: 0, life: rnd(0.4, 0.8), color: pick(colors), r: rnd(1.4, 3) });
    }
  }

  // プレゼントが何かに当たった
  function land(p, s) {
    const it = s.item;
    if (s.type === "open") {
      p.st = "in"; p.t = 0; p.item = it;
      const sx = it.x - state.cam + it.cx;
      if (it.done) {
        // 同じ家に2個目
        state.wasted++;
        addFloat(sx, it.ct - 14, "もう届けたよ", "#b9c6e0", 13);
        sfx.dup();
        return;
      }
      it.done = true;
      state.delivered++;
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      const center = s.d <= it.open * CENTER;
      if (center) state.centers++;
      const pts = 100 + (center ? 50 : 0) + Math.min(100, 10 * (state.combo - 1));
      state.score += pts;
      addFloat(sx, it.ct - 16, `${center ? "ど真ん中！" : "ナイス！"} +${pts}`, center ? "#ffd76a" : "#ffffff", center ? 17 : 15);
      if (state.combo >= 3) addFloat(sx, it.ct - 36, `${state.combo}れんぞく`, "#8fe3a8", 12);
      burst(sx, it.ct, center ? 16 : 9, center ? ["#ffd76a", "#fff", "#ff8a9a"] : ["#fff", "#ffd76a"], 120, 60);
      if (center) sfx.center(); else sfx.hit();
      updateHud();
      return;
    }
    // はずれ
    state.wasted++;
    state.combo = 0;
    p.st = "bounce"; p.t = 0;
    p.spin = rnd(-12, 12);
    if (s.type === "rim") {
      p.vy = -240; p.vx = Math.sign(s.d || 1) * 90 - state.speed * 0.5;
      addFloat(p.x, s.y - 14, "おしい！", "#ffb3bd", 14);
    } else if (s.type === "roof") {
      p.vy = -200; p.vx = -state.speed * 0.7 + rnd(-30, 30);
      addFloat(p.x, s.y - 12, "やねの上…", "#b9c6e0", 12);
    } else if (s.type === "block") {
      p.vy = -200; p.vx = -state.speed * 0.7 + rnd(-30, 30);
      addFloat(p.x, s.y - 12, "えんとつがない！", "#b9c6e0", 12);
    } else {
      p.vy = -130; p.vx = -state.speed;
      addFloat(p.x, s.y - 12, "雪の上…", "#b9c6e0", 12);
    }
    burst(p.x, s.y, 7, ["#fff", "#dbe7f7"], 80, 50);
    sfx.miss();
  }

  function update(dt) {
    state.t += dt;
    state.cool = Math.max(0, state.cool - dt);
    state.throwT = Math.max(0, state.throwT - dt);
    // 進むほど速くなる
    state.speed = lerp(V0, V1, clamp(state.cam / state.endCam, 0, 1));
    const dx = state.speed * dt;
    state.cam += dx;

    // プレゼント
    for (const p of state.presents) {
      p.t += dt;
      if (p.st === "fall") {
        p.vy += G * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
        const s = surfaceAt(p.x);
        if (p.y + PS >= s.y) { p.y = s.y - PS; land(p, s); }
      } else if (p.st === "in") {
        // えんとつといっしょに流れながら、しずむ
        p.x -= dx; p.y += 170 * dt;
      } else {
        p.vy += G * dt; p.y += p.vy * dt; p.x += p.vx * dt; p.rot += p.spin * dt;
      }
    }
    state.presents = state.presents.filter((p) => !((p.st === "in" && p.t > 0.16) || (p.st === "bounce" && p.t > 0.7)));

    // 届けられずに通りすぎた家
    for (const it of state.items) {
      if (it.kind !== "house" || it.done || it.passed) continue;
      const cx = it.x - state.cam + it.cx;
      if (cx + it.open < SANTA_X - 1) {
        it.passed = true;
        state.passed++;
        state.combo = 0;
        addFloat(cx, it.ct - 14, "とどかず…", "#8fa3c8", 12);
        sfx.pass();
      }
    }

    for (const f of state.floats) f.t += dt;
    state.floats = state.floats.filter((f) => f.t < 0.95);
    for (const q of state.parts) { q.t += dt; q.vy += 300 * dt; q.wx += q.vx * dt; q.y += q.vy * dt; }
    state.parts = state.parts.filter((q) => q.t < q.life);
    for (const s of flakes) {
      s.y += s.vy * dt; s.x -= (state.speed * 0.2 + s.dr) * dt;
      if (s.y > H + 4) { s.y = -4; s.x = rnd(0, W + 60); }
      if (s.x < -4) s.x += W + 8;
    }

    // おわりの判定：全部の家が決まったか、プレゼントを使いきった
    if (state.phase === "play") {
      const falling = state.presents.some((p) => p.st === "fall");
      const allDone = state.delivered + state.passed >= HOUSES;
      if (!falling && (allDone || state.left <= 0)) {
        state.phase = "ending";
        state.endT = 0;
        state.endMsg = allDone ? "配達おわり！" : "プレゼントがなくなった！";
        sfx.end();
      }
    } else if (state.phase === "ending") {
      state.endT += dt;
      if (state.endT > 1.5) finish();
    }
  }

  function finish() {
    state.phase = "result";
    cancelAnimationFrame(state.raf);
    // むだにした数が予備より少なければ、のこりがボーナスになる
    const bonus = state.delivered > 0 ? 30 * Math.max(0, SPARE - state.wasted) : 0;
    state.score += bonus;
    const d = state.delivered;
    const rank = RANKS.find((r) => d >= r.min);
    const best = loadBest();
    const isNew = state.score > 0 && (best === null || state.score > best);
    if (isNew) saveBest(state.score);
    $("result-done").textContent = String(d);
    $("result-rank").textContent = rank.name;
    $("result-comment").textContent = rank.comment;
    $("result-score").textContent = state.score.toLocaleString("ja-JP");
    $("result-best").innerHTML = isNew
      ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！'
      : best !== null ? `自己ベスト ${best.toLocaleString("ja-JP")} 点` : "";
    $("chips").innerHTML =
      `<div class="chip">ど真ん中<b>${state.centers}回</b></div>` +
      `<div class="chip">最大れんぞく<b>${state.maxCombo}軒</b></div>` +
      `<div class="chip">むだなし賞<b>+${bonus}</b></div>`;
    const url = `${location.origin}${location.pathname}`;
    const text = `サンタのえんとつ便 🎅 24軒中${d}軒にお届け【${rank.name}】\nスコア ${state.score.toLocaleString("ja-JP")}点。えんとつにプレゼント、入れられる？\n#Ludom`;
    state.shareText = text + "\n" + url;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    showScreen("result");
  }

  function updateHud() {
    $("hud-done").textContent = String(state.delivered);
    $("hud-left").textContent = String(state.left);
    $("hud-score").textContent = state.score.toLocaleString("ja-JP");
    $("hud-left-box").classList.toggle("empty", state.left <= 0);
  }

  // ---------- 絵 ----------
  function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  function drawHill(c, off, base, amp, color) {
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) c.lineTo(x, base + amp * Math.sin((x + off) * 0.011) + amp * 0.5 * Math.sin((x + off) * 0.027 + 1.3));
    c.lineTo(W, H); c.closePath(); c.fill();
  }
  function drawSky(c, t, cam) {
    const g = c.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, "#081430"); g.addColorStop(0.6, "#1b3566"); g.addColorStop(1, "#3a5e96");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = "#fff";
    for (const s of stars) { c.globalAlpha = 0.45 + 0.4 * Math.sin(t * 1.7 + s.ph); c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
    // 月
    const mg = c.createRadialGradient(300, 54, 10, 300, 54, 62);
    mg.addColorStop(0, "#fdf2c055"); mg.addColorStop(1, "#fdf2c000");
    c.fillStyle = mg; c.beginPath(); c.arc(300, 54, 62, 0, TAU); c.fill();
    c.fillStyle = "#fdf2c0"; c.beginPath(); c.arc(300, 54, 22, 0, TAU); c.fill();
    c.fillStyle = "#eedd9c";
    for (const [mx, my, mr] of [[293, 48, 4], [307, 60, 5], [304, 44, 2.5]]) { c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill(); }
    // 遠くの丘
    drawHill(c, cam * 0.1, 372, 22, "#1a3260");
    drawHill(c, cam * 0.25, 404, 16, "#24437a");
  }
  function drawGround(c) {
    const g = c.createLinearGradient(0, GROUND, 0, H);
    g.addColorStop(0, "#f4f8ff"); g.addColorStop(1, "#c9d8ee");
    c.fillStyle = g; c.fillRect(0, GROUND, W, H - GROUND);
  }

  function drawTree(c, x, h) {
    c.fillStyle = "#5a3d2b"; c.fillRect(x - 3, GROUND - 10, 6, 12);
    let top = GROUND;
    for (let i = 0; i < 3; i++) {
      const yb = GROUND - 8 - i * h * 0.27, hw = h * 0.34 * (1 - i * 0.22), ht = h * 0.42;
      c.fillStyle = i % 2 ? "#237a54" : "#1c6a48";
      c.beginPath(); c.moveTo(x - hw, yb); c.lineTo(x, yb - ht); c.lineTo(x + hw, yb); c.closePath(); c.fill();
      top = yb - ht;
    }
    c.fillStyle = "#f4f8ff"; c.beginPath(); c.moveTo(x - 5, top + 10); c.lineTo(x, top); c.lineTo(x + 5, top + 10); c.closePath(); c.fill();
  }

  function drawBlock(c, it, sx) {
    const top = GROUND - it.h;
    c.fillStyle = "#3a4c72"; c.fillRect(sx, top, it.w, it.h + 4);
    // 窓（明かりのつき方は建物ごとに固定）
    const gapX = (it.w - 18 - 12) / 2;
    for (let r = 0, y = top + 14; y < GROUND - 18; r++, y += 20) {
      for (let col = 0; col < 3; col++) {
        const lit = frac(Math.sin(it.seed * 1000 + r * 12.9898 + col * 78.233) * 43758.5453) > 0.62;
        c.fillStyle = lit ? "#f3d57c" : "#22304f";
        c.fillRect(sx + 9 + col * gapX, y, 12, 11);
      }
    }
    // 屋上の雪とアンテナ
    c.fillStyle = "#f4f8ff"; rr(c, sx - 2, top - 4, it.w + 4, 7, 3); c.fill();
    c.strokeStyle = "#9fb0cf"; c.lineWidth = 1.5;
    const ax = sx + it.w * 0.7;
    c.beginPath(); c.moveTo(ax, top - 4); c.lineTo(ax, top - 22); c.moveTo(ax - 5, top - 17); c.lineTo(ax + 5, top - 17); c.stroke();
  }

  function drawHouse(c, it, sx, t) {
    const by = GROUND - it.bodyH, mid = sx + it.w / 2, cx = sx + it.cx, ow = it.open + RIM;
    const ryc = roofY(it, sx, cx);
    // えんとつ（下のほうは屋根にかくれる）
    c.fillStyle = "#8a4334"; c.fillRect(cx - ow, it.ct + 5, ow * 2, ryc - it.ct + 8);
    c.strokeStyle = "#6f3327"; c.lineWidth = 1;
    for (let y = it.ct + 12; y < ryc; y += 7) { c.beginPath(); c.moveTo(cx - ow, y); c.lineTo(cx + ow, y); c.stroke(); }
    c.fillStyle = "#cfc5b8"; rr(c, cx - ow - 3, it.ct - 1, ow * 2 + 6, 8, 3); c.fill();
    c.fillStyle = it.done ? "#ffd76a" : "#120c0c"; c.fillRect(cx - it.open, it.ct - 1, it.open * 2, 5);   // 口
    c.fillStyle = "#fff";
    for (const ex of [cx - ow - 1, cx + ow + 1]) { c.beginPath(); c.arc(ex, it.ct - 1, 3.4, Math.PI, 0); c.fill(); }
    // かべ
    c.fillStyle = it.color; c.fillRect(sx, by, it.w, it.bodyH + 4);
    c.fillStyle = "#00000022"; c.fillRect(sx, by, it.w, 7);
    // 屋根と、つもった雪
    c.fillStyle = "#4b3b47";
    c.beginPath(); c.moveTo(sx - 8, by); c.lineTo(mid, by - it.roofH); c.lineTo(sx + it.w + 8, by); c.closePath(); c.fill();
    c.strokeStyle = "#f4f8ff"; c.lineWidth = 7; c.lineJoin = "round"; c.lineCap = "round";
    c.beginPath(); c.moveTo(sx - 6, by - 2); c.lineTo(mid, by - it.roofH); c.lineTo(sx + it.w + 6, by - 2); c.stroke();
    // 窓（届くと明かりがつく）
    const rows = it.bodyH > 118 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      for (const fx of [0.24, 0.76]) {
        const wx = sx + it.w * fx - 10, wy = by + 16 + r * 44;
        c.save();
        if (it.done) { c.shadowColor = "#ffd76a"; c.shadowBlur = 12; }
        c.fillStyle = it.done ? "#ffdf85" : "#1b2a4a"; c.fillRect(wx, wy, 20, 22);
        c.restore();
        c.strokeStyle = "#ffffffb0"; c.lineWidth = 1.5; c.strokeRect(wx, wy, 20, 22);
        c.beginPath(); c.moveTo(wx + 10, wy); c.lineTo(wx + 10, wy + 22); c.moveTo(wx, wy + 11); c.lineTo(wx + 20, wy + 11); c.stroke();
      }
    }
    // ドア
    c.fillStyle = "#5c3a2a"; rr(c, mid - 9, GROUND - 30, 18, 32, [8, 8, 0, 0]); c.fill();
    c.fillStyle = "#f0c14b"; c.beginPath(); c.arc(mid + 5, GROUND - 14, 1.5, 0, TAU); c.fill();
    // 軒先のかざり電球（届いた家だけ）
    if (it.done) {
      for (const side of [-1, 1]) {
        for (let i = 1; i <= 5; i++) {
          const k = i / 6;
          const lx = lerp(mid + side * (it.w / 2 + 6), mid, k), ly = lerp(by + 5, by - it.roofH + 9, k);
          c.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6 + i * 1.7 + side);
          c.fillStyle = LIGHTS[(i + (side > 0 ? 2 : 0)) % LIGHTS.length];
          c.beginPath(); c.arc(lx, ly, 2.6, 0, TAU); c.fill();
        }
      }
      c.globalAlpha = 1;
    }
  }

  function drawDeer(c, x, y, t, lead) {
    c.lineCap = "round";
    c.strokeStyle = "#6e4429"; c.lineWidth = 3;
    for (const [lx, ph] of [[-9, 0], [-5, Math.PI], [7, Math.PI], [11, 0]]) {
      c.beginPath(); c.moveTo(x + lx, y + 5); c.lineTo(x + lx + Math.sin(t * 14 + ph) * 6, y + 16); c.stroke();
    }
    c.fillStyle = "#8f5c3a"; c.beginPath(); c.ellipse(x, y, 15, 8, 0, 0, TAU); c.fill();
    c.strokeStyle = "#8f5c3a"; c.lineWidth = 6; c.beginPath(); c.moveTo(x + 11, y - 3); c.lineTo(x + 17, y - 12); c.stroke();
    c.beginPath(); c.ellipse(x + 20, y - 13, 7, 5, 0.2, 0, TAU); c.fill();
    c.strokeStyle = "#d9b98a"; c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(x + 17, y - 17); c.lineTo(x + 13, y - 26); c.moveTo(x + 15, y - 22); c.lineTo(x + 10, y - 23);
    c.moveTo(x + 19, y - 18); c.lineTo(x + 20, y - 27); c.moveTo(x + 20, y - 23); c.lineTo(x + 24, y - 25);
    c.stroke();
    c.fillStyle = "#f4ead8"; c.beginPath(); c.arc(x - 15, y - 3, 3, 0, TAU); c.fill();
    c.fillStyle = "#1b1210"; c.beginPath(); c.arc(x + 21, y - 14, 1, 0, TAU); c.fill();
    if (lead) { c.save(); c.shadowColor = "#ff3b3b"; c.shadowBlur = 8; c.fillStyle = "#ff3b3b"; c.beginPath(); c.arc(x + 27, y - 12, 3, 0, TAU); c.fill(); c.restore(); }
    else { c.fillStyle = "#3a241a"; c.beginPath(); c.arc(x + 27, y - 12, 2, 0, TAU); c.fill(); }
  }

  // そり。プレゼントは x の真下に落ちる
  function drawSleigh(c, x, y, t, throwing) {
    for (let i = 1; i >= 0; i--) drawDeer(c, x + 66 + i * 40, y + 2 + Math.sin(t * 9 + i * 1.6) * 2, t + i * 0.2, i === 1);
    // たづな
    c.strokeStyle = "#e9c46a"; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x + 24, y - 8); c.lineTo(x + 56, y - 2); c.lineTo(x + 96, y - 2); c.stroke();
    // プレゼントの袋
    c.fillStyle = "#b98b5e"; c.beginPath(); c.arc(x - 24, y - 15, 13, 0, TAU); c.fill();
    c.fillStyle = "#8a6540"; c.fillRect(x - 29, y - 31, 9, 5);
    // サンタ
    c.fillStyle = "#d21f3c"; c.beginPath(); c.arc(x - 2, y - 12, 11, 0, TAU); c.fill();
    c.fillStyle = "#f5c9a6"; c.beginPath(); c.arc(x + 1, y - 27, 7, 0, TAU); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(x + 3, y - 23, 6.5, -0.25, Math.PI * 0.95); c.fill();
    c.fillStyle = "#d21f3c"; c.beginPath(); c.moveTo(x - 6, y - 31); c.lineTo(x + 8, y - 31); c.lineTo(x - 11, y - 45); c.closePath(); c.fill();
    c.fillStyle = "#fff"; rr(c, x - 7, y - 34, 16, 4.5, 2); c.fill();
    c.beginPath(); c.arc(x - 11, y - 45, 3.2, 0, TAU); c.fill();
    c.fillStyle = "#1b1210"; c.beginPath(); c.arc(x + 5, y - 28, 1, 0, TAU); c.fill();
    // そりの本体
    c.fillStyle = "#b3122b";
    c.beginPath();
    c.moveTo(x - 36, y - 8); c.lineTo(x + 18, y - 8); c.quadraticCurveTo(x + 30, y - 8, x + 30, y - 20);
    c.quadraticCurveTo(x + 37, y - 6, x + 28, y + 8); c.lineTo(x - 30, y + 8); c.quadraticCurveTo(x - 41, y + 6, x - 36, y - 8);
    c.fill();
    c.strokeStyle = "#f0c14b"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x - 34, y - 5); c.lineTo(x + 20, y - 5); c.stroke();
    c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(x - 32, y + 15); c.lineTo(x + 26, y + 15); c.quadraticCurveTo(x + 38, y + 15, x + 36, y + 5);
    c.moveTo(x - 20, y + 8); c.lineTo(x - 20, y + 15); c.moveTo(x + 14, y + 8); c.lineTo(x + 14, y + 15); c.stroke();
    // うで（落とすときは下にのばす）
    const hx = throwing ? x : x + 9, hy = throwing ? y + 13 : y - 3;
    c.strokeStyle = "#d21f3c"; c.lineWidth = 5; c.lineCap = "round";
    c.beginPath(); c.moveTo(x + 3, y - 14); c.lineTo(hx, hy); c.stroke();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(hx, hy, 3.4, 0, TAU); c.fill();
  }

  function drawPresent(c, x, y, rot, kind, alpha) {
    const [box, rib] = GIFTS[kind];
    c.save(); c.translate(x, y); c.rotate(rot); c.globalAlpha = alpha;
    c.fillStyle = box; rr(c, -PS, -PS, PS * 2, PS * 2, 3); c.fill();
    c.fillStyle = rib; c.fillRect(-2, -PS, 4, PS * 2); c.fillRect(-PS, -2, PS * 2, 4);
    c.beginPath(); c.arc(-3, -PS - 1, 3, 0, TAU); c.fill();
    c.beginPath(); c.arc(3, -PS - 1, 3, 0, TAU); c.fill();
    c.restore();
  }

  function label(c, text, x, y, size, color, alpha) {
    c.save();
    c.globalAlpha = alpha;
    c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`;
    c.textAlign = "center"; c.textBaseline = "middle";
    c.lineJoin = "round"; c.lineWidth = 4; c.strokeStyle = "#0b1730";
    const half = c.measureText(text).width / 2 + 6;
    x = clamp(x, half, W - half);
    c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
    c.restore();
  }

  function render() {
    const c = ctx, t = state.t;
    drawSky(c, t, state.cam);
    // 町
    for (const it of state.items) {
      const sx = it.x - state.cam;
      if (sx > W + 30 || sx + it.w < -70) continue;
      if (it.kind === "tree") drawTree(c, sx, it.h);
      else if (it.kind === "block") drawBlock(c, it, sx);
      else drawHouse(c, it, sx, t);
    }
    drawGround(c);
    // えんとつに入っていくプレゼント（口より上だけ見える）
    for (const p of state.presents) {
      if (p.st !== "in") continue;
      c.save(); c.beginPath(); c.rect(0, 0, W, p.item.ct + 1); c.clip();
      drawPresent(c, p.x, p.y, p.rot, p.kind, 1);
      c.restore();
    }
    // 落ちる場所の目安
    c.save();
    c.strokeStyle = "#ffffff"; c.globalAlpha = 0.16; c.lineWidth = 2; c.setLineDash([3, 9]);
    c.beginPath(); c.moveTo(SANTA_X, DROP_Y + 14); c.lineTo(SANTA_X, GROUND); c.stroke();
    c.restore();

    drawSleigh(c, SANTA_X, SANTA_Y + bob(), t, state.throwT > 0);
    for (const p of state.presents) {
      if (p.st === "in") continue;
      drawPresent(c, p.x, p.y, p.rot, p.kind, p.st === "bounce" ? clamp(1 - p.t / 0.7, 0, 1) : 1);
    }
    // きらきら・雪けむり
    for (const q of state.parts) {
      c.globalAlpha = clamp(1 - q.t / q.life, 0, 1); c.fillStyle = q.color;
      c.beginPath(); c.arc(q.wx - state.cam, q.y, q.r, 0, TAU); c.fill();
    }
    c.globalAlpha = 0.85; c.fillStyle = "#fff";
    for (const s of flakes) { c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
    for (const f of state.floats) label(c, f.text, f.wx - state.cam, f.y - f.t * 34, f.size, f.color, clamp(1.6 - f.t * 1.7, 0, 1));

    // 最初の案内
    if (state.phase === "play" && !state.dropped) {
      const a = 0.6 + 0.4 * Math.sin(t * 5);
      label(c, "タップで プレゼントを落とす", W / 2, 168, 17, "#ffffff", a);
      label(c, "えんとつが真下に来る、少し手前で", W / 2, 194, 12, "#b9c6e0", 1);
    }
    if (state.phase === "ending") {
      c.fillStyle = `rgba(8, 20, 48, ${clamp(state.endT * 1.6, 0, 0.55)})`; c.fillRect(0, 0, W, H);
      label(c, state.endMsg, W / 2, H / 2 - 16, 26, "#ffd76a", clamp(state.endT * 3, 0, 1));
      label(c, `${state.delivered} / ${HOUSES} 軒`, W / 2, H / 2 + 22, 20, "#ffffff", clamp(state.endT * 3 - 0.6, 0, 1));
    }
  }

  function frame(now) {
    if (state.phase !== "play" && state.phase !== "ending") return;
    const dt = state.last ? Math.min((now - state.last) / 1000, 1 / 30) : 0;
    state.last = now;
    update(dt);
    if (state.phase === "play" || state.phase === "ending") {
      render();
      state.raf = requestAnimationFrame(frame);
    }
  }

  // スタート画面の絵
  function drawStartArt() {
    const cv = $("start-art");
    const AW = 300, AH = 190, k = AW / W;
    setupCanvas(cv, AW, AH);
    const c = cv.getContext("2d");
    const g = c.createLinearGradient(0, 0, 0, AH);
    g.addColorStop(0, "#0b1a3a"); g.addColorStop(1, "#3a5e96");
    c.fillStyle = g; c.fillRect(0, 0, AW, AH);
    c.fillStyle = "#fff";
    for (let i = 0; i < 22; i++) { c.globalAlpha = 0.4 + 0.5 * frac(Math.sin(i * 91.7) * 999); c.beginPath(); c.arc(frac(Math.sin(i * 12.9) * 4375) * AW, frac(Math.sin(i * 78.2) * 9631) * 90, 1, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
    c.save();
    c.scale(k, k);
    c.translate(0, AH / k - 22 - GROUND);      // 地面を絵の下のほうに合わせる
    const top = GROUND - (AH / k - 22);
    const a = { kind: "house", w: 112, bodyH: 62, roofH: 40, cx: 40, open: 17, color: WALLS[0], done: false };
    a.ct = roofY(a, 0, a.cx) - CHIM_H;
    const b = { kind: "house", w: 104, bodyH: 78, roofH: 38, cx: 70, open: 16, color: WALLS[2], done: true };
    b.ct = roofY(b, 0, b.cx) - CHIM_H;
    drawTree(c, 300, 60);
    drawHouse(c, b, -46, 0.4);
    drawHouse(c, a, 110, 0);
    drawGround(c);
    drawSleigh(c, 150, top + 52, 0.1, true);
    drawPresent(c, 150, a.ct - 22, 0.25, 0, 1);
    c.restore();
  }

  // ---------- 保存・画面 ----------
  function setupCanvas(cv, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function loadBest() {
    try { const v = localStorage.getItem(BEST_KEY); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play", "result"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    window.scrollTo(0, 0);
  }

  // ---------- 入力 ----------
  board.addEventListener("pointerdown", (e) => { e.preventDefault(); drop(); });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state.phase === "play" || state.phase === "ending") {
      if (e.key === " " || e.code === "Space") { e.preventDefault(); if (!e.repeat) drop(); }
      return;
    }
    const el = document.activeElement;
    if (el && (el.tagName === "A" || el.tagName === "BUTTON")) return;   // ボタンやリンクの Enter はそのまま
    if (e.key === "Enter" && !e.repeat) { e.preventDefault(); startGame(); }
  });
  // 画面を切りかえて戻ったとき、時間が飛ばないようにする
  document.addEventListener("visibilitychange", () => { state.last = 0; });

  function init() {
    setupCanvas(board, W, H);
    drawStartArt();
    const best = loadBest();
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = best.toLocaleString("ja-JP"); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(state.shareText); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = state.shareText; }
    });
    showScreen("start");
  }
  init();
})();
