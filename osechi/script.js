/* ===================================================
   おせち詰め - ゲームロジック
   重箱（n×n）をランダムに料理の形へ切り分けて問題を作るので、必ず詰められる。
   料理はトレーでタップすると90度回転、ドラッグで重箱に詰める。
   一の重(4×4)・二の重(5×5)・三の重(6×6)を詰め終わるまでのタイムを競う。
   マスは [行, 列] で持ち、盤面の占有は occ[行 * n + 列] = ピース番号（空きは -1）。
=================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const BEST_KEY = "osechi-best";
  const MAX_SPAN = 4;       // 1つの料理の縦・横の最大マス数
  const DRAG_START = 8;     // これ以上動いたらドラッグ、未満ならタップ（px）

  const STAGES = [
    { name: "一の重", n: 4, min: 3, max: 5, count: [4, 5], tray: 28 },
    { name: "二の重", n: 5, min: 3, max: 5, count: [6, 7], tray: 24 },
    { name: "三の重", n: 6, min: 4, max: 5, count: [8, 8], tray: 20 },
  ];

  const DISHES = [
    { id: "kuromame", name: "黒豆", wish: "まめに暮らせますように" },
    { id: "datemaki", name: "伊達巻", wish: "学びが実りますように" },
    { id: "kamaboko", name: "かまぼこ", wish: "紅白で、めでたい一年に" },
    { id: "kinton", name: "栗きんとん", wish: "お金に困りませんように" },
    { id: "ebi", name: "えび", wish: "腰が曲がるまで長生きを" },
    { id: "kazunoko", name: "数の子", wish: "子孫が栄えますように" },
    { id: "kobumaki", name: "昆布巻", wish: "よろこぶことが多い一年に" },
    { id: "renkon", name: "れんこん", wish: "先の見通しがききますように" },
    { id: "tazukuri", name: "田作り", wish: "豊作でありますように" },
    { id: "namasu", name: "紅白なます", wish: "おだやかな一年に" },
  ];

  const RANKS = [
    { max: 50, name: "料亭の板長", comment: "箸に迷いがない。そのまま店を出せる。" },
    { max: 80, name: "詰めの名人", comment: "すき間を見る目がある。年末に呼ばれる人。" },
    { max: 130, name: "手際のいい人", comment: "大みそかの夕方には、ちゃんと詰め終わる。" },
    { max: 210, name: "年越しギリギリ", comment: "除夜の鐘を聞きながら、最後の一品を押し込んだ。" },
    { max: Infinity, name: "元日の昼に完成", comment: "間に合わなくても、おせちはおいしい。" },
  ];

  const state = {
    phase: "start",   // start | play | clear | result
    stage: 0,
    n: 4,
    U: 60,            // 重箱の1マスの大きさ（px）
    trayU: 28,        // トレーでの1マスの大きさ（px）
    pieces: [],       // { k, cells, dish, el, slot, w, h, placed: null | {r, c} }
    occ: [],
    bg: [],           // 重箱のマスの要素（ドラッグ中のヒント表示に使う）
    elapsed: 0,       // 詰めている時間の合計（ms）。段の切り替え中は進めない
    lastTs: 0,
    stageStart: 0,
    stageTimes: [],
    snapshots: [],    // 詰め終えた重箱 { n, grid: 料理idの配列 }
    raf: 0,
    timers: [],
  };
  let drag = null;

  const later = (fn, ms) => state.timers.push(setTimeout(fn, ms));
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function fmt(ms) {
    const t = Math.floor(ms / 100);
    return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, "0")}.${t % 10}`;
  }

  // ---------- 問題づくり ----------
  // 左上から順に空きマスを見つけ、そこからランダムに領域を伸ばして1品にする。
  // 小さすぎる切れ端ができたり品数が合わなかったりしたら、最初からやり直す。
  function generate(st) {
    const n = st.n;
    for (let tries = 0; tries < 20000; tries++) {
      const grid = new Array(n * n).fill(-1);
      const shapes = [];
      let ok = true;
      for (let start = 0; start < n * n && ok; start++) {
        if (grid[start] !== -1) continue;
        const target = randInt(st.min, st.max);
        const cells = [start];
        grid[start] = shapes.length;
        while (cells.length < target) {
          const rs = cells.map((v) => Math.floor(v / n)), cs = cells.map((v) => v % n);
          const r0 = Math.min(...rs), r1 = Math.max(...rs), c0 = Math.min(...cs), c1 = Math.max(...cs);
          const cand = [];
          for (const v of cells) {
            const r = Math.floor(v / n), c = v % n;
            for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const rr = r + dr, cc = c + dc, w = rr * n + cc;
              if (rr < 0 || cc < 0 || rr >= n || cc >= n || grid[w] !== -1 || cand.includes(w)) continue;
              // 細長くなりすぎないようにする
              if (Math.max(r1, rr) - Math.min(r0, rr) >= MAX_SPAN || Math.max(c1, cc) - Math.min(c0, cc) >= MAX_SPAN) continue;
              cand.push(w);
            }
          }
          if (!cand.length) break;
          const pick = cand[Math.floor(Math.random() * cand.length)];
          grid[pick] = shapes.length;
          cells.push(pick);
        }
        if (cells.length < st.min) ok = false;
        else shapes.push(cells.map((v) => [Math.floor(v / n), v % n]));
      }
      if (ok && shapes.length >= st.count[0] && shapes.length <= st.count[1]) return shapes.map(normalize);
    }
    // ここには来ないはずだが、念のため横一列ずつに切った問題を返す
    const rows = [];
    for (let r = 0; r < n; r++) rows.push(Array.from({ length: n }, (_, c) => [0, c]));
    return rows;
  }

  // 左上を [0,0] に寄せる
  function normalize(cells) {
    const r0 = Math.min(...cells.map((v) => v[0])), c0 = Math.min(...cells.map((v) => v[1]));
    return cells.map(([r, c]) => [r - r0, c - c0]);
  }
  // 時計回りに90度回す
  function rotate(cells) {
    const h = Math.max(...cells.map((v) => v[0])) + 1;
    return normalize(cells.map(([r, c]) => [c, h - 1 - r]));
  }

  // ---------- 段の準備 ----------
  function buildStage(i) {
    const st = STAGES[i];
    state.stage = i;
    state.n = st.n;
    state.trayU = st.tray;
    const avail = Math.min($("board-wrap").clientWidth, 380) - 20;
    state.U = Math.min(72, Math.floor(avail / st.n));
    const board = $("board");
    board.innerHTML = "";
    board.classList.remove("done");
    board.style.setProperty("--n", st.n);
    board.style.setProperty("--u", state.U + "px");
    state.bg = [];
    for (let k = 0; k < st.n * st.n; k++) {
      const d = document.createElement("div");
      d.className = "bg";
      board.appendChild(d);
      state.bg.push(d);
    }
    state.occ = new Array(st.n * st.n).fill(-1);
    $("banner").classList.add("hidden");
    $("tray").innerHTML = "";
    const shapes = shuffle(generate(st));
    const dishes = shuffle(DISHES);
    state.pieces = shapes.map((cells, k) => {
      let c = cells;
      for (let t = randInt(0, 3); t > 0; t--) c = rotate(c);
      return makePiece(k, c, dishes[k % dishes.length]);
    });
    state.stageStart = state.elapsed;
    $("stage-name").textContent = st.name;
    updateLeft();
  }

  function makePiece(k, cells, dish) {
    const slot = document.createElement("div");
    slot.className = "slot";
    const el = document.createElement("div");
    el.className = "piece d-" + dish.id;
    slot.appendChild(el);
    $("tray").appendChild(slot);
    const p = { k, cells, dish, el, slot, w: 1, h: 1, placed: null };
    renderPiece(p);
    setUnit(p, state.trayU);
    return p;
  }

  function renderPiece(p) {
    p.h = Math.max(...p.cells.map((v) => v[0])) + 1;
    p.w = Math.max(...p.cells.map((v) => v[1])) + 1;
    for (const e of [p.el, p.slot]) { e.style.setProperty("--w", p.w); e.style.setProperty("--h", p.h); }
    p.slot.style.setProperty("--u", state.trayU + "px");
    p.el.innerHTML = "";
    const has = (r, c) => p.cells.some((v) => v[0] === r && v[1] === c);
    for (const [r, c] of p.cells) {
      const d = document.createElement("div");
      d.className = "cell";
      d.style.setProperty("--r", r);
      d.style.setProperty("--c", c);
      // 外側の角だけ丸める
      const up = !has(r - 1, c), dn = !has(r + 1, c), lf = !has(r, c - 1), rt = !has(r, c + 1);
      const R = (on) => (on ? "26%" : "0");
      d.style.borderRadius = `${R(up && lf)} ${R(up && rt)} ${R(dn && rt)} ${R(dn && lf)}`;
      d.addEventListener("pointerdown", (e) => onDown(e, p));
      p.el.appendChild(d);
    }
  }

  const setUnit = (p, u) => p.el.style.setProperty("--u", u + "px");

  function updateLeft() {
    $("left").textContent = String(state.pieces.filter((p) => !p.placed).length);
  }

  // ---------- 詰める・戻す ----------
  function fits(p, row, col) {
    const n = state.n;
    return p.cells.every(([r, c]) => {
      const rr = row + r, cc = col + c;
      return rr >= 0 && cc >= 0 && rr < n && cc < n && state.occ[rr * n + cc] === -1;
    });
  }

  function lift(p) {
    if (!p.placed) return;
    for (const [r, c] of p.cells) state.occ[(p.placed.r + r) * state.n + p.placed.c + c] = -1;
    p.placed = null;
    p.el.classList.remove("placed");
  }

  function placeAt(p, row, col) {
    for (const [r, c] of p.cells) state.occ[(row + r) * state.n + col + c] = p.k;
    p.placed = { r: row, c: col };
    $("board").appendChild(p.el);
    p.el.classList.remove("dragging");
    p.el.classList.add("placed");
    setUnit(p, state.U);
    p.el.style.left = col * state.U + "px";
    p.el.style.top = row * state.U + "px";
  }

  function toTray(p) {
    lift(p);
    p.slot.appendChild(p.el);
    p.el.classList.remove("dragging", "placed");
    setUnit(p, state.trayU);
    p.el.style.left = "";
    p.el.style.top = "";
  }

  function clearHint() { for (const d of state.bg) d.classList.remove("hint"); }

  // ---------- ドラッグ ----------
  function onDown(e, p) {
    if (state.phase !== "play" || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    // 回転アニメの途中だと大きさを正しく測れないので、先に止める
    p.el.classList.remove("pop");
    const rect = p.el.getBoundingClientRect();
    const cu = rect.width / p.w;
    drag = {
      p, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false,
      fx: (e.clientX - rect.left) / cu, fy: (e.clientY - rect.top) / cu, // つかんだ位置（マス単位）
      touch: e.pointerType === "touch", row: 0, col: 0, ok: false,
    };
  }

  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const p = drag.p;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_START) return;
      drag.moved = true;
      lift(p);
      // DOM の親は変えず、fixed にして指に追従させる（タッチ中に親を変えるとイベントが途切れる端末がある）
      p.el.classList.remove("pop");
      p.el.classList.add("dragging");
      setUnit(p, state.U);
      updateLeft();
    }
    const U = state.U;
    // タッチのときは指に隠れないよう、少し上に持ち上げる
    const left = e.clientX - drag.fx * U;
    const top = e.clientY - drag.fy * U - (drag.touch ? U * 1.1 : 0);
    p.el.style.left = left + "px";
    p.el.style.top = top + "px";
    const br = $("board").getBoundingClientRect();
    drag.col = Math.round((left - br.left) / U);
    drag.row = Math.round((top - br.top) / U);
    drag.ok = fits(p, drag.row, drag.col);
    clearHint();
    if (drag.ok) for (const [r, c] of p.cells) state.bg[(drag.row + r) * state.n + drag.col + c].classList.add("hint");
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag, p = d.p;
    drag = null;
    clearHint();
    if (state.phase !== "play") { toTray(p); return; }
    if (!d.moved) {
      // タップ：詰めてあればトレーに戻す。トレーにあれば回転
      if (p.placed) toTray(p);
      else {
        p.cells = rotate(p.cells);
        renderPiece(p);
        p.el.classList.remove("pop");
        void p.el.offsetWidth;
        p.el.classList.add("pop");
      }
    } else if (d.ok && e.type === "pointerup") {
      placeAt(p, d.row, d.col);
    } else {
      toTray(p);
    }
    updateLeft();
    checkClear();
  }

  // ---------- 進行 ----------
  function startGame() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    cancelAnimationFrame(state.raf);
    drag = null;
    state.elapsed = 0;
    state.stageTimes = [];
    state.snapshots = [];
    showScreen("play");
    buildStage(0);
    $("time").textContent = fmt(0);
    state.phase = "play";
    state.lastTs = performance.now();
    tick();
  }

  function tick() {
    const now = performance.now();
    if (state.phase === "play") {
      state.elapsed += now - state.lastTs;
      $("time").textContent = fmt(state.elapsed);
    }
    state.lastTs = now;
    if (state.phase === "play" || state.phase === "clear") state.raf = requestAnimationFrame(tick);
  }

  function checkClear() {
    if (state.phase !== "play" || state.occ.some((v) => v < 0)) return;
    state.phase = "clear";
    const st = STAGES[state.stage];
    state.stageTimes.push(state.elapsed - state.stageStart);
    state.snapshots.push({ n: st.n, grid: state.occ.map((k) => state.pieces[k].dish.id) });
    $("board").classList.add("done");
    const b = $("banner");
    b.textContent = `${st.name}、詰め完了！`;
    b.classList.remove("hidden");
    later(() => {
      if (state.stage < STAGES.length - 1) { buildStage(state.stage + 1); state.phase = "play"; }
      else finish();
    }, 1100);
  }

  // ---------- 結果 ----------
  function finish() {
    cancelAnimationFrame(state.raf);
    const ms = Math.floor(state.elapsed / 100) * 100;
    const rank = RANKS.find((r) => ms / 1000 <= r.max);
    const best = loadBest();
    const isNew = best === null || ms < best;
    if (isNew) saveBest(ms);
    $("result-time").textContent = fmt(ms);
    $("result-rank").textContent = rank.name;
    $("result-best").innerHTML = isNew ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！' : `自己ベスト ${fmt(best)}`;
    $("result-comment").textContent = rank.comment;
    // 詰め終えた三段を小さく並べる
    $("minis").innerHTML = state.snapshots.map((s, i) =>
      `<div class="mini-wrap"><div class="mini" style="--n:${s.n}">${s.grid.map((id) => `<i class="mc d-${id}"></i>`).join("")}</div>` +
      `<div class="mini-name">${STAGES[i].name}<b>${fmt(state.stageTimes[i])}</b></div></div>`).join("");
    const used = state.snapshots[state.snapshots.length - 1].grid;
    const dish = DISHES.find((d) => d.id === used[Math.floor(Math.random() * used.length)]);
    $("result-wish").innerHTML = `今日の一品：<b>${dish.name}</b> —— ${dish.wish}`;
    const url = `${location.origin}${location.pathname}`;
    const text = `おせち詰め 🍱 三段重を ${fmt(ms)} で詰めた【${rank.name}】\n${STAGES.map((s, i) => `${s.name} ${fmt(state.stageTimes[i])}`).join("・")}\n#Ludom`;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    $("btn-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(text + "\n" + url); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = text + "\n" + url; }
    };
    showScreen("result");
  }

  function loadBest() {
    try { const v = localStorage.getItem(BEST_KEY); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play", "result"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    if (name !== "play") state.phase = name;
    window.scrollTo(0, 0);
  }

  function init() {
    const best = loadBest();
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = fmt(best); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-reset").addEventListener("click", () => {
      if (state.phase !== "play" || drag) return;
      for (const p of state.pieces) if (p.placed) toTray(p);
      updateLeft();
    });
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((state.phase === "start" || state.phase === "result") && e.key === "Enter") { e.preventDefault(); startGame(); }
    });
    showScreen("start");
  }
  init();
})();
