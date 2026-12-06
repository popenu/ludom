/* ===================================================
   餅つき - ゲームロジック
   うさぎ（つき手）が杵をつく合間に、タップで餅を返す。
   つきの時刻はスタート時にまとめて決める（hits）。テンポは1つきごとに速くなり、
   ときどき「ため」で半拍おくれる。杵の前後の危険な時間に手を出すと叩かれる。
=================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const BEST_KEY = "mochitsuki-best";
  const MUTE_KEY = "mochitsuki-mute";
  const DURATION = 30000;   // つき終わるまでの長さ（ms）
  const FIRST_HIT = 1500;   // 最初の一つきまで（ms）
  const T_START = 880;      // 最初の1拍（ms）
  const T_MIN = 390;        // いちばん速い1拍（ms）
  const T_RATE = 0.984;     // 1つきごとに拍が縮む割合
  const LIVES = 3;
  const POST = 0.13;        // ついた直後、杵が餅の上にある時間（拍に対する割合）
  const PRE = 0.2;          // つく直前、杵が下りてくる時間（拍に対する割合）
  const PRE_MIN = 100;      // 手を入れている時間より短くはしない（ms）
  const PERFECT = 0.12;     // 真ん中からこの割合以内なら「ぴったり」
  const RAISE = 72;         // 杵を振りかぶる角度（度）

  const RANKS = [
    { min: 76, name: "伝説の返し手", comment: "杵とひとつになっている。臼の中に住める。" },
    { min: 58, name: "あうんの呼吸", comment: "うさぎも安心して杵を振れる。いい餅になった。" },
    { min: 40, name: "頼れる返し手", comment: "十分つけている。あとは真ん中で返すだけ。" },
    { min: 20, name: "町内会の助っ人", comment: "速くなると手が出ない。それがふつう。" },
    { min: -1, name: "手が真っ赤", comment: "餅より先に、手がつきあがった。" },
  ];

  let hits = [];            // { t: つく時刻, T: そのときの1拍, tame: ためて落とすか }
  const state = {
    phase: "start",         // start | count | play | ending | result
    startAt: 0,
    raf: 0,
    timers: [],
    next: 0,                // 次につく hits の番号
    turned: false,          // 今の合間でもう返したか
    squishAt: -9999,
    score: 0, combo: 0, lives: LIVES,
    turns: 0, perfects: 0, hurts: 0,
    endedBy: "time",        // time | hand
  };

  const later = (fn, ms) => state.timers.push(setTimeout(fn, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const preOf = (h) => Math.max(PRE * h.T, PRE_MIN);
  const postOf = (h) => POST * h.T;

  // ---------- つきの時刻表 ----------
  function buildHits() {
    const list = [];
    let t = FIRST_HIT, T = T_START, lastTame = -9, tame = false;
    for (let k = 0; t < DURATION; k++) {
      list.push({ t, T, tame });
      T = Math.max(T_MIN, T * T_RATE);
      // 序盤は「ため」なし。続けては出さない。ためると次のつきが半拍おくれる
      const p = k < 7 ? 0 : k < 22 ? 0.14 : 0.18;
      tame = k - lastTame > 2 && Math.random() < p;
      if (tame) lastTame = k;
      t += tame ? T * 1.5 : T;
    }
    return list;
  }

  // ---------- 音 ----------
  let actx = null;
  let muted = false;
  function audio() {
    if (muted) return null;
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
    pound() { tone("sine", 150, 44, 0.2, 0.8); tone("triangle", 90, 40, 0.09, 0.35); },
    turn() { tone("triangle", 520, 780, 0.07, 0.22); },
    perfect() { tone("triangle", 620, 930, 0.07, 0.22); tone("sine", 1240, 1240, 0.14, 0.12, 0.04); },
    hurt() { tone("sawtooth", 200, 80, 0.26, 0.28); },
    tame() { tone("sine", 330, 520, 0.16, 0.16); },
    end() { [523, 659, 784, 1047].forEach((f, i) => tone("triangle", f, f, 0.16, 0.2, i * 0.09)); },
  };

  // ---------- 進行 ----------
  function startGame() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    cancelAnimationFrame(state.raf);
    hits = buildHits();
    Object.assign(state, {
      next: 0, turned: false, squishAt: -9999, score: 0, combo: 0, lives: LIVES,
      turns: 0, perfects: 0, hurts: 0, endedBy: "time",
    });
    updateHud();
    $("timebar-fill").style.transform = "scaleX(1)";
    $("tame").classList.remove("show");
    $("grains").style.opacity = "1";
    draw(-1e9);
    showScreen("play");
    state.phase = "count";
    audio();
    const cd = $("countdown");
    cd.classList.remove("hidden");
    [3, 2, 1].forEach((n, i) => later(() => { cd.textContent = String(n); }, i * 600));
    later(() => {
      cd.classList.add("hidden");
      state.phase = "play";
      state.startAt = performance.now();
      frame();
    }, 1800);
  }

  function frame() {
    if (state.phase !== "play" && state.phase !== "ending") return;
    const x = performance.now() - state.startAt;
    if (state.phase === "play") passHits(x);
    draw(x);
    const endT = hits[hits.length - 1].t;
    $("timebar-fill").style.transform = `scaleX(${clamp(1 - x / endT, 0, 1)})`;
    state.raf = requestAnimationFrame(frame);
  }

  // 過ぎたつきを順に処理する
  function passHits(x) {
    while (state.phase === "play" && state.next < hits.length && x >= hits[state.next].t) pound(state.next++);
  }

  function pound(i) {
    state.squishAt = performance.now();
    sfx.pound();
    replay($("pettan"), "show");
    $("tame").classList.remove("show");
    // 直前の合間に返していなければ、連続が途切れる
    if (i > 0 && !state.turned) {
      state.combo = 0;
      updateHud();
      showJudge("返し忘れ…", "skip");
    }
    state.turned = false;
    if (i === hits.length - 1) { endGame("time"); return; }
    if (hits[i + 1].tame) { $("tame").classList.add("show"); sfx.tame(); }
  }

  function tap() {
    if (state.phase !== "play") return;
    const x = performance.now() - state.startAt;
    passHits(x);
    if (state.phase !== "play") return;
    const prev = hits[state.next - 1], next = hits[state.next];
    const danger = (prev && x - prev.t < postOf(prev)) || (next && next.t - x < preOf(next));
    handIn(danger);
    if (danger) { hurt(); return; }
    if (!prev || !next || state.turned) return; // 最初のつきの前、または今の合間はもう返した
    state.turned = true;
    state.turns++;
    state.combo++;
    const perfect = Math.abs(x - (prev.t + next.T * 0.5)) <= next.T * PERFECT;
    if (perfect) { state.perfects++; state.score += 2; sfx.perfect(); showJudge("ぴったり！", "perfect"); }
    else { state.score += 1; sfx.turn(); showJudge("よしっ", "good"); }
    replay($("mochi-in"), "flip");
    $("grains").style.opacity = String(clamp(1 - state.turns / 28, 0, 1));
    updateHud();
  }

  function hurt() {
    state.hurts++;
    state.lives--;
    state.combo = 0;
    sfx.hurt();
    showJudge("いてっ！", "ng");
    replay($("stage"), "shake");
    updateHud();
    if (state.lives <= 0) endGame("hand");
  }

  function endGame(by) {
    state.phase = "ending";
    state.endedBy = by;
    $("tame").classList.remove("show");
    if (by === "time") sfx.end();
    later(finish, by === "time" ? 900 : 700);
  }

  // ---------- 描画 ----------
  // 杵の高さ。0=餅の上、1=振りかぶった状態
  function kineAngle(x) {
    const h1 = hits[state.next], h0 = hits[state.next - 1];
    if (!h1) return 0;
    const dn = Math.max(0.26 * h1.T, 120);
    const d = clamp((h1.t - x) / dn, 0, 1);
    let a = 1 - (1 - d) * (1 - d);
    const u = h0 ? clamp((x - h0.t) / (0.3 * h0.T), 0, 1) : clamp(x / 700, 0, 1);
    a = Math.min(a, 1 - (1 - u) * (1 - u));
    // 「ため」の間は、振りかぶったままぐぐっと震える
    if (h1.tame && h0 && d >= 1 && x > h0.t + 0.6 * h1.T) a += 0.05 * Math.sin((x - h0.t) / 26);
    return a;
  }

  function draw(x) {
    const a = x < -1e8 ? 1 : kineAngle(x);
    $("kine").setAttribute("transform", `rotate(${(-RAISE * a).toFixed(2)} 118 164)`);
    $("rabbit-head").setAttribute("transform", `rotate(${(-7 * a).toFixed(2)} 74 168)`);
    const q = clamp(1 - (performance.now() - state.squishAt) / 170, 0, 1);
    $("mochi").setAttribute("transform", `translate(200 211) scale(${(1 + 0.14 * q).toFixed(3)} ${(1 - 0.3 * q).toFixed(3)}) translate(-200 -211)`);
  }

  function handIn(isHurt) {
    const h = $("hand");
    h.classList.add("in");
    h.classList.toggle("hurt", isHurt);
    clearTimeout(handIn.timer);
    handIn.timer = setTimeout(() => h.classList.remove("in", "hurt"), isHurt ? 260 : 100);
  }

  function showJudge(text, kind) {
    const j = $("judge");
    j.textContent = text;
    j.className = "judge " + kind;
    void j.offsetWidth;
    j.classList.add("show");
  }

  // CSSアニメーションを最初からやり直す
  function replay(el, cls) {
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
  }

  function updateHud() {
    $("score").textContent = String(state.score);
    $("combo").textContent = String(state.combo);
    let s = "";
    for (let i = 0; i < LIVES; i++) s += `<span class="${i < state.lives ? "" : "lost"}">🖐️</span>`;
    $("lives").innerHTML = s;
  }

  // ---------- 結果 ----------
  function finish() {
    cancelAnimationFrame(state.raf);
    state.timers.forEach(clearTimeout);
    const s = state.score;
    const rank = RANKS.find((r) => s >= r.min);
    const best = loadNum(BEST_KEY);
    const isNew = best === null || s > best;
    if (isNew) saveStr(BEST_KEY, String(s));
    const chances = hits.length - 1;
    $("result-kicker").textContent = state.endedBy === "hand" ? "3回叩かれて、交代" : "つきあがり";
    $("result-score").textContent = String(s);
    $("result-rank").textContent = rank.name;
    $("result-best").innerHTML = isNew ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！' : `自己ベスト ${best} 点`;
    $("result-comment").textContent = rank.comment;
    $("st-turn").textContent = `${state.turns}/${chances}`;
    $("st-perfect").textContent = String(state.perfects);
    $("st-hurt").textContent = String(state.hurts);
    const url = `${location.origin}${location.pathname}`;
    const text = `餅つき 🍡 ${s}点【${rank.name}】\n返し ${state.turns}/${chances}・ぴったり ${state.perfects}回・叩かれ ${state.hurts}回\n#Ludom`;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    $("btn-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(text + "\n" + url); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = text + "\n" + url; }
    };
    showScreen("result");
  }

  function loadNum(key) {
    try { const v = localStorage.getItem(key); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveStr(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play", "result"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    if (name !== "play") state.phase = name;
    window.scrollTo(0, 0);
  }

  function setMuted(m) {
    muted = m;
    $("btn-mute").textContent = m ? "🔇" : "🔊";
    saveStr(MUTE_KEY, m ? "1" : "0");
  }

  // ---------- 入力 ----------
  // タッチは pointerdown で即反応させる（click の遅延を避ける）
  $("stage").addEventListener("pointerdown", (e) => { e.preventDefault(); tap(); });
  $("btn-tap").addEventListener("pointerdown", (e) => { e.preventDefault(); tap(); });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (state.phase === "play" && (e.key === " " || e.key === "Enter")) {
      e.preventDefault();
      const b = $("btn-tap");
      b.classList.add("pressed");
      setTimeout(() => b.classList.remove("pressed"), 80);
      tap();
    } else if ((state.phase === "start" || state.phase === "result") && e.key === "Enter") {
      e.preventDefault();
      startGame();
    }
  });
  // 画面を離れたら時刻がずれるので、最初からやり直してもらう
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (state.phase === "play" || state.phase === "count" || state.phase === "ending")) {
      state.timers.forEach(clearTimeout);
      cancelAnimationFrame(state.raf);
      showScreen("start");
    }
  });

  function init() {
    setMuted(loadNum(MUTE_KEY) === 1);
    const best = loadNum(BEST_KEY);
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = String(best); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-mute").addEventListener("click", () => setMuted(!muted));
    updateHud();
    draw(-1e9);
    showScreen("start");
  }
  init();
})();
