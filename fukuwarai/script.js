/* ===================================================
   福笑い - ゲームロジック
   お手本の顔を数秒見せてから手ぬぐいで目かくしし、6つのパーツを
   見えないままタップで置いてもらう。めくって、お手本との距離で採点する。
   顔の中の座標は「顔の半幅 R を 1」とした単位で持つ（PARTS の x, y）。
=================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const BEST_KEY = "fukuwarai-best";
  const W = 340, H = 400;     // 盤面の論理サイズ（px）
  const SHOW_MS = 3500;       // お手本を見せる時間
  const COVER_MS = 380;       // 手ぬぐいをかける時間
  const REVEAL_MS = 800;      // めくる時間
  const FULL_MISS = 0.9;      // 顔の半幅のこの倍だけずれると0点

  // ---------- パーツの絵（顔の半幅=1 の単位で描く） ----------
  function drawBrow(c) {
    c.fillStyle = "#3a2c25";
    c.beginPath(); c.ellipse(0, 0, 0.115, 0.07, 0, 0, Math.PI * 2); c.fill();
  }
  function drawEye(c) {
    c.strokeStyle = "#2b211b"; c.lineWidth = 0.055; c.lineCap = "round";
    c.beginPath(); c.moveTo(-0.18, 0.05); c.quadraticCurveTo(0, -0.13, 0.18, 0.05); c.stroke();
  }
  function drawNose(c) {
    c.strokeStyle = "#c58a64"; c.lineWidth = 0.05; c.lineCap = "round";
    c.beginPath(); c.moveTo(-0.08, -0.02); c.quadraticCurveTo(0, 0.12, 0.08, -0.02); c.stroke();
  }
  function drawMouth(c) {
    c.fillStyle = "#d8352a";
    c.beginPath();
    c.moveTo(-0.13, 0);
    c.quadraticCurveTo(-0.07, -0.1, 0, -0.035);
    c.quadraticCurveTo(0.07, -0.1, 0.13, 0);
    c.quadraticCurveTo(0, 0.15, -0.13, 0);
    c.fill();
  }

  const PARTS = [
    { id: "browL", name: "むかって左の<b>まゆ</b>", short: "左まゆ", x: -0.36, y: -0.5, draw: drawBrow },
    { id: "browR", name: "むかって右の<b>まゆ</b>", short: "右まゆ", x: 0.36, y: -0.5, draw: drawBrow },
    { id: "eyeL", name: "むかって左の<b>目</b>", short: "左目", x: -0.38, y: -0.14, draw: drawEye },
    { id: "eyeR", name: "むかって右の<b>目</b>", short: "右目", x: 0.38, y: -0.14, draw: drawEye },
    { id: "nose", name: "<b>はな</b>", short: "はな", x: 0, y: 0.16, draw: drawNose },
    { id: "mouth", name: "<b>くち</b>", short: "くち", x: 0, y: 0.52, draw: drawMouth },
  ];

  const RANKS = [
    { min: 93, name: "心眼の持ち主", comment: "目かくしの意味がない。見えてますよね？" },
    { min: 84, name: "べっぴんさん", comment: "ほぼお手本どおり。福笑いとしては優等生すぎる。" },
    { min: 70, name: "愛嬌のある顔", comment: "ちょっとずれているくらいが、いちばん福を呼ぶ。" },
    { min: 50, name: "前衛芸術", comment: "美術館なら評価される。お正月の居間では笑われる。" },
    { min: -1, name: "福は来た、顔は来てない", comment: "大笑いできたなら、福笑いとしては大成功。" },
  ];

  const board = $("board");
  const ctx = board.getContext("2d");

  const state = {
    phase: "start",   // start | show | cover | blind | reveal | result
    face: null,       // { cx, cy, R, tilt }
    order: [],        // 置く順番（PARTS の番号）
    placed: [],       // { part, x, y, score }
    cloth: 0,         // 手ぬぐいの濃さ 0〜1
    ghost: false,     // お手本を重ねて見せるか
    ripples: [],      // { x, y, at }
    t0: 0,
    raf: 0,
    timers: [],
    score: 0,
  };
  const later = (fn, ms) => state.timers.push(setTimeout(fn, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);

  function setupCanvas(cv, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- 顔の絵 ----------
  function drawFaceBase(c) {
    // うしろ髪
    c.fillStyle = "#2b211b";
    c.beginPath(); c.ellipse(0, -0.24, 1.09, 1.06, 0, 0, Math.PI * 2); c.fill();
    // 顔（下ぶくれ）
    c.fillStyle = "#fffaf0"; c.strokeStyle = "#e2d3bd"; c.lineWidth = 0.02;
    c.beginPath();
    c.moveTo(0, -0.95);
    c.bezierCurveTo(0.7, -0.95, 0.95, -0.4, 1.0, 0.15);
    c.bezierCurveTo(1.05, 0.75, 0.55, 1.12, 0, 1.12);
    c.bezierCurveTo(-0.55, 1.12, -1.05, 0.75, -1.0, 0.15);
    c.bezierCurveTo(-0.95, -0.4, -0.7, -0.95, 0, -0.95);
    c.fill(); c.stroke();
    // 前髪
    c.fillStyle = "#2b211b";
    c.beginPath();
    c.moveTo(-0.88, -0.48);
    c.bezierCurveTo(-0.62, -1.06, 0.62, -1.06, 0.88, -0.48);
    c.quadraticCurveTo(0.46, -0.84, 0, -0.68);
    c.quadraticCurveTo(-0.46, -0.84, -0.88, -0.48);
    c.fill();
    // ほお紅
    c.fillStyle = "rgba(247, 168, 180, 0.6)";
    for (const sx of [-1, 1]) { c.beginPath(); c.arc(0.62 * sx, 0.4, 0.2, 0, Math.PI * 2); c.fill(); }
  }

  // 顔の中の座標 → 盤面の座標
  function toBoard(f, x, y) {
    const cs = Math.cos(f.tilt), sn = Math.sin(f.tilt);
    return { x: f.cx + (x * cs - y * sn) * f.R, y: f.cy + (x * sn + y * cs) * f.R };
  }

  function drawPartAt(c, f, part, bx, by, alpha) {
    c.save();
    c.globalAlpha = alpha;
    c.translate(bx, by); c.rotate(f.tilt); c.scale(f.R, f.R);
    part.draw(c);
    c.restore();
  }

  // 盤面ひとそろいを描く。mode: "target"=お手本 / "placed"=置いた結果
  function drawBoard(c, f, mode, placed, ghost, cloth) {
    c.fillStyle = "#fffdf7";
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(f.cx, f.cy); c.rotate(f.tilt); c.scale(f.R, f.R);
    drawFaceBase(c);
    c.restore();
    if (mode === "target" || ghost) {
      for (const p of PARTS) { const b = toBoard(f, p.x, p.y); drawPartAt(c, f, p, b.x, b.y, mode === "target" ? 1 : 0.25); }
    }
    if (mode === "placed") for (const q of placed) drawPartAt(c, f, q.part, q.x, q.y, 1);
    if (cloth > 0) drawCloth(c, cloth);
  }

  // 豆絞りの手ぬぐい
  function drawCloth(c, alpha) {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = "#1f3a5f";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#f4f1ea";
    for (let y = 14, row = 0; y < H; y += 22, row++) {
      for (let x = row % 2 ? 22 : 11; x < W; x += 22) { c.beginPath(); c.arc(x, y, 3.2, 0, Math.PI * 2); c.fill(); }
    }
    c.restore();
  }

  function render() {
    const f = state.face;
    const mode = state.phase === "show" || state.phase === "cover" ? "target" : "placed";
    drawBoard(ctx, f, mode, state.placed, state.ghost, state.cloth);
    // タップした場所に一瞬だけ波紋（置いたものは見えない）
    const now = performance.now();
    state.ripples = state.ripples.filter((r) => now - r.at < 380);
    for (const r of state.ripples) {
      const k = (now - r.at) / 380;
      ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(r.x, r.y, 6 + 26 * k, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function loop() {
    const now = performance.now();
    const el = now - state.t0;
    if (state.phase === "show") {
      $("timebar-fill").style.transform = `scaleX(${clamp(1 - el / SHOW_MS, 0, 1)})`;
      if (el >= SHOW_MS) { state.phase = "cover"; state.t0 = now; }
    } else if (state.phase === "cover") {
      state.cloth = clamp(el / COVER_MS, 0, 1);
      if (el >= COVER_MS) { state.cloth = 1; state.phase = "blind"; board.classList.add("blind"); askNext(); }
    } else if (state.phase === "reveal") {
      state.cloth = clamp(1 - el / REVEAL_MS, 0, 1);
      if (el >= REVEAL_MS) { state.cloth = 0; render(); showResult(); return; }
    }
    render();
    state.raf = requestAnimationFrame(loop);
  }

  // ---------- 進行 ----------
  function startGame() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    cancelAnimationFrame(state.raf);
    // 顔の場所・大きさ・かたむきは毎回変える
    state.face = { cx: W / 2 + rnd(-24, 24), cy: H / 2 + 12 + rnd(-20, 20), R: rnd(92, 106), tilt: rnd(-0.2, 0.2) };
    state.order = PARTS.map((_, i) => i).sort(() => Math.random() - 0.5);
    state.placed = [];
    state.ripples = [];
    state.cloth = 0;
    state.ghost = false;
    board.classList.remove("blind");
    $("result").classList.add("hidden");
    $("part-icon").classList.add("hidden");
    $("prompt-text").textContent = "よく見て、おぼえて";
    $("prompt-sub").textContent = "お手本（このあと目かくし）";
    $("prompt-count").textContent = "";
    $("timebar-fill").style.transform = "scaleX(1)";
    $("btn-ghost").classList.remove("on");
    showScreen("play");
    state.phase = "show";
    state.t0 = performance.now();
    loop();
  }

  function askNext() {
    const i = state.placed.length;
    const part = PARTS[state.order[i]];
    $("prompt-text").innerHTML = `${part.name} を置く`;
    $("prompt-sub").textContent = "ここだと思う場所をタップ";
    $("prompt-count").textContent = `${i + 1}/${PARTS.length}`;
    $("timebar-fill").style.transform = `scaleX(${1 - i / PARTS.length})`;
    // 置くパーツの形を小さく見せる
    const ic = $("part-icon");
    ic.classList.remove("hidden");
    const c = ic.getContext("2d");
    c.clearRect(0, 0, 52, 52);
    c.save(); c.translate(26, 26); c.scale(96, 96); part.draw(c); c.restore();
  }

  function place(x, y) {
    if (state.phase !== "blind") return;
    const part = PARTS[state.order[state.placed.length]];
    const t = toBoard(state.face, part.x, part.y);
    const d = Math.hypot(x - t.x, y - t.y) / state.face.R;
    const score = Math.round(100 * clamp(1 - d / FULL_MISS, 0, 1));
    state.placed.push({ part, x, y, score });
    state.ripples.push({ x, y, at: performance.now() });
    if (state.placed.length < PARTS.length) { askNext(); return; }
    // ぜんぶ置いたら、ひと呼吸おいてめくる
    state.phase = "wait";
    board.classList.remove("blind");
    $("part-icon").classList.add("hidden");
    $("prompt-text").textContent = "せーのっ…";
    $("prompt-sub").textContent = "めくります";
    $("prompt-count").textContent = "";
    $("timebar-fill").style.transform = "scaleX(0)";
    later(() => { state.phase = "reveal"; state.t0 = performance.now(); }, 700);
  }

  // ---------- 結果 ----------
  function showResult() {
    state.phase = "result";
    const s = Math.round(state.placed.reduce((a, q) => a + q.score, 0) / PARTS.length);
    state.score = s;
    const rank = RANKS.find((r) => s >= r.min);
    state.rank = rank;
    const best = loadBest();
    const isNew = best === null || s > best;
    if (isNew) saveBest(s);
    $("prompt-text").innerHTML = `<b>${s}点</b>　${rank.name}`;
    $("prompt-sub").textContent = "できあがり（くわしい結果は下に）";
    $("result-score").textContent = String(s);
    $("result-rank").textContent = rank.name;
    $("result-best").innerHTML = isNew ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！' : `自己ベスト ${best} 点`;
    $("result-comment").textContent = rank.comment;
    // パーツごとの点数（顔の並び順で見せる）
    $("chips").innerHTML = PARTS.map((p) => {
      const q = state.placed.find((v) => v.part === p);
      return `<div class="chip${q.score < 50 ? " low" : ""}">${p.short}<b>${q.score}</b></div>`;
    }).join("");
    const url = `${location.origin}${location.pathname}`;
    const text = `福笑い 🎍 ${s}点【${rank.name}】\n目かくしで顔を作ったら、こうなった。\n#Ludom`;
    state.shareText = text + "\n" + url;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    // できた顔を見せたいので、結果までは自動でスクロールしない
    $("result").classList.remove("hidden");
  }

  // シェア用の画像（盤面＋点数）を作る
  function buildShareCanvas() {
    const S = 2, PAD = 20, HEAD = 64, FOOT = 114;
    const cv = document.createElement("canvas");
    cv.width = (W + PAD * 2) * S;
    cv.height = (H + HEAD + FOOT) * S;
    const c = cv.getContext("2d");
    c.scale(S, S);
    const cw = W + PAD * 2, ch = H + HEAD + FOOT;
    c.fillStyle = "#fbf4e8"; c.fillRect(0, 0, cw, ch);
    c.textAlign = "center";
    c.fillStyle = "#c8102e";
    c.font = '900 30px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
    c.fillText("福笑い", cw / 2, 44);
    // 盤面（角丸で切り抜く）
    c.save();
    c.translate(PAD, HEAD);
    c.beginPath(); c.roundRect ? c.roundRect(0, 0, W, H, 20) : c.rect(0, 0, W, H); c.clip();
    drawBoard(c, state.face, "placed", state.placed, false, 0);
    c.restore();
    c.strokeStyle = "#d9c7a8"; c.lineWidth = 3;
    c.beginPath(); c.roundRect ? c.roundRect(PAD, HEAD, W, H, 20) : c.rect(PAD, HEAD, W, H); c.stroke();
    c.fillStyle = "#2b211b";
    c.font = '900 30px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
    c.fillText(`${state.score}点`, cw / 2, HEAD + H + 42);
    c.font = '900 20px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
    c.fillText(state.rank.name, cw / 2, HEAD + H + 72);
    c.fillStyle = "#7d6f61";
    c.font = '700 13px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
    c.fillText("目かくしで顔を作る、お正月の福笑い｜Ludom", cw / 2, HEAD + H + 98);
    return cv;
  }

  function saveImage() {
    const cv = buildShareCanvas();
    cv.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], "fukuwarai.png", { type: "image/png" });
      // スマホは共有シート、だめならダウンロード
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text: state.shareText });
          return;
        }
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "fukuwarai.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      $("share-note").textContent = "画像を保存しました";
    }, "image/png");
  }

  function loadBest() {
    try { const v = localStorage.getItem(BEST_KEY); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    if (name === "start") state.phase = "start";
    window.scrollTo(0, 0);
  }

  // ---------- 入力 ----------
  board.addEventListener("pointerdown", (e) => {
    if (state.phase !== "blind") return;
    e.preventDefault();
    const r = board.getBoundingClientRect();
    place(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H);
  });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if ((state.phase === "start" || state.phase === "result") && e.key === "Enter") { e.preventDefault(); startGame(); }
  });

  function init() {
    setupCanvas(board, W, H);
    setupCanvas($("part-icon"), 52, 52);
    // スタート画面の見本の顔
    const sf = $("start-face");
    setupCanvas(sf, 132, 132);
    const c = sf.getContext("2d");
    const f = { cx: 66, cy: 72, R: 50, tilt: -0.08 };
    c.save(); c.translate(f.cx, f.cy); c.rotate(f.tilt); c.scale(f.R, f.R); drawFaceBase(c); c.restore();
    for (const p of PARTS) { const b = toBoard(f, p.x, p.y); drawPartAt(c, f, p, b.x, b.y, 1); }

    const best = loadBest();
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = String(best); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-image").addEventListener("click", saveImage);
    $("btn-ghost").addEventListener("click", () => {
      state.ghost = !state.ghost;
      $("btn-ghost").classList.toggle("on", state.ghost);
      render();
    });
    $("btn-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(state.shareText); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = state.shareText; }
    });
    showScreen("start");
  }
  init();
})();
