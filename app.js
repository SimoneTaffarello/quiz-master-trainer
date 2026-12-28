/* Quiz Master Trainer — PWA senza dipendenze. */
"use strict";
const CFG = window.QUIZ_CONFIG;
// Novità mostrate una volta in home dopo l'aggiornamento: aggiungere qui una voce per ogni nuova versione.
const NOVITA = {
  "1.7.0": [
    "⭐ Allenati oggi: un tocco e l'app prepara la sessione con i tuoi errori, gli argomenti dove sbagli di più e domande nuove.",
    "🎙️ Quiz a voce: ora puoi rispondere anche leggendo la risposta o spiegandola con parole tue (scegli in «Come rispondi»).",
    "🔊 Lo schermo resta acceso durante il quiz a voce e mentre registri in Spiega a voce, e la lettura all'avvio è più affidabile.",
    "🎙️ Un breve suono ti dice quando parlare, e se ti prendi qualche secondo per pensare il microfono resta in ascolto.",
  ],
  "1.6.1": [
    "🎙️ Spiega a voce: scegli la durata. Con ⚡ 1 minuto rispondi a una domanda precisa, con 📚 5 minuti spieghi un sotto-argomento guidato da alcune domande.",
  ],
  "1.6.0": [
    "🔁 Ripassa i miei errori: l'app ricorda le domande che hai sbagliato e te le ripropone finché non rispondi giusto 3 volte di fila.",
    "🎙️ Spiega a voce: ora puoi registrarti direttamente nell'app e ricevere voto, trascrizione e intercalari.",
  ],
  "1.5.2": ["🎙️ Quiz a voce: dopo ogni risposta, giusta o sbagliata, l'app legge la risposta esatta e la spiegazione."],
  "1.5.0": [
    "Si entra con il PIN personale: protegge i tuoi risultati, nessuno può usare il tuo nome.",
    "L'app si aggiorna da sola quando la apri.",
  ],
  "1.4.0": ["🎙️ Quiz a voce e Simulazione a voce.", "📊 I miei risultati: lo storico di quiz e simulazioni."],
};
// Documenti su cui si basano le domande: aggiornare qui quando esce una nuova versione.
const FONTI = [
  ["Manuale tecnico 2025", "rev. giugno 2025"],
  ["Eserciziario", "rev. ottobre 2023"],
  ["Codice deontologico dei Tecnici", "aggiornato al 01/04/2022"],
  ["Regolamento generale", "aggiornato al 15/04/2025"],
  ["Statuto", "approvato il 13/12/2023"],
];
const TOPICS = {
  storia: "Storia e nascita", vantaggi: "Vantaggi", attrezzatura: "Attrezzatura", tecnica: "Tecnica base",
  biomeccanica: "Biomeccanica e parametri tecnici", andature: "Andature e coordinazione", sportive: "Tecniche sportive",
  riscaldamento: "Riscaldamento e defaticamento", pianificazione: "Pianificazione allenamento", didattica: "Didattica",
  errori: "Correzione degli errori", eserciziario: "Eserciziario", gruppi_sicurezza: "Gruppi specifici e sicurezza",
  eventi: "Eventi e circuiti", codice: "Codice deontologico", regolamento: "Regolamento", statuto: "Statuto",
  situazionali: "Casi pratici",
};
const LEVELS = { 1: "Base", 2: "Intermedio", 3: "Avanzato" };
const KEYS = "ABCD";

/* ---------- storage sicuro ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem("mt_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("mt_" + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("mt_" + k); } catch {} },
};

/* ---------- stato ---------- */
const S = {
  user: store.get("user", null),          // {name, code}
  questions: store.get("questions", []),  // cache offline
  stats: store.get("stats", {}),          // {qid:{seen,correct,streak,open}}
  history: store.get("history", []),      // esami
  prefs: store.get("prefs", { topics: [], levels: [1, 2, 3], count: 20 }),
  token: store.get("token", null),        // accesso allo storico spiegazioni (PIN personale)
  adminPin: null,
  stack: [],
};
const saveStats = () => store.set("stats", S.stats);

/* ---------- utilità ---------- */
const $ = (s, r = document) => r.querySelector(s);
const view = $("#view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600); }
function setTitle(t, back) { $("#title").textContent = t; $("#btnBack").hidden = !back; }
function updateNet() { $("#net").classList.toggle("off", !navigator.onLine); $("#net").title = navigator.onLine ? "Online" : "Offline"; }
addEventListener("online", updateNet); addEventListener("offline", updateNet);

/* ---------- Supabase RPC ---------- */
async function rpc(fn, args) {
  const r = await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: CFG.supabaseKey, Authorization: `Bearer ${CFG.supabaseKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const txt = await r.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!r.ok) { const e = new Error((data && data.message) || r.statusText); e.code = data && data.message; throw e; }
  return data;
}
// Messaggi comprensibili per gli errori che arrivano dal database.
const ERRORS = {
  codice_non_valido: "Il codice corso è cambiato: esci e rientra con quello nuovo.",
  sessione_non_valida: "Accesso scaduto: inserisci di nuovo il PIN.",
  pin_formato: "Il PIN deve avere da 4 a 8 cifre.",
  pin_uguale_iniziale: "Il PIN personale deve essere diverso dal PIN iniziale.",
  cambia_pin_prima: "Prima scegli il tuo PIN personale.",
  nome_non_valido: "Nome non valido: esci e rientra con nome e cognome.",
  testo_troppo_lungo: "Il testo è troppo lungo.",
  pin_non_valido: "PIN errato.",
  valore_non_valido: "Valore non valido.",
  modalita_non_valida: "Modalità di quiz non riconosciuta.",
  formato_non_supportato: "Formato audio non supportato: usa MP3, M4A, WAV, OGG, AAC o WEBM.",
  file_troppo_grande: "File oltre 50 MB: convertilo in MP3 e riprova.",
  file_non_caricato: "Il file non risulta caricato: riprova.",
  dati_non_validi: "Dati non validi: controlla i campi.",
  non_trovato: "Podcast non trovato (forse è già stato eliminato).",
  errore_server: "Errore del server: riprova tra poco.",
};
function errMsg(e) {
  const m = String(e?.message || e || "");
  if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(m)) return "Connessione non riuscita: controlla di essere online.";
  for (const k in ERRORS) if (m.includes(k)) return ERRORS[k];
  return "Errore: " + m;
}
// Funzione Supabase dei podcast: corpo JSON con "action"; gli errori arrivano come {error: "..."}.
async function podcastApi(body) {
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/quiz-podcasts`, {
    method: "POST",
    headers: { apikey: CFG.supabaseKey, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data = null; try { data = await r.json(); } catch {}
  if (!r.ok) throw new Error((data && data.error) || "errore_server");
  return data;
}
async function loadQuestions(code) {
  const list = await rpc("quiz_get_questions", { p_code: code });
  S.questions = list; store.set("questions", list); store.set("questionsAt", Date.now());
  return list;
}

/* ---------- navigazione ---------- */
// Il quiz a voce registra qui come fermare lettura e microfono quando si cambia schermata.
let voiceCleanup = null;
function stopVoice() { const f = voiceCleanup; voiceCleanup = null; f?.(); }
// Schermo acceso durante quiz a voce e registrazioni (Wake Lock); dove non è supportato non fa nulla.
// Il browser lo rilascia quando l'app va in secondo piano: al ritorno si richiede, se serve ancora.
const wake = { lock: null, want: false };
async function keepAwake(on) {
  wake.want = on;
  try {
    if (!on) { const l = wake.lock; wake.lock = null; await l?.release(); return; }
    if (wake.lock || !("wakeLock" in navigator) || document.hidden) return;
    const l = await navigator.wakeLock.request("screen");
    if (!wake.want || wake.lock) return void l.release(); // spento (o già richiesto) nel frattempo
    wake.lock = l; l.addEventListener("release", () => { if (wake.lock === l) wake.lock = null; });
  } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && wake.want) keepAwake(true); });
function go(fn, ...args) { stopVoice(); S.stack.push([fn, args]); fn(...args); scrollTo(0, 0); }
function back() { stopVoice(); stopTimer(); S.stack.pop(); const p = S.stack[S.stack.length - 1]; if (p) p[0](...p[1]); else home(); scrollTo(0, 0); }
$("#btnBack").onclick = () => {
  if (S.inProgress && !confirm(S.leaveMsg || "Vuoi interrompere? Le risposte date finora restano nelle statistiche.")) return;
  S.inProgress = false; S.leaveMsg = null; back();
};

/* ---------- login ---------- */
function login() {
  S.stack = []; setTitle("Quiz Master Trainer", false);
  view.innerHTML = `
  <div class="card">
    <h2>Benvenuto 👋</h2>
    <p class="muted">Preparazione al corso Master Trainer. Inserisci il tuo nome e il codice del corso.</p>
    <form id="f">
      <label for="n">Nome</label><input id="n" type="text" autocomplete="name" required maxlength="60" value="${esc(S.user?.name || "")}">
      <label for="c">Codice corso</label><input id="c" type="password" autocomplete="off" required>
      <p class="small muted" id="err"></p>
      <button class="btn block" style="margin-top:12px">Entra</button>
    </form>
  </div>`;
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const name = $("#n").value.trim(), code = $("#c").value.trim();
    const btn = e.submitter || $("#f button"); btn.disabled = true; $("#err").textContent = "Verifica in corso…";
    try {
      await loadQuestions(code);
      if (S.token && S.user?.name.toLowerCase() !== name.toLowerCase()) leaveHistory(); // lo storico è di un'altra persona
      S.user = { name, code }; store.set("user", S.user); home();
    } catch (err) {
      $("#err").textContent = /codice_non_valido/.test(err.message) ? "Codice corso non valido." : "Connessione non riuscita. Riprova quando sei online.";
      btn.disabled = false;
    }
  };
}

/* ---------- home ---------- */
function topicStats() {
  const out = {};
  for (const q of S.questions) {
    const t = (out[q.topic] ||= { total: 0, seen: 0, correct: 0, answers: 0 });
    t.total++; const s = S.stats[q.id];
    if (s) { t.seen++; t.correct += s.correct; t.answers += s.seen; }
  }
  return out;
}
function home() {
  stopVoice(); stopTimer();
  if (S.reloadPending) return location.reload(); // nuova versione scaricata mentre era in corso un quiz
  if (!S.token && navigator.onLine) return pinGate(); // PIN obbligatorio (senza rete si continua e lo si chiede dopo)
  S.stack = [[home, []]]; S.inProgress = false; S.leaveMsg = null; setTitle("Quiz Master Trainer", false);
  const ts = topicStats();
  const answered = Object.keys(S.stats).filter((id) => S.questions.some((q) => q.id === id)).length;
  const tot = S.questions.length;
  const allAns = Object.values(ts).reduce((a, t) => a + t.answers, 0), allOk = Object.values(ts).reduce((a, t) => a + t.correct, 0);
  view.innerHTML = `
  <div class="card">
    <div class="row"><div><b>Ciao ${esc(S.user.name)}</b><div class="small muted">${answered}/${tot} domande viste · ${allAns ? Math.round((allOk / allAns) * 100) : 0}% risposte giuste</div></div>
    <span class="spacer"></span><button class="btn ghost" id="sync" title="Aggiorna domande">⟳ Aggiorna</button></div>
  </div>
  ${S.updatedFrom && NOVITA[CFG.appVersion] ? `<div class="card news" id="news"><b>✨ App aggiornata alla versione ${esc(CFG.appVersion)}</b>
    <ul>${NOVITA[CFG.appVersion].map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    <div class="row end"><button class="btn secondary" id="newsOk">Ho capito</button></div></div>` : ""}
  <button class="btn block big-btn today-btn" id="today">⭐ Allenati oggi</button>
  <p class="small muted today-sub">Ripasso degli errori + argomenti dove sbagli di più + domande nuove</p>
  <div class="grid2">
    <button class="mode" data-m="train"><b>🎯 Allenamento</b><span>Scegli argomenti e livello, spiegazione dopo ogni risposta</span></button>
    <button class="mode" data-m="exam"><b>⏱️ Simulazione esame</b><span>${CFG.examQuestions} domande in ${CFG.examMinutes} minuti, si supera con 8/10</span></button>
    ${S.token ? `<button class="mode" id="srev"><b>🔁 Ripassa i miei errori</b><span id="srevN">Le domande che hai sbagliato, finché non le impari</span></button>` : ""}
    <button class="mode" data-m="flash"><b>🃏 Flashcard</b><span>Domanda davanti, risposta e spiegazione dietro</span></button>
  </div>
  <h3>Andamento per argomento</h3>
  <div class="card">${Object.keys(TOPICS).filter((k) => ts[k]).map((k) => {
    const t = ts[k]; const p = t.answers ? Math.round((t.correct / t.answers) * 100) : null;
    const cls = p == null ? "" : p < 60 ? "lo" : p < 80 ? "mid" : "";
    return `<div class="topic-row"><span>${esc(TOPICS[k])} <span class="small muted">· ${t.seen}/${t.total}</span></span><span class="pct">${p == null ? "–" : p + "%"}</span><div class="bar ${cls}"><i style="width:${p ?? 0}%"></i></div></div>`;
  }).join("")}</div>
  ${S.history.length ? `<h3>Ultime simulazioni</h3><div class="card">${S.history.slice(-5).reverse().map((h) =>
    `<div class="row small"><span>${new Date(h.at).toLocaleDateString("it-IT")}</span><span class="spacer"></span><b class="${h.pct >= CFG.passThreshold * 100 ? "pass" : "fail"}">${h.ok}/${h.n} · ${h.pct}%</b></div>`).join("")}</div>` : ""}
  <button class="btn secondary block" id="pods" style="margin-top:12px">🎧 Ascolta i podcast</button>
  <button class="btn secondary block" id="hist" style="margin-top:10px">📈 Storico spiegazioni</button>
  ${S.token ? `<button class="btn secondary block" id="res" style="margin-top:10px">📊 I miei risultati</button>` : ""}
  <div class="grid2" style="margin-top:10px">
    <button class="btn secondary" id="prop">✍️ Proponi una domanda</button>
    <button class="btn secondary" id="fonti">📚 Fonti</button>
  </div>
  <button class="btn secondary block" id="adm" style="margin-top:10px">🔐 Area amministratore</button>
  <p class="small muted" style="text-align:center;margin-top:16px">v${CFG.appVersion} · <a href="#" id="chpin" class="muted">Cambia PIN</a> · <a href="#" id="vpriv" class="muted">Rivedi avviso privacy</a> · <a href="#" id="logout" class="muted">Esci</a></p>`;
  view.querySelectorAll(".mode[data-m]").forEach((b) => (b.onclick = () => ({ train: () => go(setup, "train"), exam: () => go(examIntro), flash: () => go(setup, "flash") }[b.dataset.m]())));
  $("#prop").onclick = () => go(proposeForm);
  $("#today").onclick = todayDialog;
  if ($("#newsOk")) $("#newsOk").onclick = () => { S.updatedFrom = null; $("#news").remove(); };
  $("#fonti").onclick = () => go(fontiPage);
  $("#pods").onclick = () => go(podcastPage);
  $("#hist").onclick = () => go(historyPage);
  if ($("#res")) $("#res").onclick = () => go(resultsPage, "all");
  if ($("#srev")) {
    $("#srev").onclick = () => go(smartReviewPage);
    reviewCounter($("#srevN"));
  }
  $("#vpriv").onclick = (e) => { e.preventDefault(); voicePrivacy(); };
  $("#adm").onclick = () => go(adminLogin);
  $("#chpin").onclick = (e) => { e.preventDefault(); changePin(); };
  $("#logout").onclick = (e) => { e.preventDefault(); if (confirm("Uscire? Le tue statistiche restano su questo dispositivo.")) { leaveHistory(); S.user = null; S.updatedFrom = null; store.del("user"); login(); } };
  $("#sync").onclick = async () => {
    try { await loadQuestions(S.user.code); toast(`Domande aggiornate: ${S.questions.length}`); home(); }
    catch (e) { toast(/codice_non_valido/.test(e.message) ? "Il codice corso è cambiato: rientra." : "Sei offline: uso le domande salvate."); if (/codice_non_valido/.test(e.message)) login(); }
  };
}

/* ---------- impostazione allenamento / flashcard ---------- */
function setup(mode) {
  setTitle(mode === "train" ? "Allenamento" : "Flashcard", true);
  const p = S.prefs; const avail = Object.keys(TOPICS).filter((k) => S.questions.some((q) => q.topic === k));
  const sel = new Set(p.topics.length ? p.topics.filter((t) => avail.includes(t)) : avail);
  const lv = new Set(p.levels);
  // modalità di allenamento: quiz | voice (Spiega a voce) | quizvoce (Quiz a voce)
  let tmode = mode === "train" && ["voice", "quizvoce"].includes(p.trainMode) ? p.trainMode : "quiz";
  view.innerHTML = `
  <div class="card">
    <h2>Argomenti</h2>
    <div class="row"><button class="btn ghost" id="all">Tutti</button><button class="btn ghost" id="none">Nessuno</button></div>
    <div class="chips" id="tp">${avail.map((k) => `<button class="chip" data-k="${k}" aria-pressed="${sel.has(k)}">${esc(TOPICS[k])}</button>`).join("")}</div>
    <h3>Livello</h3>
    <div class="chips" id="lv">${[1, 2, 3].map((l) => `<button class="chip" data-l="${l}" aria-pressed="${lv.has(l)}">${LEVELS[l]}</button>`).join("")}</div>
    ${mode === "train" ? `<h3>Come vuoi allenarti</h3>
    <div class="tmodes" id="tm">${[["quiz", "📝 Rispondi ai quiz"], ["voice", "🎙️ Spiega a voce"], ["quizvoce", "🎙️ Quiz a voce"]].map(([k, v]) => `<button class="chip" data-tm="${k}" aria-pressed="${tmode === k}">${v}</button>`).join("")}</div>` : ""}
    <div id="ctBox"><h3>Quante domande</h3>
    <div class="chips" id="ct">${[10, 20, 40, 0].map((n) => `<button class="chip" data-n="${n}" aria-pressed="${p.count === n}">${n || "Tutte"}</button>`).join("")}</div></div>
    <p class="small muted" id="avail"></p>
    <button class="btn block" id="go" style="margin-top:8px">Inizia</button>
  </div>`;
  const pool = () => S.questions.filter((q) => sel.has(q.topic) && lv.has(q.level));
  const refresh = () => {
    $("#ctBox").hidden = tmode === "voice"; $("#go").textContent = tmode === "voice" ? "Dammi un compito" : "Inizia";
    $("#avail").textContent = `${pool().length} domande disponibili con questi filtri`; $("#go").disabled = !pool().length;
  };
  if (mode === "train") $("#tm").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; tmode = b.dataset.tm; $("#tm").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b)); refresh(); };
  $("#tp").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; const k = b.dataset.k; sel.has(k) ? sel.delete(k) : sel.add(k); b.setAttribute("aria-pressed", sel.has(k)); refresh(); };
  $("#lv").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; const l = +b.dataset.l; lv.has(l) ? lv.delete(l) : lv.add(l); b.setAttribute("aria-pressed", lv.has(l)); refresh(); };
  $("#ct").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; p.count = +b.dataset.n; $("#ct").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b)); };
  $("#all").onclick = () => { avail.forEach((k) => sel.add(k)); $("#tp").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", true)); refresh(); };
  $("#none").onclick = () => { sel.clear(); $("#tp").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", false)); refresh(); };
  $("#go").onclick = () => {
    S.prefs = { ...p, topics: [...sel], levels: [...lv], count: p.count, trainMode: mode === "train" ? tmode : p.trainMode }; store.set("prefs", S.prefs);
    if (tmode === "voice") return go(voiceTask, pool(), [...sel]);
    // argomento da salvare nei risultati: "tutti", la chiave se è uno solo, altrimenti l'elenco
    const keys = [...sel], topic = keys.length === avail.length ? "tutti" : keys.join(",").length <= 60 ? keys.join(",") : "vari";
    // privilegia le domande mai viste o sbagliate
    let list = shuffle(pool()).sort((a, b) => weight(b) - weight(a));
    if (p.count) list = list.slice(0, p.count);
    list = shuffle(list);
    if (mode !== "train") return go(flash, list, 0, false);
    tmode === "quizvoce" ? go(voiceQuizStart, { list, mode: "quiz_voce", topic }) : go(runQuiz, { list, mode: "train", topic });
  };
  refresh();
}
const weight = (q) => { const s = S.stats[q.id]; if (!s) return 2; if (s.open) return 3; return s.correct / s.seen < 1 ? 1 : 0; };

/* ---------- spiega a voce ---------- */
// I tre fondamentali dell'Eserciziario: le fonti delle domande citano "primo/secondo/terzo fondamentale".
const FONDAMENTALI = [
  { re: /primo fondamentale/i, tema: "la Preparazione (piede e dinamica del cammino)" },
  { re: /secondo fondamentale/i, tema: "l'Inserimento del bastoncino (bastoncino e arti superiori)" },
  { re: /terzo fondamentale/i, tema: "l'Utilizzo del bastoncino (carico, spinta, recupero)" },
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
// 6-10 punti chiave: prima i gruppi indicati in ordine, dentro ogni gruppo prima le domande verificate; niente doppioni.
function keyPoints(groups, max = 8) {
  const out = [], seen = new Set();
  for (const g of groups) {
    const sorted = shuffle(g).sort((a, b) => (b.status === "verificata") - (a.status === "verificata"));
    for (const q of sorted) {
      const k = (q.explanation || "").trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k); out.push(q);
      if (out.length >= max) return out;
    }
  }
  return out;
}
// Durate di "Spiega a voce": breve e completa si possono registrare nell'app; l'argomento intero solo col messaggio da copiare.
const VOICE_DURS = { breve: "⚡ 1 minuto", completa: "📚 5 minuti", intero: "🎓 Argomento intero" };
// Domande che funzionano anche come domande aperte (escluse le "quale delle seguenti…", "NON", "falsa"…).
const isOpenQ = (q) => !!(q.explanation || "").trim() && !/\b(quale|quali)\s+(delle|tra le|fra le|di queste|di questi)\b|seguent|precedent|falsa|vera\?|corrett[ao] tra/i.test(q.question) && !/\bNON\b/.test(q.question);
// Capitolo del documento nella fonte ("Manuale 2025, cap. 4.3 (parametro 6)" → "Manuale 2025, cap. 4.3").
const chapterOf = (q) => {
  const m = /^(.*?),?\s*(cap\.?\s*\d+(?:\.\d+)?|art\.?\s*\d+)/i.exec(q.source || "");
  return m ? `${m[1].trim()}, ${m[2].replace(/\s+/g, " ")}` : null;
};
// Ordine nel documento: confronta i numeri della fonte ("cap. 4.3 (parametro 6)" → 4, 3, 6; "cap. 4.3.4" → 4, 3, 4).
const cmpSource = (a, b) => {
  const na = String(a || "").replace(/\b20\d\d\b/g, "").match(/\d+/g) || [], nb = String(b || "").replace(/\b20\d\d\b/g, "").match(/\d+/g) || [];
  for (let i = 0; i < Math.max(na.length, nb.length); i++) { const d = (+na[i] || 0) - (+nb[i] || 0); if (d) return d; }
  return 0;
};
const caseTitle = (q) => { const t = q.question.trim(); return `Caso pratico: ${t}${/[.?!]$/.test(t) ? "" : "."} Rispondi spiegando come interverresti e perché.`; };
function makeVoiceTask(pool, topics, dur = "intero") {
  if (dur === "breve") { // una domanda precisa, da rispondere in un minuto
    const open = pool.filter(isOpenQ), q = pick(open.length ? open : pool);
    return { dur, topic: q.topic, questionId: q.id, title: q.situational ? caseTitle(q) : q.question.trim(), points: [q] };
  }
  if (dur === "completa") { // un sotto-argomento: 3-4 domande dello stesso capitolo, oppure un caso pratico o un esercizio
    const groups = {};
    pool.filter((q) => isOpenQ(q) && !q.situational).forEach((q) => { const c = chapterOf(q); if (c) (groups[q.topic + "|" + c] ||= []).push(q); });
    const big = Object.values(groups).filter((g) => g.length >= 3), ok = big.length ? big : Object.values(groups).filter((g) => g.length >= 2);
    const options = [...(ok.length ? ["cap"] : []), ...(pool.some((q) => q.situational) ? ["sit"] : []), ...(pool.some((q) => q.topic === "eserciziario") ? ["es"] : [])];
    const k = options.length ? pick(options) : null;
    if (k === "cap") {
      // domande consecutive nell'ordine del documento (sottocapitoli e parametri), così ognuna porta alla successiva
      const all = pick(ok).slice().sort((a, b) => cmpSource(a.source, b.source));
      const from = Math.floor(Math.random() * Math.max(1, all.length - 3)), g = all.slice(from, from + 4), t = g[0].topic;
      return { dur, topic: t, title: `Spiega agli allievi seguendo questa traccia (${TOPICS[t] || t}, ${chapterOf(g[0])}):\n${g.map((q) => "• " + q.question.trim()).join("\n")}`, points: g };
    }
    if (k) return { ...makeVoiceTaskWhole(pool.filter((q) => (k === "sit" ? q.situational : q.topic === "eserciziario")), topics), dur };
  }
  return { ...makeVoiceTaskWhole(pool, topics), dur };
}
function makeVoiceTaskWhole(pool, topics) {
  const byTopic = (ts) => S.questions.filter((q) => ts.includes(q.topic));
  const kinds = [];
  const sit = pool.filter((q) => q.situational);
  if (sit.length) kinds.push("sit");
  const es = pool.filter((q) => q.topic === "eserciziario");
  const fonds = FONDAMENTALI.filter((f) => es.some((q) => f.re.test(q.source)));
  if (es.length) kinds.push("es");
  const plain = [...new Set(pool.filter((q) => !q.situational && q.topic !== "eserciziario").map((q) => q.topic))];
  if (plain.length) kinds.push("topic");
  const kind = pick(kinds);
  if (kind === "sit") {
    const q = pick(sit);
    return {
      topic: q.topic,
      title: caseTitle(q),
      points: keyPoints([[q], byTopic(["errori", "didattica", "eserciziario"])]),
    };
  }
  if (kind === "es") {
    const all = byTopic(["eserciziario"]);
    if (fonds.length) {
      const f = pick(fonds);
      return { topic: "eserciziario", title: `Descrivi agli allievi un esercizio per: ${f.tema}, con obiettivo ed esecuzione.`, points: keyPoints([all.filter((q) => f.re.test(q.source)), all]) };
    }
    return { topic: "eserciziario", title: `Descrivi agli allievi un esercizio per: ${TOPICS.eserciziario}, con obiettivo ed esecuzione.`, points: keyPoints([all]) };
  }
  const t = pick(plain), own = byTopic([t]);
  return { topic: t, title: `Spiega agli allievi: ${TOPICS[t] || t}.`, points: keyPoints(own.length >= 6 ? [own] : [own, byTopic(topics)]) };
}
// Punto chiave da una domanda: risposta giusta + spiegazione + fonte.
const pointText = (q) => `- ${q.options?.[q.answer] ? q.options[q.answer].trim() + ". " : ""}${q.explanation.trim()} (fonte: ${q.source})`;
function voiceMessage(task) {
  const time = task.dur === "breve" ? "\nHo al massimo 1 minuto: valuta anche la sintesi." : task.dur === "completa" ? "\nHo al massimo 5 minuti." : "";
  return `Sei un esaminatore esperto del corso Master Trainer di Nordic Walking.
Ti spiegherò a voce, come davanti a un gruppo di allievi: ${task.title}${time}
Ascoltami senza interrompermi e non rivelarmi i punti chiave prima che io dica 'ho finito'.
Poi dammi un feedback in quattro punti:
1) Contenuto: cosa ho detto bene, cosa ho dimenticato, cosa è impreciso rispetto ai punti chiave. Considera solo i punti pertinenti al compito: non togliere punti per argomenti non richiesti.
2) Chiarezza e didattica: ordine logico, esempi; se le immagini o gli esercizi che uso sono in linea con quelli indicati nei punti chiave, dimmelo; se ne esiste già uno ufficiale diverso, citalo.
3) Linguaggio: elenca ogni intercalare con il numero di volte (es. quindi ×9, ehm ×5, diciamo ×4, cioè ×3, praticamente ×2), poi ripetizioni e frasi troppo lunghe.
4) Un voto da 1 a 10 e un solo consiglio pratico per la prossima prova.
Poi chiedimi se voglio riprovare.
PUNTI CHIAVE:
${task.points.map(pointText).join("\n")}`;
}
// Voto nel feedback dell'IA ("Voto: 8,5 / 10", "8.5/10", "Voto finale: 7"): vale l'ultimo trovato.
function parseScore(t) {
  const num = "(\\d{1,2}(?:[.,]\\d{1,2})?)";
  let m, last = null;
  for (const re of [new RegExp(num + "\\s*/\\s*10(?![\\d.,]*\\d)", "g"), new RegExp("\\bvoto(?:\\s+finale)?\\s*[:=]?\\s*\\**\\s*" + num + "(?![\\d/])", "gi")]) {
    while ((m = re.exec(t))) last = m[1];
    if (last != null) break;
  }
  if (last == null) return null;
  const n = Math.round(+last.replace(",", ".") * 2) / 2;
  return n >= 1 && n <= 10 ? n : null;
}
// task: compito già estratto (ritorno dalla valutazione in-app), altrimenti se ne estrae uno nuovo.
function voiceTask(pool, topics, task) {
  setTitle("Spiega a voce", true); document.onkeydown = null;
  task ||= makeVoiceTask(pool, topics, S.prefs.voiceDur || "breve");
  const msg = voiceMessage(task), dur = task.dur || "intero";
  const top = S.stack[S.stack.length - 1];
  if (top?.[0] === voiceTask) top[1] = [pool, topics, task]; // tornando indietro si ritrova lo stesso compito
  view.innerHTML = `<div class="card">
    <div class="tmodes" id="vdur">${Object.entries(VOICE_DURS).map(([k, v]) => `<button class="chip" data-d="${k}" aria-pressed="${dur === k}">${v}</button>`).join("")}</div>
    <div class="face-label" style="margin-top:14px">Il tuo compito</div>
    <div class="task">${esc(task.title)}</div>
    <div class="grid2"><button class="btn" id="cp">📋 Copia messaggio</button><button class="btn" id="recEval" ${dur === "intero" ? "disabled" : ""}>🎙️ Registra e valuta qui</button></div>
    <p class="small ${dur === "intero" ? "muted" : ""}" id="recInfo">${dur === "intero" ? "Per registrare e valutare qui scegli ⚡ 1 minuto o 📚 5 minuti." : ""}</p>
    <button class="btn secondary block" id="again" style="margin-top:10px">🔄 Altro compito</button>
    <div id="fallback"></div>
    <p class="small muted" style="margin-top:14px">Incolla il messaggio in Claude, Gemini o ChatGPT, avvia la modalità vocale e spiega. Quando hai finito di' 'ho finito'.</p>
    <div class="row">${[["https://claude.ai/new", "Claude"], ["https://gemini.google.com/app", "Gemini"], ["https://chatgpt.com", "ChatGPT"]].map(([u, n]) => `<a class="btn ghost" href="${u}" target="_blank" rel="noopener">${n} ↗</a>`).join("")}</div>
    <p class="small muted">${task.points.length} punti chiave inclusi nel messaggio (non mostrati qui, così non li leggi prima).</p>
  </div>
  <div class="card">
    <h3 style="margin-top:0">Salva il feedback</h3>
    <p class="small muted">Incolla la risposta dell'IA: argomento e compito si aggiungono da soli e la trovi nello storico spiegazioni.</p>
    <label for="fbText">Feedback ricevuto</label><textarea id="fbText" rows="6" maxlength="20000" placeholder="Incolla qui la risposta dell'IA"></textarea>
    <label for="fbScore">Voto (facoltativo)</label><input id="fbScore" type="number" min="1" max="10" step="0.5" inputmode="decimal" placeholder="1-10" style="max-width:140px">
    <p class="small" id="fbInfo"></p>
    <button class="btn block" id="fbSave">Salva</button>
  </div>`;
  let autoScore = true; // il voto letto dal testo non sovrascrive quello scritto a mano
  $("#fbScore").oninput = () => { autoScore = !$("#fbScore").value; };
  $("#fbText").oninput = () => {
    const s = parseScore($("#fbText").value);
    if (s != null && autoScore) { $("#fbScore").value = s; $("#fbInfo").textContent = `Voto ${String(s).replace(".", ",")} letto dal testo.`; }
  };
  $("#fbSave").onclick = async () => {
    const text = $("#fbText").value.trim(), sc = $("#fbScore"), info = $("#fbInfo");
    const score = sc.value === "" ? null : sc.valueAsNumber;
    info.className = "small dlg-err";
    if (!text && score == null) { info.textContent = "Incolla il feedback o inserisci un voto."; return; }
    if (score != null && (!(score >= 1 && score <= 10) || !sc.checkValidity())) { info.textContent = "Il voto va da 1 a 10, a passi di 0,5."; return; }
    if (!navigator.onLine) { info.textContent = "Serve la connessione per salvare il feedback."; return; }
    const btn = $("#fbSave"); btn.disabled = true; info.textContent = "";
    try {
      await userRpc("quiz_feedback_add", { p_topic: task.topic, p_task: task.title, p_score: score, p_feedback: text });
      sc.value = ""; $("#fbText").value = ""; autoScore = true;
      info.className = "small saved"; info.textContent = "✓ Feedback salvato"; toast("Feedback salvato");
    } catch (e) { if (e.message !== CANCELLED) info.textContent = e.message; }
    finally { btn.disabled = false; }
  };
  const showFallback = () => {
    $("#fallback").innerHTML = `<p class="small muted" style="margin-top:12px">Copia non riuscita: seleziona il testo qui sotto e copialo.</p><textarea id="msg" readonly rows="10">${esc(msg)}</textarea>`;
    const ta = $("#msg"); ta.focus(); ta.select();
  };
  $("#cp").onclick = async () => {
    try { await navigator.clipboard.writeText(msg); toast("Messaggio copiato ✓"); } catch { showFallback(); }
  };
  $("#again").onclick = () => { voiceTask(pool, topics); scrollTo(0, 0); };
  $("#vdur").onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b || b.dataset.d === dur) return;
    S.prefs = { ...S.prefs, voiceDur: b.dataset.d }; store.set("prefs", S.prefs);
    voiceTask(pool, topics);
  };
  $("#recEval").onclick = async () => {
    if (!S.token) {
      $("#recInfo").innerHTML = `Accedi con il tuo PIN per la valutazione in-app. <a href="#" id="recLogin">Accedi</a>`;
      $("#recLogin").onclick = async (e) => { e.preventDefault(); if (await requireToken()) $("#recEval").click(); };
      return;
    }
    if (!store.get("voiceConsent", null) && !(await voicePrivacy())) return;
    go(voiceRecord, task, dur, { pool, topics });
  };
}

/* ---------- spiega a voce: valutazione in-app (Gemini, tramite la funzione quiz-voice-eval) ---------- */
const EVAL_KINDS = {
  breve: { label: "⚡ Risposta breve", sec: 60, desc: "Max 1 minuto: conta anche la sintesi, vai dritto al punto." },
  completa: { label: "📚 Spiegazione completa", sec: 300, desc: "Max 5 minuti: completezza, ordine logico e chiarezza." },
};
const EVAL_MIN_SEC = 5;
const EVAL_ERRORS = {
  limite_giornaliero: "Hai usato le 10 valutazioni di oggi. Riprova domani o usa il messaggio da copiare.",
  quota_gemini_esaurita: "Il servizio gratuito è momentaneamente esaurito. Riprova più tardi o usa il messaggio da copiare.",
  sessione_non_valida: "Sessione scaduta: accedi di nuovo con il PIN.",
  cambia_pin_prima: ERRORS.cambia_pin_prima,
  audio_troppo_grande: "Registrazione non valida, riprova.",
  audio_troppo_lungo: "Registrazione non valida, riprova.",
  formato_audio_non_supportato: "Registrazione non valida, riprova.",
};
// Avviso privacy: al primo uso e da "Rivedi avviso privacy". Risolve true con "Accetto".
function voicePrivacy() {
  return new Promise((res) => dialog(`<h2>Valutazione vocale</h2>
    <p>Per valutare la tua spiegazione, la registrazione viene inviata a Google Gemini nella versione gratuita.</p>
    <p>Google potrebbe usare l'audio per migliorare i propri servizi, quindi non dire dati personali durante la registrazione.</p>
    <p class="small muted">Puoi sempre usare in alternativa il metodo del messaggio da copiare.</p>`,
    () => { store.set("voiceConsent", Date.now()); res(true); },
    { ok: "Accetto", cancel: "Non ora", onCancel: () => { store.del("voiceConsent"); res(false); } }));
}
// Registratore: audio/mp4 con MediaRecorder se supportato, altrimenti PCM 16 kHz mono convertito in WAV (niente webm).
async function startRecorder(onLevel) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  an.fftSize = 512; src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let raf = 0, closed = false;
  const meter = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); onLevel(Math.min(1, m / 64)); raf = requestAnimationFrame(meter); };
  meter();
  let mr = null, proc = null; const chunks = [], pcm = [];
  if (window.MediaRecorder && MediaRecorder.isTypeSupported?.("audio/mp4")) {
    mr = new MediaRecorder(stream, { mimeType: "audio/mp4" });
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.start(1000);
  } else {
    proc = ctx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = (e) => pcm.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(proc); proc.connect(ctx.destination); // l'uscita resta muta: serve solo a far girare il nodo
  }
  const close = () => {
    if (closed) return; closed = true;
    cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop());
    try { proc?.disconnect(); } catch {}
    ctx.close().catch(() => {});
  };
  return {
    stop: () => new Promise((res) => {
      if (mr) { mr.onstop = () => { close(); res(new Blob(chunks, { type: "audio/mp4" })); }; mr.stop(); }
      else { const rate = ctx.sampleRate; close(); res(wavBlob(pcm, rate)); }
    }),
    cancel: () => { if (mr && mr.state !== "inactive") { mr.onstop = null; try { mr.stop(); } catch {} } close(); },
  };
}
function wavBlob(chunks, rate) {
  const len = chunks.reduce((n, c) => n + c.length, 0), ratio = rate / 16000, n = Math.floor(len / ratio);
  const all = new Float32Array(len); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (p, s) => [...s].forEach((ch, i) => dv.setUint8(p + i, ch.charCodeAt(0)));
  str(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 16000, true);
  dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { // ricampionamento a 16 kHz con media dei campioni
    const a = Math.floor(i * ratio), b = Math.min(len, Math.floor((i + 1) * ratio));
    let s = 0; for (let j = a; j < b; j++) s += all[j];
    const v = Math.max(-1, Math.min(1, b > a ? s / (b - a) : all[Math.min(a, len - 1)]));
    dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([dv], { type: "audio/wav" });
}
async function sendVoiceEval(task, kind, clip) {
  const fd = new FormData();
  fd.append("token", S.token || ""); fd.append("kind", kind);
  if (task.questionId) fd.append("question_id", task.questionId);
  fd.append("topic", task.topic || ""); fd.append("task", task.title.slice(0, 2000));
  if (task.points?.length) fd.append("points", task.points.map(pointText).join("\n").slice(0, 4000));
  fd.append("duration", String(clip.sec));
  fd.append("audio", clip.blob, clip.blob.type === "audio/wav" ? "spiegazione.wav" : "spiegazione.m4a");
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/quiz-voice-eval`, {
    method: "POST", headers: { apikey: CFG.supabaseKey, Authorization: `Bearer ${CFG.supabaseKey}` }, body: fd,
  });
  let data = null; try { data = await r.json(); } catch {}
  if (!r.ok || !data || data.error) throw new Error((data && data.error) || "errore_server");
  return data;
}
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function voiceRecord(task, kind, ctx) {
  const K = EVAL_KINDS[kind];
  setTitle(K.label.replace(/^\S+ /, ""), true); document.onkeydown = null;
  let rec = null, clip = null, alive = true, timer = null;
  const busy = (msg) => { S.inProgress = !!msg; S.leaveMsg = msg || null; };
  const dropClip = () => { if (clip?.url) URL.revokeObjectURL(clip.url); clip = null; };
  voiceCleanup = () => { alive = false; clearInterval(timer); rec?.cancel(); rec = null; dropClip(); busy(null); keepAwake(false); };
  const taskBox = `<div class="face-label">Il tuo compito · ${esc(K.label)}</div><div class="task">${esc(task.title)}</div>`;

  function ready(note = "") {
    busy(null);
    view.innerHTML = `<div class="card">${taskBox}
      <p class="small muted">Hai al massimo <b>${fmtClock(K.sec)}</b>. ${esc(K.desc)}</p>
      ${note ? `<p class="vnote">${esc(note)}</p>` : ""}
      <button class="btn block big-btn" id="rgo" style="margin-top:12px">● Registra</button>
      <p class="small muted" id="eused" style="margin-top:10px"></p></div>`;
    $("#rgo").onclick = start;
    userRpc("quiz_voice_list").then((r) => { if ($("#eused")) $("#eused").textContent = `Valutazioni usate oggi: ${r.used_today}/${r.daily_limit}`; }).catch(() => {});
  }
  async function start() {
    $("#rgo").disabled = true;
    let r;
    try { r = await startRecorder((lv) => { const el = $("#rlv"); if (el) el.style.width = Math.round(lv * 100) + "%"; }); }
    catch (e) {
      if (!alive) return;
      return ready(/NotAllowed|Permission|Security/i.test(e?.name || e?.message)
        ? "Microfono bloccato. Consentilo: tocca il lucchetto accanto all'indirizzo (oppure Impostazioni del browser → Impostazioni sito → Microfono), scegli Consenti e riprova."
        : "Non riesco ad accedere al microfono su questo dispositivo.");
    }
    if (!alive) return r.cancel();
    rec = r; busy("Interrompere la registrazione? Verrà persa."); keepAwake(true); // lo schermo spento fermerebbe la registrazione
    const t0 = Date.now();
    view.innerHTML = `<div class="card">${taskBox}
      <div class="countdown" id="rcd">${fmtClock(K.sec)}</div>
      <div class="bar neutral level"><i id="rlv" style="width:0%"></i></div>
      <button class="btn block big-btn" id="rstop" style="margin-top:16px">■ Ho finito</button></div>`;
    const finish = async (timeUp) => {
      clearInterval(timer); if (!rec) return;
      const r2 = rec; rec = null; keepAwake(false);
      const sec = Math.min(K.sec, Math.round((Date.now() - t0) / 1000));
      const blob = await r2.stop();
      if (!alive) return;
      if (timeUp) toast("Tempo scaduto");
      clip = { blob, sec, url: URL.createObjectURL(blob) };
      recorded();
    };
    timer = setInterval(() => {
      const left = Math.max(0, K.sec - (Date.now() - t0) / 1000), el = $("#rcd");
      if (el) { el.textContent = fmtClock(Math.ceil(left)); el.classList.toggle("low", left <= 10); }
      if (!left) finish(true);
    }, 250);
    $("#rstop").onclick = () => finish(false);
  }
  function recorded() {
    busy(null);
    const short = clip.sec < EVAL_MIN_SEC;
    view.innerHTML = `<div class="card">${taskBox}
      <p>Registrazione di <b>${fmtClock(clip.sec)}</b>.</p>
      ${short ? `<p class="vnote">Registrazione troppo breve: rifalla (almeno ${EVAL_MIN_SEC} secondi).</p>` : ""}
      <audio controls src="${clip.url}" style="width:100%;margin:8px 0"></audio>
      <div class="grid2"><button class="btn secondary" id="rredo">↺ Rifai</button><button class="btn" id="rsend" ${short ? "disabled" : ""}>Invia per la valutazione</button></div>
      <p class="small muted" style="margin-top:8px">Rifare non consuma valutazioni.</p></div>`;
    $("#rredo").onclick = () => { dropClip(); ready(); };
    $("#rsend").onclick = send;
  }
  async function send() {
    busy("La valutazione è in corso: se esci ora, il risultato lo ritrovi poi nello Storico spiegazioni. Uscire?");
    view.innerHTML = `<div class="card empty"><div class="spinner"></div><p><b>Sto ascoltando la tua spiegazione…</b></p><p class="small">Può richiedere da 10 a 40 secondi.</p></div>`;
    let r;
    try { r = await sendVoiceEval(task, kind, clip); }
    catch (e) {
      if (!alive) return;
      busy(null);
      const code = String(e.message || ""), relog = /sessione_non_valida|cambia_pin_prima/.test(code);
      if (relog) setToken(null);
      const msg = EVAL_ERRORS[code] || "Valutazione non riuscita. La registrazione è ancora qui: puoi riprovare.";
      const invalid = /^audio_|formato_audio/.test(code), limit = code === "limite_giornaliero";
      view.innerHTML = `<div class="card">${taskBox}<p class="vnote">${esc(msg)}</p>
        <audio controls src="${clip.url}" style="width:100%;margin:8px 0"></audio>
        <div class="grid2"><button class="btn secondary" id="rredo">↺ Rifai</button>
        ${limit || invalid ? "" : `<button class="btn" id="rretry">${relog ? "Accedi e riprova" : "Riprova l'invio"}</button>`}</div></div>`;
      $("#rredo").onclick = () => { dropClip(); ready(); };
      if ($("#rretry")) $("#rretry").onclick = async () => { if (relog && !(await requireToken())) return; send(); };
      return;
    }
    if (!alive) return;
    busy(null);
    renderVoiceEval({ ...r, kind, duration_sec: clip.sec }, {
      retry: () => { dropClip(); ready(); scrollTo(0, 0); },
      other: () => voiceAnotherTask(ctx),
      close: () => back(), // torna al compito
    });
  }
  ready();
}
// Nuovo compito con gli stessi filtri: si torna alla schermata del compito (se c'è) estraendone un altro.
function voiceAnotherTask(ctx) {
  stopVoice();
  const i = S.stack.map((x) => x[0]).lastIndexOf(voiceTask);
  if (i < 0) return go(voiceTask, ctx.pool, ctx.topics);
  S.stack.length = i + 1; S.stack[i][1] = [ctx.pool, ctx.topics];
  voiceTask(ctx.pool, ctx.topics); scrollTo(0, 0);
}
// Trascrizione: [[intercalare]] in rosso grassetto, [pausa] in grigio. Se Gemini non ha segnato gli intercalari
// con le doppie parentesi, si evidenziano le parole del suo elenco intercalari (parole intere, anche accentate).
function fmtTranscript(t, words = []) {
  let h = esc(t);
  if (/\[\[.+?\]\]/.test(h)) h = h.replace(/\[\[(.+?)\]\]/g, '<b class="filler">$1</b>');
  else if (words.length) {
    const alt = words.map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|");
    h = h.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${alt})(?![\\p{L}\\p{N}])`, "giu"), '<b class="filler">$1</b>');
  }
  return h.replace(/\[pausa\]/gi, '<span class="pause">[pausa]</span>');
}
// Unifica la risposta della funzione e le voci di quiz_voice_list.
function normEval(x) {
  const r = { ...(x.result || {}), ...x };
  let fillers = r.fillers && typeof r.fillers === "object" && !Array.isArray(r.fillers) ? r.fillers : null;
  if (!fillers) { fillers = {}; (r.intercalari || []).forEach((f) => { if (f?.parola) fillers[String(f.parola).toLowerCase()] = +f.volte || 0; }); }
  const list = (a) => (Array.isArray(a) ? a.filter(Boolean) : []);
  return {
    score: r.score ?? r.voto, kind: r.kind, giudizio: r.giudizio || "", transcript: r.transcript || r.trascrizione || "",
    fillers: Object.entries(fillers).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]),
    forti: list(r.punti_forti), migliorare: list(r.da_migliorare), mancanti: list(r.punti_mancanti), errori: list(r.errori_tecnici),
    sintesi: r.sintesi || "", duration: +r.duration_sec || 0,
  };
}
function renderVoiceEval(x, { retry, other, close }) {
  setTitle("Valutazione", true); document.onkeydown = null;
  const e = normEval(x), tot = e.fillers.reduce((a, [, n]) => a + n, 0);
  const cls = e.score >= 8 ? "pass" : e.score >= 6 ? "mid" : "fail";
  const ul = (title, a) => (a.length ? `<h3>${title}</h3><ul class="eval-list">${a.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "");
  view.innerHTML = `<div class="card" style="text-align:center">
      <div class="small muted">${e.kind === "breve" ? EVAL_KINDS.breve.label : EVAL_KINDS.completa.label}${e.duration ? " · " + fmtClock(e.duration) : ""}</div>
      <div class="big ${cls}">${fmtScore(e.score)}/10</div>
      ${e.giudizio ? `<p>${esc(e.giudizio)}</p>` : ""}</div>
    <div class="card"><h3 style="margin-top:0">Intercalari: ${tot}</h3>
      ${tot ? `<div class="chips">${e.fillers.map(([w, n]) => `<span class="tag filler-tag">${esc(w)} ×${n}</span>`).join("")}</div>` : `<p class="small muted">Nessun intercalare: ottimo!</p>`}</div>
    <div class="card">${ul("Punti forti", e.forti)}${ul("Da migliorare", e.migliorare)}${ul("Punti mancanti", e.mancanti)}${ul("Errori tecnici", e.errori)}
      ${e.kind === "breve" && e.sintesi ? `<h3>Sintesi</h3><p>${esc(e.sintesi)}</p>` : ""}</div>
    <details class="card hist" open><summary><b>Trascrizione</b></summary><div class="transcript">${fmtTranscript(e.transcript, e.fillers.map(([w]) => w)) ||'<span class="muted">(vuota)</span>'}</div></details>
    <div class="grid2"><button class="btn secondary" id="erty">↺ Riprova la stessa domanda</button><button class="btn secondary" id="eoth">🔄 Altra domanda</button></div>
    <button class="btn block" id="ecls" style="margin-top:10px">Chiudi</button>`;
  $("#erty").onclick = retry; $("#eoth").onclick = other; $("#ecls").onclick = close;
  scrollTo(0, 0);
}

/* ---------- motore domande ---------- */
function record(q, ok, mode) {
  const s = (S.stats[q.id] ||= { seen: 0, correct: 0, streak: 0, open: false });
  s.seen++; if (ok) { s.correct++; s.streak++; } else { s.streak = 0; s.open = true; }
  if (s.open && s.streak >= 2) s.open = false;
  saveStats();
}
function shuffledView(q) {
  const order = shuffle(q.options.map((_, i) => i));
  return { order, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}
function qHeader(q) {
  return `<div class="qmeta"><span class="tag">${esc(TOPICS[q.topic] || q.topic)}</span><span class="tag l${q.level}">${LEVELS[q.level]}</span>${q.status === "da_validare" ? '<span class="tag val">da validare</span>' : ""}</div>`;
}
function runQuiz(st) {
  st.i ??= 0; st.ok ??= 0; st.answers ??= [];
  const exam = st.mode === "exam";
  setTitle(exam ? "Simulazione esame" : st.review ? "Ripassa i miei errori" : st.today ? "Allenati oggi" : "Allenamento", true);
  S.inProgress = true;
  if (st.i >= st.list.length) return exam ? examResult(st) : endQuiz(st);
  const q = st.list[st.i]; const v = (st.cur ||= shuffledView(q));
  view.innerHTML = `
  <div class="progress"><span>Domanda ${st.i + 1} di ${st.list.length}</span>${exam ? `<span class="timer" id="tm"></span>` : `<span>✔ ${st.ok}</span>`}</div>
  <div class="bar neutral" style="margin-bottom:14px"><i style="width:${(st.i / st.list.length) * 100}%"></i></div>
  <div class="card">
    ${qHeader(q)}
    <div class="question">${esc(q.question)}</div>
    ${reviewLine(st, q)}
    <div class="opts">${v.options.map((o, i) => `<button class="opt" data-i="${i}"><span class="k">${KEYS[i]}</span><span>${esc(o)}</span></button>`).join("")}</div>
    <div id="fb"></div>
  </div>
  <div class="row end"><button class="btn ghost" id="rep">⚠️ Segnala un errore</button></div>
  <p class="small muted kbd-hint">Tastiera: A-D per rispondere, Invio per proseguire.</p>`;
  if (exam) tick(st);
  $("#rep").onclick = () => reportDialog(q);
  const choose = (i) => {
    if (st.done) return; st.done = true;
    const ok = i === v.answer; if (ok) st.ok++;
    st.answers.push({ q, chosen: v.order[i], ok });
    record(q, ok, st.mode);
    if (exam) { next(); return; }
    view.querySelectorAll(".opt").forEach((b) => { b.disabled = true; const bi = +b.dataset.i; if (bi === v.answer) b.classList.add("right"); else if (bi === i) b.classList.add("wrong"); });
    $("#fb").innerHTML = `<div class="explain ${ok ? "" : "ko"}"><div class="verdict">${ok ? "✅ Esatto!" : "❌ Non è corretto. Risposta giusta: " + KEYS[v.answer]}</div>${esc(q.explanation)}<div class="src">📖 ${esc(q.source)}</div></div>
      <button class="btn block" id="nx" style="margin-top:12px">${st.i + 1 < st.list.length ? "Avanti →" : "Vedi il risultato"}</button>`;
    $("#nx").onclick = next; $("#nx").focus();
  };
  const next = () => { st.i++; st.done = false; st.cur = null; runQuiz(st); scrollTo(0, 0); };
  view.querySelectorAll(".opt").forEach((b) => (b.onclick = () => choose(+b.dataset.i)));
  document.onkeydown = (e) => {
    if ($("#dlg").open) return;
    const k = e.key.toUpperCase();
    if (!st.done && KEYS.includes(k) && k.length === 1) choose(KEYS.indexOf(k));
    else if (st.done && e.key === "Enter" && $("#nx")) { e.preventDefault(); next(); }
  };
}
function endQuiz(st) {
  stopVoice(); S.inProgress = false; document.onkeydown = null;
  const n = st.answers.length, pct = Math.round((st.ok / n) * 100); // interrotto con "stop": contano le domande affrontate
  setTitle(st.review ? "Ripassa i miei errori" : st.today ? "Allenati oggi" : st.mode === "quiz_voce" ? "Quiz a voce" : "Allenamento", true);
  const weak = st.today && (st.weak || []).find((t) => S.questions.some((q) => q.topic === t));
  // imparate: erano a 2 giuste di fila e in questo ripasso sono arrivate a 3
  const learned = st.review ? st.answers.filter((a) => a.ok && (st.review[a.q.id]?.streak ?? 0) >= 2).length : 0;
  view.innerHTML = `<div class="card" style="text-align:center"><h2>${st.stopped ? "Quiz interrotto" : "Fine sessione"}</h2><div class="big ${pct >= 80 ? "pass" : pct >= 60 ? "" : "fail"}">${pct}%</div><p>${st.ok} risposte giuste su ${n}${st.stopped ? ` (${n} di ${st.list.length} domande affrontate)` : ""}</p>
  ${st.review ? `<p><b>Imparate in questo ripasso: ${learned}</b></p>` : ""}
  <p class="small muted" id="saveNote"></p></div>
  ${weak ? `<div class="card" id="weakBox"><p>Vuoi fare una spiegazione a voce su <b>${esc(TOPICS[weak] || weak)}</b>?</p>
    <p class="small muted">È l'argomento dove sbagli di più: una prova breve da 1 minuto.</p>
    <div class="grid2"><button class="btn" id="weakGo">🎙️ Sì, spiega a voce</button><button class="btn secondary" id="weakNo">No, grazie</button></div></div>` : ""}
  ${wrongList(st)}
  <div class="grid2"><button class="btn secondary" id="h">Torna alla home</button><button class="btn" id="again">Nuova sessione</button></div>`;
  $("#h").onclick = home; $("#again").onclick = () => { S.stack.pop(); const p = S.stack[S.stack.length - 1]; p ? p[0](...p[1]) : home(); };
  if (weak) {
    $("#weakNo").onclick = () => $("#weakBox").remove();
    $("#weakGo").onclick = () => { const pool = S.questions.filter((q) => q.topic === weak); go(voiceTask, pool, [weak], makeVoiceTask(pool, [weak], "breve")); };
  }
  statsUpdate(st); saveResult(st);
}
/* ---------- risultati salvati (solo con l'accesso allo storico) ---------- */
const RESULT_MODES = { train: "quiz", exam: "simulazione", quiz_voce: "quiz_voce", simulazione_voce: "simulazione_voce" };
async function saveResult(st) {
  const mode = RESULT_MODES[st.mode], n = st.answers.length;
  if (!mode || !n || st.saved) return;
  const note = (html) => { const el = $("#saveNote"); if (el) el.innerHTML = html; };
  if (!S.token) {
    note(`Accedi con il tuo PIN per salvare i risultati nello storico. <a href="#" id="saveLogin">Accedi e salva</a>`);
    $("#saveLogin").onclick = async (e) => { e.preventDefault(); if (await requireToken()) saveResult(st); };
    return;
  }
  note("Salvataggio del risultato…");
  const exam = mode === "simulazione" || mode === "simulazione_voce";
  try {
    await rpc("quiz_result_add", {
      p_token: S.token, p_mode: mode, p_topic: exam ? "tutti" : st.topic || "tutti", p_total: n, p_correct: st.ok,
      p_passed: exam ? st.ok / n >= CFG.passThreshold : null,
      p_wrong_ids: [...new Set(st.answers.filter((a) => !a.ok).map((a) => a.q.id))],
    });
    st.saved = true; note(`<span class="saved">✓ Risultato salvato</span> in “I miei risultati”.`);
  } catch (e) {
    if (/sessione_non_valida|cambia_pin_prima|uuid/i.test(e.message)) { setToken(null); return saveResult(st); }
    note(!navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(e.message) ? "Risultato non salvato (connessione assente)." : "Risultato non salvato: " + esc(errMsg(e)));
  }
}
function wrongList(st) {
  const w = st.answers.filter((a) => !a.ok);
  if (!w.length) return "";
  return `<details ${w.length <= 5 ? "open" : ""}><summary>Da rivedere (${w.length})</summary><div class="card">${w.map((a) => `<div class="list-item"><div style="font-weight:600">${esc(a.q.question)}</div>
    <div class="small" style="color:var(--ko)">Tua risposta: ${a.chosen == null ? "nessuna" : esc(a.q.options[a.chosen])}</div>
    <div class="small" style="color:var(--ok)">Corretta: ${esc(a.q.options[a.q.answer])}</div>
    <div class="small muted">${esc(a.q.explanation)} <i>(${esc(a.q.source)})</i></div></div>`).join("")}</div></details>`;
}

/* ---------- esame ---------- */
let timerH = null;
function stopTimer() { clearInterval(timerH); timerH = null; document.onkeydown = null; }
function examIntro() {
  setTitle("Simulazione esame", true);
  const pool = S.questions.filter((q) => q.status === "verificata");
  view.innerHTML = `<div class="card"><h2>Simulazione d'esame</h2>
    <p>${CFG.examQuestions} domande casuali da tutti gli argomenti, solo domande verificate.</p>
    <p>Hai <b>${CFG.examMinutes} minuti</b>. Le soluzioni compaiono alla fine.</p>
    <p>Per superarla serve almeno <b>${Math.round(CFG.passThreshold * 10)}/10</b>, cioè l'${Math.round(CFG.passThreshold * 100)}%, come per il test finale del Tecnico di 3° livello (Regolamento generale, art. 16).</p>
    <h3>Come vuoi farla</h3>
    <div class="tmodes" id="em">${[["", "📝 Normale"], ["voice", "🎙️ A voce"]].map(([k, v]) => `<button class="chip" data-em="${k}" aria-pressed="${!!S.prefs.examVoice === !!k}">${v}</button>`).join("")}</div>
    <button class="btn block" id="go" style="margin-top:12px">Inizia la simulazione</button></div>`;
  let examVoice = !!S.prefs.examVoice;
  $("#em").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; examVoice = !!b.dataset.em; $("#em").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b)); };
  $("#go").onclick = () => {
    S.prefs = { ...S.prefs, examVoice }; store.set("prefs", S.prefs);
    // un po' di tutto: estrazione bilanciata per argomento
    const byT = {}; shuffle(pool).forEach((q) => (byT[q.topic] ||= []).push(q));
    const list = []; const keys = shuffle(Object.keys(byT));
    while (list.length < Math.min(CFG.examQuestions, pool.length)) for (const k of keys) { if (byT[k].length && list.length < CFG.examQuestions) list.push(byT[k].pop()); }
    S.stack.pop();
    if (examVoice) return go(voiceQuizStart, { list: shuffle(list), mode: "simulazione_voce", topic: "tutti" }); // il tempo parte da "Inizia"
    go(runQuiz, { list: shuffle(list), mode: "exam", topic: "tutti", end: Date.now() + CFG.examMinutes * 60000 });
  };
}
function tick(st) {
  clearInterval(timerH);
  const draw = () => {
    const left = Math.max(0, st.end - Date.now()); const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    const el = $("#tm"); if (el) { el.textContent = `⏱ ${m}:${String(s).padStart(2, "0")}`; el.classList.toggle("low", left < 120000); }
    if (!left) { clearInterval(timerH); toast("Tempo scaduto!"); st.list.slice(st.i).forEach((q) => st.answers.push({ q, chosen: null, ok: false, timeout: true })); st.i = st.list.length; examResult(st); }
  };
  draw(); timerH = setInterval(draw, 1000);
}
function examResult(st) {
  stopVoice(); stopTimer(); S.inProgress = false;
  setTitle(st.mode === "simulazione_voce" ? "Simulazione a voce" : "Simulazione esame", true);
  const n = st.answers.length, pct = Math.round((st.ok / n) * 100), pass = st.ok / n >= CFG.passThreshold;
  S.history.push({ at: Date.now(), n, ok: st.ok, pct }); store.set("history", S.history.slice(-50));
  const byT = {}; st.answers.forEach((a) => { const t = (byT[a.q.topic] ||= { n: 0, ok: 0 }); t.n++; if (a.ok) t.ok++; });
  view.innerHTML = `<div class="card" style="text-align:center"><h2>${pass ? "🎉 Superata!" : "Non ancora superata"}</h2>
    <div class="big ${pass ? "pass" : "fail"}">${st.ok}/${n}</div><p>${pct}% · voto ${(st.ok / n * 10).toFixed(1)}/10 · soglia ${Math.round(CFG.passThreshold * 10)}/10</p>
    ${st.stopped ? `<p class="small muted">Interrotta: ${n} di ${st.list.length} domande affrontate.</p>` : ""}<p class="small muted" id="saveNote"></p></div>
    <h3>Per argomento</h3><div class="card">${Object.entries(byT).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n).map(([k, t]) =>
      `<div class="row small"><span>${esc(TOPICS[k] || k)}</span><span class="spacer"></span><b>${t.ok}/${t.n}</b></div>`).join("")}</div>
    ${wrongList(st)}
    <div class="grid2"><button class="btn secondary" id="h">Torna alla home</button><button class="btn" id="again">Nuova simulazione</button></div>`;
  $("#h").onclick = home; $("#again").onclick = () => { S.stack = [[home, []]]; go(examIntro); };
  statsUpdate(st); saveResult(st);
}

/* ---------- ripassa i miei errori (statistiche per domanda sul server) ---------- */
// A fine sessione a punteggio: una voce per domanda affrontata (saltata = sbagliata). Solo da loggati, errori silenziosi.
function statsUpdate(st) {
  if (!S.token || st.statsSent || !st.answers?.length) return;
  st.statsSent = true;
  const seen = new Map();
  st.answers.forEach((a) => { if (!a.timeout && !seen.has(a.q.id)) seen.set(a.q.id, a.ok); }); // a tempo scaduto: non affrontate
  if (!seen.size) return;
  S.statsPending = rpc("quiz_stats_update", { p_token: S.token, p_answers: [...seen].map(([id, ok]) => ({ id, ok })) }).catch(() => {});
}
const reviewLine = (st, q) => {
  const x = st.review?.[q.id]; if (!x) return "";
  return `<p class="small muted review-line">Sbagliata ${x.wrong} ${x.wrong === 1 ? "volta" : "volte"} · giuste di fila ${x.streak}/3</p>`;
};
async function reviewCounter(el) {
  if (!navigator.onLine) return;
  try {
    await S.statsPending;
    const r = await rpc("quiz_review_list", { p_token: S.token, p_limit: 1 });
    if (el.isConnected) el.textContent = `Da ripassare: ${r.pending} · Imparate: ${r.mastered}`;
  } catch {}
}
async function smartReviewPage() {
  setTitle("Ripassa i miei errori", true);
  if (!navigator.onLine) { view.innerHTML = `<div class="card empty">📡 Il ripasso dei tuoi errori richiede la connessione.</div>`; return; }
  view.innerHTML = `<div class="card empty">Caricamento…</div>`;
  let r;
  try { await S.statsPending; r = await userRpc("quiz_review_list", { p_limit: 20 }); }
  catch (e) {
    if (S.stack[S.stack.length - 1]?.[0] !== smartReviewPage) return;
    if (e.message === CANCELLED) return back();
    view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return;
  }
  if (S.stack[S.stack.length - 1]?.[0] !== smartReviewPage) return;
  const info = {}; (r.items || []).forEach((x) => (info[x.id] = x));
  const list = shuffle(S.questions.filter((q) => info[q.id])); // solo le domande ancora attive
  const counts = `<div class="grid2 stats"><div><div class="big">${r.pending}</div><div class="small muted">da ripassare</div></div>
    <div><div class="big pass">${r.mastered}</div><div class="small muted">imparate</div></div></div>`;
  if (!list.length) { view.innerHTML = `<div class="card">${counts}</div><div class="card empty">Nessuna domanda da ripassare: ottimo lavoro! 💪</div>`; return; }
  view.innerHTML = `<div class="card">${counts}
    <p class="small muted" style="margin-top:12px">Qui trovi le domande che hai sbagliato in quiz e simulazioni. Una domanda è imparata quando la indovini 3 volte di fila, in sessioni diverse; se la sbagli di nuovo torna in lista.</p>
    <button class="btn block big-btn" id="sgo" style="margin-top:12px">📝 Inizia il ripasso (${list.length} domande)</button>
    <button class="btn secondary block" id="svoice" style="margin-top:10px">🎙️ Ripasso a voce</button></div>`;
  $("#sgo").onclick = () => go(runQuiz, { list, mode: "train", topic: "Ripasso errori", review: info });
  $("#svoice").onclick = () => go(voiceQuizStart, { list, mode: "quiz_voce", topic: "Ripasso errori", review: info });
}

/* ---------- allenati oggi (piano personalizzato dal server) ---------- */
function todayDialog() {
  let n = [10, 20, 30].includes(S.prefs.todayN) ? S.prefs.todayN : 10, how = S.prefs.todayHow === "voce" ? "voce" : "quiz";
  const chips = (id, items, cur) => `<div class="chips" id="${id}">${items.map(([l, v]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join("")}</div>`;
  dialog(`<h2>⭐ Allenati oggi</h2>
    <h3>Quante domande?</h3>${chips("tdN", [["10", 10], ["20", 20], ["30", 30]], n)}
    <h3>Come?</h3>${chips("tdH", [["📝 Quiz normale", "quiz"], ["🎙️ Quiz a voce", "voce"]], how)}`,
    async () => {
      S.prefs = { ...S.prefs, todayN: n, todayHow: how }; store.set("prefs", S.prefs);
      setTimeout(() => todayStart(n, how)); // dopo la chiusura della finestra
    }, { ok: "Inizia" });
  const pickChip = (id, set) => ($("#" + id).onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b) return; set(b.dataset.v);
    $("#" + id).querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
  });
  pickChip("tdN", (v) => (n = +v)); pickChip("tdH", (v) => (how = v));
}
async function todayStart(n, how) {
  let list = [], weak = [], planned = false;
  if (S.token && navigator.onLine) {
    view.innerHTML = `<div class="card empty"><div class="spinner"></div><p>Preparo il tuo allenamento…</p></div>`;
    try {
      await S.statsPending;
      const r = await userRpc("quiz_daily_plan", { p_size: n });
      const byId = new Map(S.questions.map((q) => [q.id, q]));
      list = (r?.ids || []).map((id) => byId.get(id)).filter(Boolean); // solo le domande presenti sul dispositivo
      weak = r?.weak_topics || []; planned = true;
    } catch (e) {
      if (e.message === CANCELLED) return home();
      toast("Piano personalizzato non disponibile: domande casuali.");
    }
  } else if (!S.token) toast("Accedi con il PIN: l'allenamento si adatta ai tuoi errori");
  if (!planned || !list.length) list = shuffle(S.questions).slice(0, n); // se ce ne sono meno di n, quelle che ci sono
  if (!list.length) { toast("Nessuna domanda disponibile: tocca ⟳ Aggiorna."); return home(); }
  const st = { list: shuffle(list), mode: how === "voce" ? "quiz_voce" : "train", topic: "Allenati oggi", today: true, weak };
  S.stack = [[home, []]];
  how === "voce" ? go(voiceQuizStart, st) : go(runQuiz, st);
}

/* ---------- quiz a voce ---------- */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const hasTTS = () => "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const SILENCE_MS = 60000; // quanto si riascolta in silenzio prima di chiedere di toccare
// Segnale "parla ora": tono breve con Web Audio (il contesto va creato da un tocco: vedi «Inizia»).
let beepCtx = null;
function beep(silent) {
  try {
    beepCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    beepCtx.resume?.().catch(() => {});
    if (silent) return;
    const o = beepCtx.createOscillator(), gn = beepCtx.createGain(), t = beepCtx.currentTime;
    o.frequency.value = 880;
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.25, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(gn); gn.connect(beepCtx.destination); o.start(t); o.stop(t + 0.18);
  } catch {}
}
const NUM_WORDS = ["uno", "due", "tre", "quattro", "cinque", "sei"];
const VOICE_NUMS = [
  ["uno", "1", "prima", "primo", "a"], ["due", "2", "seconda", "secondo", "b", "bi"], ["tre", "3", "terza", "terzo", "c", "ci"],
  ["quattro", "4", "quarta", "quarto", "d", "di"], ["cinque", "5", "quinta", "quinto", "e"], ["sei", "6", "sesta", "sesto", "f", "effe"],
];
const VOICE_LETTERS = new Set(["a", "b", "bi", "c", "ci", "d", "di", "e", "f", "effe"]);
const VOICE_STOPWORDS = new Set("della delle degli dello dalla dalle dagli sono come anche quando quale quali questo questa quello quella perche sempre molto nella nelle negli tutti tutte essere".split(" "));
const VOICE_RATES = [["Lenta", 0.85], ["Normale", 1], ["Veloce", 1.2]];
const voicePrefs = () => ({ rate: 1, readOpts: true, readExpl: true, voice: "", answerMode: "numero", ...store.get("voiceprefs", {}) });
// Come si risponde nel quiz a voce: il numero (predefinito), leggendo la risposta, o con parole proprie.
const ANSWER_MODES = [
  ["numero", "① Con il numero", "Di' il numero della risposta"],
  ["lettura", "② Leggendo la risposta", "Leggi ad alta voce la riga che ritieni giusta"],
  ["parole", "③ Con parole tue", "Spiega la risposta giusta con parole tue"],
];
// Voci italiane dalla più naturale: "Natural"/"Online" (Edge), poi "Google" (Chrome), per ultime quelle di sistema.
const voiceRank = (v) => (/natural/i.test(v.name) ? 0 : /online/i.test(v.name) ? 1 : /google/i.test(v.name) ? 2 : 3);
const itVoices = () => (hasTTS() ? speechSynthesis.getVoices() : []).filter((x) => /^it\b|^it[-_]/i.test(x.lang))
  .sort((a, b) => voiceRank(a) - voiceRank(b));
const voiceLabel = (v) => v.name.replace(/^(Microsoft|Google)\s+/i, "").replace(/\s*[-–]\s*Italian.*$/i, "")
  .replace(/\s*Online\s*\(Natural\)/i, " (naturale)").trim() + (/^Google/i.test(v.name) ? " (Google)" : "");
// Voce scelta nelle impostazioni (se c'è su questo dispositivo), altrimenti la migliore; offline solo voci locali.
function pickVoice(P, localOnly) {
  const all = itVoices(), ok = localOnly ? all.filter((x) => x.localService) : all;
  return ok.find((x) => x.voiceURI === P.voice) || ok[0] || null;
}
const normVoice = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

/* risposta a parole: confronto locale tra la frase detta e il testo delle risposte */
// parole vuote ("è" diventa "e" con la normalizzazione); "non" NON si toglie: cambia il senso
const WORD_STOP = new Set("il lo la l i gli le un una di d a da in con su per tra fra e o che del della dei delle al alla si".split(" "));
const wordTokens = (s) => normVoice(s).split(" ").filter((x) => x && !WORD_STOP.has(x));
// uguali a meno di una lettera (bastoncino/bastoncini, appoggio/appoggi): solo per parole di almeno 4 lettere
function nearWord(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
// Dice sui token (2·comuni / totale) + piccolo bonus per coppie di parole consecutive in comune; negazione diversa = metà.
function wordScore(said, opt) {
  if (!said.length || !opt.length) return 0;
  const used = new Set(); let common = 0;
  for (const w of said) { const k = opt.findIndex((x, j) => !used.has(j) && nearWord(w, x)); if (k >= 0) { used.add(k); common++; } }
  let s = (2 * common) / (said.length + opt.length);
  const pairs = (a) => a.slice(1).map((x, i) => [a[i], x]);
  const op = pairs(opt), shared = pairs(said).filter(([a, b]) => op.some(([c, d]) => nearWord(a, c) && nearWord(b, d))).length;
  s = Math.min(1, s + Math.min(0.15, shared * 0.05));
  if (said.includes("non") !== opt.includes("non")) s /= 2;
  return s;
}
// {i, score, sure}: sicura con punteggio ≥ 0,60 e almeno 0,15 di distacco dalla seconda
function matchAnswer(text, options) {
  const said = wordTokens(text);
  const sc = options.map((o) => wordScore(said, wordTokens(o)));
  const sorted = [...sc].sort((a, b) => b - a), best = sorted[0] ?? 0, i = sc.indexOf(best);
  return { i, score: best, sure: best >= 0.6 && best - (sorted[1] ?? 0) >= 0.15 };
}
// Comandi validi solo se detti da soli, come frase intera (per non confonderli con il contenuto della risposta).
const WHOLE_CMDS = {
  repeat: ["ripeti", "ripetere", "ripetimi", "rileggi", "ripeti la domanda"], skip: ["salta", "saltala", "passo", "salta la domanda"],
  stop: ["stop", "basta", "fine", "termina"], pause: ["pausa"],
};
function wholeCommand(text) {
  const t = normVoice(text);
  for (const k in WHOLE_CMDS) if (WHOLE_CMDS[k].includes(t)) return { cmd: k };
  return null;
}
// Frase fatta solo del numero ("tre", "la 3", "risposta quattro"): vale come risposta numerica.
function pureNumber(text, n) {
  const w = normVoice(text).split(" ").filter((x) => !["la", "risposta", "numero"].includes(x));
  if (w.length !== 1) return null;
  const i = [["uno", "1"], ["due", "2"], ["tre", "3"], ["quattro", "4"]].findIndex((a) => a.includes(w[0]));
  return i >= 0 && i < n ? i : null;
}
// Verifica di Gemini (funzione quiz-answer-check), solo quando il confronto locale non è sicuro.
async function answerCheck(questionId, transcript, mode) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`${CFG.supabaseUrl}/functions/v1/quiz-answer-check`, {
      method: "POST", signal: ctl.signal,
      headers: { apikey: CFG.supabaseKey, Authorization: `Bearer ${CFG.supabaseKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ token: S.token, question_id: questionId, transcript, mode }),
    });
    let data = null; try { data = await r.json(); } catch {}
    if (data?.used_today != null) store.set("acUsed", { day: romeDay(), used: data.used_today, limit: data.daily_limit });
    if (!r.ok || !data || data.error) throw new Error((data && data.error) || "errore_server");
    return data;
  } finally { clearTimeout(t); }
}
const romeDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
// testo breve di una risposta, da leggere dopo "Hai scelto la tre"
const shortOpt = (s, max = 70) => { s = String(s).trim().replace(/[.;]$/, ""); return s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, "") + "…"; };

// Interpreta una frase detta: {answer: indice} | {cmd: "repeat"|"skip"|"stop"|"pause"|"next"} | null se non capita.
function parseVoice(text, options, phase) {
  const w = normVoice(text).split(" ").filter(Boolean);
  if (!w.length) return null;
  const has = (...k) => w.some((x) => k.includes(x)), short = w.length <= 4;
  if (phase === "confirm" && has("avanti", "prossima", "vai", "successiva", "continua")) return { cmd: "next" };
  if (short && has("ripeti", "ripetere", "ripetimi", "rileggi")) return { cmd: "repeat" };
  if (short && has("stop", "basta", "fine", "termina")) return { cmd: "stop" };
  if (short && has("pausa")) return { cmd: "pause" };
  if (phase !== "answer") return null;
  if (short && has("salta", "passo", "saltala")) return { cmd: "skip" };
  const byNumber = () => {
    const found = new Set();
    w.forEach((x, i) => VOICE_NUMS.forEach((alts, n) => {
      if (n >= options.length || !alts.includes(x)) return;
      if (x === "secondo" && ["me", "te", "noi", "voi", "lui", "lei"].includes(w[i + 1])) return; // «secondo me…» non è la risposta 2
      // le lettere ("a", "di", "ci"…) sono anche parole comuni: valgono solo in frasi brevi o dopo "risposta"/"lettera"
      if (VOICE_LETTERS.has(x) && !(w.length <= 2 || ["risposta", "lettera"].includes(w[i - 1]) || (w[i - 1] === "la" && w.length <= 3))) return;
      found.add(n);
    }));
    return found.size === 1 ? { answer: [...found][0] } : null;
  };
  const byText = () => {
    const sig = w.filter((x) => x.length >= 4 && !VOICE_STOPWORDS.has(x));
    if (!sig.length) return null;
    const sets = options.map((o) => new Set(normVoice(o).split(" ")));
    // parole dette che compaiono in una sola opzione
    const scores = sets.map((s, i) => sig.filter((x) => s.has(x) && sets.every((o, j) => j === i || !o.has(x))).length);
    const best = Math.max(...scores), i = scores.indexOf(best);
    if (!best || scores.filter((s) => s === best).length > 1) return null;
    const optSig = [...sets[i]].filter((x) => x.length >= 4 && !VOICE_STOPWORDS.has(x)).length;
    return best >= 2 || optSig <= 2 ? { answer: i } : null;
  };
  // frase lunga: prima il testo delle opzioni (può contenere numeri), poi il numero; frase breve: il contrario
  return w.length > 4 ? byText() || byNumber() : byNumber() || byText();
}

function voiceQuizStart(st) {
  const exam = st.mode === "simulazione_voce", P = voicePrefs();
  setTitle(exam ? "Simulazione a voce" : "Quiz a voce", true); stopTimer();
  const chips = (id, items, cur) => `<div class="chips" id="${id}">${items.map(([l, v]) => `<button class="chip" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join("")}</div>`;
  view.innerHTML = `<div class="card">
    <h2>🎙️ ${exam ? "Simulazione a voce" : "Quiz a voce"}</h2>
    <p>${st.list.length} domande${exam ? ` · ${CFG.examMinutes} minuti · soglia ${Math.round(CFG.passThreshold * 10)}/10, correzioni alla fine` : ""}.</p>
    <p class="small muted">Ascolta la domanda e rispondi a voce oppure tocca la risposta. Comandi (detti da soli): «ripeti», «salta», «pausa», «stop». Dopo ogni risposta di' «avanti» o tocca <b>Avanti ▶</b>.</p>
    ${!SpeechRec ? `<p class="vnote">Il riconoscimento vocale non è disponibile su questo browser: le domande vengono lette, rispondi toccando.</p>` : ""}
    ${!hasTTS() ? `<p class="vnote">La lettura vocale non è disponibile su questo browser: leggi le domande sullo schermo${SpeechRec ? " e rispondi a voce o toccando" : ""}.</p>` : ""}
    ${SpeechRec ? `<h3>Come rispondi</h3>
    <div class="tmodes" id="vans">${ANSWER_MODES.map(([k, l, d]) => `<button class="chip ekind" data-v="${k}" aria-pressed="${P.answerMode === k}">${l}<span class="small">${d}</span></button>`).join("")}</div>
    <p class="small muted" id="vansInfo"></p>` : ""}
    ${hasTTS() ? `<h3>Voce</h3><div id="vvoice"></div>` : ""}
    <h3>Velocità lettura</h3>${chips("vrate", VOICE_RATES, P.rate)}
    <h3>Leggi le risposte</h3>${chips("vopts", [["Sì", "1"], ["No", ""]], P.readOpts ? "1" : "")}
    ${exam ? "" : `<h3>Dopo la risposta leggi la spiegazione</h3>${chips("vexpl", [["Sì", "1"], ["No", ""]], P.readExpl ? "1" : "")}`}
    <button class="btn block big-btn" id="vstart" style="margin-top:16px">▶ Inizia ${exam ? "simulazione" : "quiz"} a voce</button>
  </div>`;
  const bind = (id, key, conv) => {
    const el = $("#" + id); if (!el) return;
    el.onclick = (e) => {
      const b = e.target.closest(".chip"); if (!b) return;
      store.set("voiceprefs", { ...voicePrefs(), [key]: conv(b.dataset.v) });
      el.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
    };
  };
  bind("vrate", "rate", Number); bind("vopts", "readOpts", Boolean); bind("vexpl", "readExpl", Boolean); bind("vans", "answerMode", String);
  // modalità a parole: come si chiude la risposta e quante verifiche avanzate sono state usate oggi
  const ansInfo = () => {
    const el = $("#vansInfo"); if (!el) return;
    const m = voicePrefs().answerMode, u = store.get("acUsed", null);
    el.innerHTML = [
      m === "numero" ? "" : `Parla liberamente: quando hai finito resta un attimo in silenzio o tocca <b>✓ Ho risposto</b>.`,
      m !== "numero" && !S.token ? "Accedi con il PIN per la verifica completa delle risposte a parole." : "",
      u && u.day === romeDay() ? `Verifiche avanzate oggi: ${u.used}/${u.limit}` : "",
    ].filter(Boolean).join("<br>");
  };
  if ($("#vans")) $("#vans").addEventListener("click", ansInfo);
  ansInfo();
  // elenco voci: Chrome lo carica in ritardo, quindi si ridisegna quando arriva
  const drawVoices = () => {
    const el = $("#vvoice"); if (!el) return;
    const vs = itVoices(), cur = pickVoice(voicePrefs());
    if (!vs.length) { el.innerHTML = `<p class="small muted">Voce predefinita del dispositivo.</p>`; return; }
    el.innerHTML = `<div class="row"><select id="vsel" style="flex:1;min-width:0">${vs.map((v) => `<option value="${esc(v.voiceURI)}" ${v === cur ? "selected" : ""}>${esc(voiceLabel(v))}</option>`).join("")}</select>
      <button class="btn secondary" id="vtry" type="button">▶ Prova</button></div>
      <p class="small muted">Le voci "naturale" e "Google" sono le più naturali ma funzionano solo online.</p>`;
    $("#vsel").onchange = () => store.set("voiceprefs", { ...voicePrefs(), voice: $("#vsel").value });
    $("#vtry").onclick = () => {
      const P2 = voicePrefs(), u = new SpeechSynthesisUtterance("Domanda uno. Qual è la lunghezza corretta del bastoncino?");
      u.lang = "it-IT"; u.rate = P2.rate; const pv = pickVoice(P2); if (pv) u.voice = pv;
      try { speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {}
    };
  };
  if (hasTTS()) { drawVoices(); speechSynthesis.onvoiceschanged = () => { if (!$("#vsel")) drawVoices(); }; }
  // il primo avvio deve partire da un tocco: è questo che permette lettura e microfono
  // poi una breve attesa (e le voci, se non sono ancora caricate): una lettura avviata subito dopo lo sblocco a volte va persa
  $("#vstart").onclick = async () => {
    $("#vstart").disabled = true;
    beep(true); // prepara il suono "parla ora" finché c'è il tocco
    if (hasTTS()) {
      try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch {}
      const t0 = Date.now();
      await new Promise((r) => setTimeout(r, 500));
      while (!speechSynthesis.getVoices().length && Date.now() - t0 < 1500) await new Promise((r) => setTimeout(r, 100));
    }
    if (!$("#vstart")) return; // uscito nel frattempo
    if (exam) st.end = Date.now() + CFG.examMinutes * 60000;
    voiceQuiz(st);
  };
}

function voiceQuiz(st) {
  const exam = st.mode === "simulazione_voce", P = voicePrefs(), tts = hasTTS() ? speechSynthesis : null;
  st.i ??= 0; st.ok ??= 0; st.answers ??= [];
  S.inProgress = true;
  let gen = 0;          // ogni cambio di fase invalida letture e ascolti in corso
  let rec = null, paused = false, phase = "answer", fails = 0, micQ = false, q = null, v = null, last = null, confirmTries = 0;
  let micOff = !SpeechRec, micNote = ""; // permesso negato o rete assente: solo ascolto per il resto di questo quiz
  // risposta a parole: numQ = per questa domanda si torna al numero; zeroTries = risposte non capite da Gemini
  const words = SpeechRec && P.answerMode !== "numero" ? P.answerMode : null;
  let numQ = false, zeroTries = 0;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const status = (txt, cls = "") => { const el = $("#vs"); if (el) { el.textContent = txt; el.className = "vstatus " + cls; } };
  let lastCancel = 0;
  const stopMedia = () => {
    gen++;
    try { tts?.cancel(); lastCancel = Date.now(); } catch {}
    if (rec) { const r = rec; rec = null; try { r.abort(); } catch {} }
  };
  const onVis = () => { if (document.hidden && !paused) pause(); };
  document.addEventListener("visibilitychange", onVis);
  keepAwake(true);
  voiceCleanup = () => { stopMedia(); keepAwake(false); document.removeEventListener("visibilitychange", onVis); clearInterval(timerH); };

  // Lettura frase per frase: Chrome interrompe le letture troppo lunghe.
  // Le voci online (Google, Natural) senza rete falliscono: in quel caso si ripete con una voce locale.
  // Chrome a volte scarta una lettura avviata subito dopo cancel(): si lascia un intervallo, si "risveglia" la sintesi
  // e, se la lettura non parte entro 1,5 s, la si riprova una volta.
  let localOnly = !navigator.onLine;
  const speakOne = (text, g, retried) => new Promise((res) => {
    if (!tts || !text) return res();
    setTimeout(() => {
      if (g !== gen) return res();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "it-IT"; u.rate = P.rate;
      const voice = pickVoice(P, localOnly); if (voice) u.voice = voice;
      let done = false, started = false; const fin = () => { if (!done) { done = true; res(); } };
      u.onstart = () => { started = true; };
      u.onend = fin;
      u.onerror = (e) => {
        if (done || !voice || voice.localService || localOnly || ["interrupted", "canceled"].includes(e.error)) return fin();
        done = true; localOnly = true; speakOne(text, g, retried).then(res);
      };
      setTimeout(() => {
        if (started || done || retried || g !== gen) return;
        done = true; try { tts.cancel(); lastCancel = Date.now(); } catch {}
        speakOne(text, g, true).then(res);
      }, 1500);
      setTimeout(fin, 3000 + (text.length * 120) / P.rate); // se il browser non segnala la fine
      try { tts.resume(); tts.speak(u); } catch { fin(); }
    }, Math.max(0, 250 - (Date.now() - lastCancel)));
  });
  const say = async (parts, g) => { for (const p of parts) { if (g !== gen) return; await speakOne(p, g); } };

  const disableMic = (kind) => {
    micOff = true;
    micNote = kind === "perm"
      ? "Microfono bloccato. Per rispondere a voce consentilo: tocca il lucchetto accanto all'indirizzo (oppure Impostazioni del browser → Impostazioni sito → Microfono), scegli Consenti e ricarica la pagina. Intanto rispondi toccando."
      : "Serve internet per rispondere a voce: intanto le domande vengono lette, rispondi toccando.";
    if ($("#vnote")) $("#vnote").innerHTML = `<p class="vnote">${esc(micNote)}</p>`;
    toast(kind === "perm" ? "Microfono non consentito" : "Serve internet per rispondere a voce");
  };
  // Una frase dal microfono: {alts: [...]} | {err} | {off: true}
  const listen = (g) => new Promise((res) => {
    if (micOff || micQ || g !== gen) return res({ off: true });
    const r = new SpeechRec(); rec = r;
    r.lang = "it-IT"; r.interimResults = false; r.continuous = false; r.maxAlternatives = 3;
    let alts = null, err = null;
    r.onresult = (e) => { alts = [...e.results[0]].map((a) => a.transcript); };
    r.onerror = (e) => { err = e.error; };
    r.onend = () => { if (rec === r) rec = null; res({ alts, err }); };
    try { r.start(); if (g === gen) status("🎙️ Ti ascolto…", "listen"); } catch { rec = null; res({ err: "start" }); }
  });
  // Suono breve quando il microfono si apre: una volta per lettura (non quando si riapre dopo un silenzio),
  // di nuovo dopo un «non ho capito». Il microfono parte dopo il suono, così non lo sente.
  let cued = -1;
  const cue = async (g) => { if (cued === g || micOff || micQ) return g === gen; cued = g; beep(); await wait(250); return g === gen; };
  // Avvisi della risposta a parole: una volta per sessione, sotto la barra di stato.
  st.notes ??= new Set();
  const wordNotice = (msg) => {
    if (st.notes.has(msg)) return; st.notes.add(msg); toast(msg);
    micNote = [micNote, msg].filter(Boolean).join(" ");
    if ($("#vnote")) $("#vnote").innerHTML = `<p class="vnote">${esc(micNote)}</p>`;
  };
  const heard = (t) => { const el = $("#vheard"); if (el) el.textContent = t ? `🗣️ «${t}»` : ""; };
  const doneBtn = (on) => { const b = $("#vdone"); if (b) b.hidden = !on; };
  // Una risposta a parole: ascolto continuo con il testo a schermo; finisce dopo ~1,8 s di silenzio o con «✓ Ho risposto».
  const listenLong = (g) => new Promise((res) => {
    if (micOff || micQ || g !== gen) return res({ off: true });
    const r = new SpeechRec(); rec = r;
    r.lang = "it-IT"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    let fin = "", interim = "", err = null, silence = null;
    const text = () => `${fin} ${interim}`.replace(/\s+/g, " ").trim();
    r.onresult = (e) => {
      fin = ""; interim = "";
      for (const x of e.results) { if (x.isFinal) fin += " " + x[0].transcript; else interim += " " + x[0].transcript; }
      if (g === gen) heard(text());
      clearTimeout(silence); silence = setTimeout(() => { try { r.stop(); } catch {} }, 1800);
    };
    r.onerror = (e) => { err = e.error; };
    r.onend = () => { clearTimeout(silence); if (rec === r) rec = null; if (g === gen) doneBtn(false); res({ text: text(), err }); };
    try { r.start(); if (g === gen) { status("🎙️ Ti ascolto… parla pure", "listen"); heard(""); doneBtn(true); } } catch { rec = null; res({ err: "start" }); }
  });
  // Dalla frase alla risposta: prima il confronto locale, poi (se serve e si può) Gemini.
  // {answer, comment} | {retry} | {number, msg}
  async function resolveWords(text, g) {
    const loc = matchAnswer(text, v.options);
    if (loc.sure && (words === "lettura" || loc.score >= 0.8)) return { answer: loc.i };
    const local = () => (loc.sure ? { answer: loc.i } : { number: true });
    if (!S.token) { wordNotice("Accedi con il PIN per la verifica completa delle risposte a parole."); return local(); }
    if (st.acOff || !navigator.onLine) return local();
    status("⏳ Sto controllando…");
    try {
      const r = await answerCheck(q.id, text, words);
      if (g !== gen) return {};
      const i = r.choice > 0 ? v.order.indexOf(r.choice - 1) : -1;
      if (i < 0) return ++zeroTries >= 2 ? { number: true, msg: "Dimmi il numero oppure tocca la risposta." } : { retry: true };
      return { answer: i, comment: words === "parole" && !exam ? String(r.comment || "") : "" };
    } catch (e) {
      if (g !== gen) return {};
      if (/sessione_non_valida|cambia_pin_prima/.test(e.message)) {
        setToken(null); wordNotice(ERRORS.sessione_non_valida + " Intanto continuo con il riconoscimento del telefono.");
      } else { st.acOff = true; wordNotice("Verifica avanzata non disponibile ora: continuo con il riconoscimento del telefono."); }
      return local();
    }
  }
  async function wordsLoop(g) {
    const from = Date.now();
    while (g === gen && !paused) {
      if (!(await cue(g))) return;
      const r = await listenLong(g);
      if (g !== gen) return;
      if (r.off) { status("Tocca la risposta sullo schermo"); return; }
      if (r.err === "not-allowed" || r.err === "service-not-allowed") { disableMic("perm"); status("Tocca la risposta sullo schermo"); return; }
      if (r.err === "network") { disableMic("net"); status("Tocca la risposta sullo schermo"); return; }
      if (r.err === "aborted") return;
      const text = r.text;
      if (!text) { // silenzio: si riapre il microfono senza dire nulla, fino a un minuto
        if (Date.now() - from < SILENCE_MS && (!r.err || r.err === "no-speech")) continue;
        micQ = true; status("Tocca la risposta sullo schermo"); await say(["Tocca la risposta sullo schermo."], g); return;
      }
      const cmd = wholeCommand(text);
      if (cmd) return handle(cmd);
      const num = pureNumber(text, v.options.length);
      if (num != null) return answer(num, { heard: text });
      const res = await resolveWords(text, g);
      if (g !== gen) return;
      if (res.answer != null) return answer(res.answer, { heard: text, comment: res.comment });
      if (res.retry) {
        status("Non ho capito"); await say(["Non ho capito quale risposta intendi. Riprova."], g); cued = -1;
        if (g !== gen) return; await wait(300); continue;
      }
      // non sicuro: per questa domanda si risponde con il numero
      numQ = true; fails = 0; status("Dimmi il numero");
      await say([res.msg || "Non sono sicuro di quale risposta intendi. Dimmi il numero della risposta."], g); cued = -1;
      if (g !== gen) return; await wait(300);
      return listenLoop(g);
    }
  }
  // Ascolta finché non arriva qualcosa di utile per la fase corrente.
  async function listenLoop(g) {
    if (words && phase === "answer" && !numQ) return wordsLoop(g);
    const from = Date.now();
    while (g === gen && !paused) {
      if (!(await cue(g))) return;
      const r = await listen(g);
      if (g !== gen) return;
      if (r.off) { status(phase === "answer" ? "Tocca la risposta sullo schermo" : "Tocca Avanti ▶ per continuare"); return; }
      if (r.err === "not-allowed" || r.err === "service-not-allowed") { disableMic("perm"); status("Tocca la risposta sullo schermo"); return; }
      if (r.err === "network") { disableMic("net"); status("Tocca la risposta sullo schermo"); return; }
      if (r.err === "aborted") return;
      const opts = phase === "answer" ? v.options : last.v.options;
      const hit = (r.alts || []).map((a) => parseVoice(a, opts, phase)).find(Boolean);
      if (hit) return handle(hit);
      // silenzio (anche solo per pensare): non è un errore, si riapre il microfono senza dire nulla, fino a un minuto
      if (!r.alts?.length && (!r.err || r.err === "no-speech")) {
        if (Date.now() - from < SILENCE_MS) continue;
        status(phase === "answer" ? "Tocca la risposta sullo schermo" : "Tocca Avanti ▶ per continuare"); return;
      }
      if (phase === "confirm") { // in attesa di «avanti»: niente rimproveri, si riascolta qualche volta
        if (++confirmTries >= 3) { status("Tocca Avanti ▶ per continuare"); return; }
        continue;
      }
      if (++fails >= 2) { micQ = true; status("Tocca la risposta sullo schermo"); await say(["Tocca la risposta sullo schermo."], g); return; }
      status("Non ho capito");
      await say(["Non ho capito, dimmi il numero della risposta."], g); cued = -1;
      if (g !== gen) return; await wait(300);
    }
  }
  function handle(h) {
    if (h.cmd === "repeat") return phase === "answer" ? readQuestion() : readFeedback();
    if (h.cmd === "stop") return finish(true);
    if (h.cmd === "pause") return pause();
    if (h.cmd === "next") return next();
    if (h.cmd === "skip") return answer(null);
    if (h.answer != null) return answer(h.answer);
  }

  function render() {
    const cur = phase === "answer" ? { q, v } : last;
    const n = st.list.length, idx = phase === "answer" ? st.i : st.i - 1;
    view.innerHTML = `
    <div class="progress"><span>Domanda ${idx + 1} di ${n}</span>${exam ? `<span class="timer" id="tm"></span>` : `<span>✔ ${st.ok}</span>`}</div>
    <div class="bar neutral" style="margin-bottom:10px"><i style="width:${(st.i / n) * 100}%"></i></div>
    <div class="vstatus" id="vs" aria-live="polite"></div><div id="vnote">${micNote ? `<p class="vnote">${esc(micNote)}</p>` : ""}</div>
    <div class="card">
      ${qHeader(cur.q)}
      <div class="question">${esc(cur.q.question)}</div>
      ${reviewLine(st, cur.q)}
      ${words ? `<div class="vheard" id="vheard">${phase === "confirm" && last.heard ? esc(`🗣️ «${last.heard}»`) : ""}</div>
      <button class="btn secondary block" id="vdone" hidden style="margin-bottom:12px">✓ Ho risposto</button>` : ""}
      <div class="opts">${cur.v.options.map((o, i) => `<button class="opt" data-i="${i}" ${phase !== "answer" ? "disabled" : ""}><span class="k">${i + 1}</span><span>${esc(o)}</span></button>`).join("")}</div>
      <div id="fb"></div>
      ${phase === "confirm" ? `<button class="btn block big-btn" id="vnext" style="margin-top:14px">${st.i < n ? "Avanti ▶" : exam ? "Vedi il risultato ▶" : "Vedi il riepilogo ▶"}</button>` : ""}
    </div>
    <div class="vctrl">
      <button class="btn" id="vpause">${paused ? "▶ Riprendi" : "⏸ Pausa"}</button>
      <button class="btn secondary" id="vrep">🔁 Ripeti</button>
      <button class="btn secondary" id="vexit">✖ Esci</button>
    </div>`;
    if (exam) tick(st);
    view.querySelectorAll(".opt").forEach((b) => (b.onclick = () => answer(+b.dataset.i)));
    $("#vpause").onclick = () => (paused ? resume() : pause());
    $("#vrep").onclick = () => { if (paused) { paused = false; } phase === "answer" ? readQuestion() : readFeedback(); $("#vpause").textContent = "⏸ Pausa"; };
    $("#vexit").onclick = () => {
      if (!confirm("Uscire dal quiz a voce? Le risposte date finora restano nelle statistiche ma il risultato non viene salvato.")) return;
      stopMedia(); S.inProgress = false; back();
    };
    if ($("#vnext")) $("#vnext").onclick = next;
    if ($("#vdone")) $("#vdone").onclick = () => { try { rec?.stop(); } catch {} };
    if (phase === "confirm") showFeedback();
  }
  function showQuestion() {
    if (st.i >= st.list.length) return finish(false);
    q = st.list[st.i]; v = shuffledView(q); phase = "answer"; fails = 0; micQ = false; numQ = false; zeroTries = 0;
    render(); scrollTo(0, 0); readQuestion();
  }
  function readQuestion() {
    stopMedia(); const g = gen; if (paused) return;
    keepAwake(true);
    const parts = [`Domanda ${st.i + 1}.`, q.question];
    if (P.readOpts) v.options.forEach((o, i) => parts.push(`Risposta ${NUM_WORDS[i]}: ${o}.`));
    status(tts ? "🔊 Lettura…" : "");
    // il microfono parte solo dopo la fine della lettura (+300 ms), così non sente la voce del telefono
    say(parts, g).then(() => g === gen && wait(300)).then(() => g === gen && listenLoop(g));
  }
  // said: risposta data a parole ({heard: testo riconosciuto, comment: commento di Gemini})
  function answer(i, said) {
    if (phase !== "answer") return;
    stopMedia(); paused = false; // toccare una risposta in pausa fa ripartire
    const ok = i != null && i === v.answer;
    if (ok) st.ok++;
    st.answers.push({ q, chosen: i == null ? null : v.order[i], ok });
    record(q, ok, st.mode);
    last = { q, v, i, ok, heard: said?.heard || "", comment: said?.comment || "" }; st.i++; phase = "confirm"; confirmTries = 0;
    render();
    readFeedback();
  }
  function feedbackText() {
    const { q: lq, v: lv, i, ok, heard: h, comment: c } = last;
    // risposta a parole: prima quale risposta è stata riconosciuta
    const chose = h && i != null ? `Hai scelto la ${NUM_WORDS[i]}: ${shortOpt(lv.options[i])}.` : "";
    if (exam) { const t = i == null ? "Domanda saltata." : chose || "Risposta registrata."; return { title: t, speak: [t] }; }
    // giusta, sbagliata o saltata: sempre esito, poi risposta esatta, poi (se c'è e se attivo) la spiegazione
    const esito = ok ? "Esatto!" : i == null ? "Domanda saltata." : "Sbagliato.";
    const right = `La risposta esatta è la numero ${NUM_WORDS[lv.answer]}: ${lv.options[lv.answer]}.`;
    const expl = P.readExpl && lq.explanation ? [lq.explanation] : [];
    return { title: `${chose ? chose + " " : ""}${ok ? "✅" : i == null ? "⏭" : "❌"} ${esito} ${right}`, comment: c,
      speak: (ok ? [chose, esito, c, right, ...expl] : [chose, esito, right, ...expl, c]).filter(Boolean) };
  }
  function showFeedback() {
    const { q: lq, v: lv, i, ok } = last, f = feedbackText();
    view.querySelectorAll(".opt").forEach((b) => {
      const bi = +b.dataset.i;
      if (exam) { if (bi === i) b.classList.add("sel"); return; }
      if (bi === lv.answer) b.classList.add("right"); else if (bi === i) b.classList.add("wrong");
    });
    $("#fb").innerHTML = exam ? `<div class="explain"><div class="verdict" style="color:var(--text)">${esc(f.title)}</div></div>`
      : `<div class="explain ${ok ? "" : "ko"}"><div class="verdict">${esc(f.title)}</div>${f.comment ? `<p class="vcomment">💬 ${esc(f.comment)}</p>` : ""}${esc(lq.explanation)}<div class="src">📖 ${esc(lq.source)}</div></div>`;
  }
  function readFeedback() {
    stopMedia(); const g = gen; if (paused) return;
    keepAwake(true);
    status(tts ? "🔊 Lettura…" : "");
    say(feedbackText().speak, g).then(() => g === gen && wait(300)).then(() => g === gen && listenLoop(g));
  }
  function next() { if (phase !== "confirm") return; stopMedia(); showQuestion(); }
  function pause() {
    paused = true; stopMedia(); keepAwake(false); status("⏸ In pausa");
    if ($("#vpause")) $("#vpause").textContent = "▶ Riprendi";
  }
  function resume() {
    paused = false; keepAwake(true); if ($("#vpause")) $("#vpause").textContent = "⏸ Pausa";
    if (phase === "answer") readQuestion();
    else { stopMedia(); const g = gen; confirmTries = 0; listenLoop(g); if (micOff) status("Tocca Avanti ▶ per continuare"); }
  }
  function finish(stopped) {
    stopMedia();
    if (stopped && !st.answers.length) { S.inProgress = false; toast("Quiz interrotto"); return back(); }
    st.stopped = stopped;
    exam ? examResult(st) : endQuiz(st);
  }
  // si riparte dalla domanda non ancora risposta (o dalla prima)
  showQuestion();
}

/* ---------- flashcard ---------- */
function flash(list, i, back) {
  setTitle("Flashcard", true); document.onkeydown = null;
  const q = list[i];
  view.innerHTML = `<div class="progress"><span>Carta ${i + 1} di ${list.length}</span><span>${back ? "Risposta" : "Domanda"}</span></div>
  <div class="card flash" id="fc">${qHeader(q)}
    <div class="face-label">${back ? "Risposta" : "Domanda"}</div><div class="question">${esc(q.question)}</div>
    <div class="opts">${q.options.map((o, j) => `<div class="opt${back && j === q.answer ? " right" : ""}" style="cursor:inherit${back && j !== q.answer ? ";opacity:.55" : ""}"><span class="k">${KEYS[j]}</span><span>${esc(o)}</span></div>`).join("")}</div>
    ${back ? `<div class="explain"><div class="verdict">✅ Risposta giusta: ${KEYS[q.answer]}</div>${esc(q.explanation)}<div class="src">📖 ${esc(q.source)}</div></div>`
           : `<div class="small muted" style="margin-top:12px">Tocca la carta per vedere la risposta</div>`}
  </div>
  <div class="grid2"><button class="btn secondary" id="pv" ${i ? "" : "disabled"}>← Precedente</button><button class="btn" id="nx">${i + 1 < list.length ? "Successiva →" : "Fine"}</button></div>
  <div class="row end"><button class="btn ghost" id="rep">⚠️ Segnala un errore</button></div>`;
  $("#fc").onclick = () => flash(list, i, !back);
  $("#pv").onclick = () => flash(list, i - 1, false);
  $("#nx").onclick = () => (i + 1 < list.length ? flash(list, i + 1, false) : back_());
  $("#rep").onclick = () => reportDialog(q);
  document.onkeydown = (e) => { if ($("#dlg").open) return; if (e.key === " ") { e.preventDefault(); flash(list, i, !back); } if (e.key === "ArrowRight" && i + 1 < list.length) flash(list, i + 1, false); if (e.key === "ArrowLeft" && i) flash(list, i - 1, false); };
}
const back_ = () => back();

/* ---------- dialog generico ---------- */
// onSubmit può restituire "keep" per lasciare aperta la finestra (es. quando apre il passo successivo).
function dialog(html, onSubmit, { ok = "Invia", cancel = "Annulla", onCancel } = {}) {
  const d = $("#dlg"), f = $("#dlgForm");
  f.innerHTML = html + `<p class="small dlg-err" id="dlgErr" role="alert"></p><div class="row end" style="margin-top:14px"><button class="btn secondary" value="cancel" formnovalidate>${cancel}</button><button class="btn" value="ok">${ok}</button></div>`;
  f.onsubmit = async (e) => {
    if (e.submitter?.value !== "ok") { onCancel?.(); return; }
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true; $("#dlgErr", f).textContent = "";
    try { if ((await onSubmit(f)) !== "keep") d.close(); } catch (err) { $("#dlgErr", f).textContent = err.message || "Errore"; } finally { btn.disabled = false; }
  };
  d.oncancel = () => onCancel?.();
  if (!d.open) d.showModal();
  f.querySelector("input,textarea")?.focus();
}
function reportDialog(q) {
  dialog(`<h2>Segnala un errore</h2><p class="small muted">${esc(q.question)}</p>
    <label for="rm">Cosa non va?</label><textarea id="rm" required minlength="3" maxlength="2000" placeholder="Es. la risposta giusta secondo il manuale è un'altra, perché…"></textarea>`,
    async (f) => {
      if (!navigator.onLine) throw new Error("Sei offline: riprova con la connessione.");
      try { await rpc("quiz_submit_report", { p_code: S.user.code, p_author: S.user.name, p_question_id: q.id, p_message: $("#rm", f).value }); }
      catch (e) { throw new Error("Invio non riuscito: " + e.message); }
      toast("Grazie! Segnalazione inviata.");
    });
}

/* ---------- PIN personale (solo per lo storico spiegazioni) ---------- */
const CANCELLED = "annullato";
const setToken = (t) => { S.token = t; t ? store.set("token", t) : store.del("token"); };
const pinField = (id, label, auto) => `<label for="${id}">${label}</label><input id="${id}" type="password" inputmode="numeric" autocomplete="${auto}" required maxlength="8">`;
function pinLoginDialog(resolve) {
  dialog(`<h2>Accesso con PIN</h2>
    <p class="small muted">Accedi come <b>${esc(S.user.name)}</b>. Primo accesso? Usa il PIN iniziale ricevuto dall'amministratore, poi sceglierai il tuo.</p>
    ${pinField("upin", "PIN", "current-password")}
    <p class="small muted">PIN dimenticato? Scrivi all'amministratore, che lo azzera: rientrerai con il PIN iniziale e ne sceglierai uno nuovo.</p>`,
    async (f) => {
      if (!navigator.onLine) throw new Error("Serve la connessione per accedere con il PIN.");
      let r;
      try { r = await rpc("quiz_user_login", { p_code: S.user.code, p_name: S.user.name, p_pin: $("#upin", f).value.trim() }); }
      catch (e) { throw new Error(errMsg(e)); }
      if (r?.error === "pin_non_valido") {
        $("#upin", f).value = "";
        const n = r.attempts_left;
        throw new Error(n == null ? "PIN errato." : n > 0 ? `PIN errato, ti ${n === 1 ? "resta 1 tentativo" : `restano ${n} tentativi`}.` : "PIN errato. Troppi tentativi: riprova tra 15 minuti.");
      }
      if (r?.error === "utente_bloccato") {
        const min = Math.max(1, Math.ceil((Date.parse(r.locked_until) - Date.now()) / 60000) || 15);
        throw new Error(`Troppi tentativi: riprova tra ${min} ${min === 1 ? "minuto" : "minuti"}.`);
      }
      if (!r?.token) throw new Error("Accesso non riuscito.");
      if (r.must_change) { choosePinDialog(r.token, resolve, true); return "keep"; }
      setToken(r.token); resolve(r.token);
    }, { ok: "Entra", onCancel: () => resolve(null) });
}
// first = true: scelta obbligatoria dopo il PIN iniziale; se annulla, la sessione non viene tenuta.
function choosePinDialog(token, resolve, first) {
  dialog(`<h2>${first ? "Scegli il tuo PIN personale" : "Cambia PIN"}</h2>
    <p class="small muted">${first ? "Lo userai per entrare nell'app, anche da altri dispositivi. " : ""}Da 4 a 8 cifre, diverso dal PIN iniziale.</p>
    ${pinField("np1", "Nuovo PIN", "new-password")}${pinField("np2", "Ripeti il nuovo PIN", "new-password")}`,
    async (f) => {
      const a = $("#np1", f).value.trim(), b = $("#np2", f).value.trim();
      if (!/^\d{4,8}$/.test(a)) throw new Error(ERRORS.pin_formato);
      if (a !== b) throw new Error("I due PIN non coincidono.");
      try { await rpc("quiz_user_set_pin", { p_token: token, p_new_pin: a }); }
      catch (e) { if (/sessione_non_valida/.test(e.message)) setToken(null); throw new Error(errMsg(e)); }
      if (first) S.firstPinAt = Date.now();
      setToken(token); toast(first ? "PIN personale salvato ✓" : "PIN cambiato ✓"); resolve(token);
    }, { ok: "Salva PIN", onCancel: () => { if (first) rpc("quiz_user_logout", { p_token: token }).catch(() => {}); resolve(null); } });
}
// Restituisce un token valido, chiedendo il PIN se serve (null se l'utente annulla).
function requireToken() {
  return S.token ? Promise.resolve(S.token) : new Promise((res) => pinLoginDialog(res));
}
// Chiamata con il token; se la sessione non è più valida richiede il PIN e riprova una volta.
async function userRpc(fn, args = {}) {
  for (let i = 0; ; i++) {
    const token = await requireToken();
    if (!token) throw new Error(CANCELLED);
    try { return await rpc(fn, { p_token: token, ...args }); }
    catch (e) {
      if (i === 0 && /sessione_non_valida|cambia_pin_prima|uuid/i.test(e.message)) { setToken(null); continue; }
      throw new Error(errMsg(e));
    }
  }
}
async function changePin() {
  if (!navigator.onLine) return toast("Serve la connessione per cambiare il PIN.");
  const chosenBefore = S.firstPinAt;
  const token = await requireToken(); if (!token) return home();
  if (S.firstPinAt !== chosenBefore) return home(); // ha appena scelto il PIN personale: basta così
  await new Promise((r) => setTimeout(r)); // lascia chiudere la finestra del PIN attuale
  choosePinDialog(token, () => home(), false);
}
// Schermata obbligatoria finché su questo dispositivo non c'è un accesso con PIN.
function pinGate() {
  S.stack = [[pinGate, []]]; S.inProgress = false; setTitle("Quiz Master Trainer", false);
  view.innerHTML = `<div class="card">
    <h2>Accesso con PIN</h2>
    <p>Ciao <b>${esc(S.user.name)}</b>. Per usare l'app serve il tuo PIN personale: lo inserisci una volta su questo dispositivo.</p>
    <p class="small muted">Primo accesso? Usa il PIN iniziale ricevuto dall'amministratore, poi sceglierai il tuo.</p>
    <button class="btn block big-btn" id="gpin" style="margin-top:12px">Inserisci il PIN</button>
    <p class="small muted" style="margin-top:14px">Registriamo il tuo nome e la data dell'ultimo accesso, per sapere chi usa lo strumento di studio del corso. Nell'area amministratore non compaiono i tuoi risultati né i tuoi voti.</p>
    <p class="small muted">Non sei ${esc(S.user.name)}? <a href="#" id="gout">Esci</a></p>
  </div>`;
  $("#gpin").onclick = async () => { if (await requireToken()) home(); };
  $("#gout").onclick = (e) => { e.preventDefault(); S.user = null; store.del("user"); login(); };
}
// All'apertura (e al ritorno sull'app dopo un po'): aggiorna "ultimo accesso" sul server e verifica la sessione.
// Usa una funzione esistente legata al PIN, che restituisce solo i risultati della persona stessa.
function pingUser() {
  if (!S.token || !navigator.onLine) return;
  S.lastPing = Date.now();
  rpc("quiz_result_list", { p_token: S.token }).catch((e) => {
    if (!/sessione_non_valida|cambia_pin_prima|uuid/i.test(e.message)) return; // rete: si riprova alla prossima apertura
    setToken(null);
    if (!S.inProgress && S.stack[S.stack.length - 1]?.[0] === home) home(); // PIN azzerato dall'amministratore: chiede di nuovo il PIN
  });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - (S.lastPing || 0) > 30 * 60000) pingUser(); });
async function leaveHistory() {
  const t = S.token; setToken(null);
  if (t) rpc("quiz_user_logout", { p_token: t }).catch(() => {});
}

/* ---------- proponi domanda ---------- */
function questionForm(q = {}) {
  const o = q.options || ["", "", "", ""];
  return `
  <label for="q_t">Argomento</label><select id="q_t">${Object.entries(TOPICS).map(([k, v]) => `<option value="${k}" ${q.topic === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
  <label for="q_l">Livello</label><select id="q_l">${[1, 2, 3].map((l) => `<option value="${l}" ${+q.level === l ? "selected" : ""}>${LEVELS[l]}</option>`).join("")}</select>
  <label for="q_q">Domanda</label><textarea id="q_q" required minlength="10">${esc(q.question || "")}</textarea>
  ${[0, 1, 2, 3].map((i) => `<label for="q_o${i}">Risposta ${KEYS[i]} <input type="radio" name="q_a" value="${i}" ${(q.answer ?? 0) === i ? "checked" : ""} aria-label="Risposta ${KEYS[i]} corretta"> <span class="small muted">giusta</span></label><input id="q_o${i}" type="text" required value="${esc(o[i])}">`).join("")}
  <label for="q_e">Spiegazione</label><textarea id="q_e" required>${esc(q.explanation || "")}</textarea>
  <label for="q_s">Fonte (documento e capitolo/articolo)</label><input id="q_s" type="text" required value="${esc(q.source || "")}" placeholder="Es. Manuale 2025, cap. 4.3">`;
}
function readQuestionForm(root) {
  return {
    topic: $("#q_t", root).value, level: +$("#q_l", root).value, question: $("#q_q", root).value.trim(),
    options: [0, 1, 2, 3].map((i) => $("#q_o" + i, root).value.trim()),
    answer: +root.querySelector("input[name=q_a]:checked").value,
    explanation: $("#q_e", root).value.trim(), source: $("#q_s", root).value.trim(),
  };
}
function proposeForm() {
  setTitle("Proponi una domanda", true);
  view.innerHTML = `<div class="card"><p class="muted small">La tua proposta arriva all'amministratore, che la controlla prima di inserirla nel quiz. Indica la fonte, così si verifica subito.</p>
    <form id="pf">${questionForm()}<button class="btn block" style="margin-top:14px">Invia proposta</button></form></div>`;
  $("#pf").onsubmit = async (e) => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true;
    try {
      const p = readQuestionForm($("#pf"));
      if (new Set(p.options).size < 4) throw new Error("Le 4 risposte devono essere diverse.");
      await rpc("quiz_submit_proposal", { p_code: S.user.code, p_author: S.user.name, p_payload: p });
      toast("Proposta inviata, grazie!"); back();
    } catch (err) { toast(err.message.includes("Failed to fetch") ? "Sei offline: riprova più tardi." : err.message); btn.disabled = false; }
  };
}

/* ---------- storico spiegazioni ---------- */
const fmtScore = (n) => (n == null ? "–" : (Math.round(n * 10) / 10).toLocaleString("it-IT"));
const avgOf = (a) => { const s = a.filter((x) => x.score != null).map((x) => +x.score); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
async function historyPage() {
  setTitle("Storico spiegazioni", true);
  if (!navigator.onLine) { view.innerHTML = `<div class="card empty">📡 Lo storico richiede la connessione.</div>`; return; }
  view.innerHTML = `<div class="card empty">Caricamento…</div>`;
  let list;
  try { list = await userRpc("quiz_feedback_list"); }
  catch (e) {
    if (S.stack[S.stack.length - 1]?.[0] !== historyPage) return; // l'utente è già tornato indietro
    if (e.message === CANCELLED) return back();
    view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return;
  }
  if (S.stack[S.stack.length - 1]?.[0] !== historyPage) return;
  // prove registrate in-app: collegate alle voci dello storico tramite feedback_id
  let voice = [];
  try { voice = (await rpc("quiz_voice_list", { p_token: S.token })).items || []; } catch {}
  if (S.stack[S.stack.length - 1]?.[0] !== historyPage) return;
  const byFb = {}; voice.forEach((x) => { if (x.feedback_id) byFb[x.feedback_id] = x; });
  if (!list.length) {
    view.innerHTML = `<div class="card empty">Nessuna spiegazione salvata.<br>Allenati con <b>Spiega a voce</b> e salva il feedback dell'IA: lo ritrovi qui.</div>`; return;
  }
  const byT = {}; list.forEach((f) => (byT[f.topic] ||= []).push(f));
  const rows = Object.entries(byT).map(([k, a]) => ({ k, n: a.length, avg: avgOf(a) }))
    .sort((a, b) => (a.avg ?? 99) - (b.avg ?? 99) || b.n - a.n);
  const all = avgOf(list);
  const cls = (v) => (v == null ? "" : v < 6 ? "fail" : v < 8 ? "mid" : "pass");
  view.innerHTML = `<div class="card">
      <div class="grid2 stats"><div><div class="big">${list.length}</div><div class="small muted">${list.length === 1 ? "prova" : "prove"}</div></div>
      <div><div class="big ${cls(all)}">${fmtScore(all)}</div><div class="small muted">voto medio</div></div></div>
      <h3>Per argomento</h3>
      <table class="fonti"><thead><tr><th>Argomento</th><th class="num">Prove</th><th class="num">Voto medio</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(TOPICS[r.k] || r.k || "–")}</td><td class="num">${r.n}</td><td class="num">${r.avg == null ? `<span class="muted">–</span>` : `<b class="${cls(r.avg)}">${fmtScore(r.avg)}</b>`}</td></tr>`).join("")}</tbody></table>
      <p class="small muted" style="margin-top:8px">In cima gli argomenti con il voto più basso: lì serve più allenamento.</p>
    </div>
    ${voiceTrend(voice)}
    <h3>Le tue prove</h3>
    <div id="hl">${list.map((f) => `<details class="card hist" data-id="${esc(f.id)}"><summary>
        <div class="row"><span class="small muted">${new Date(f.created_at).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span><span class="spacer"></span>${f.score == null ? `<span class="small muted">senza voto</span>` : `<b class="${cls(+f.score)}">${fmtScore(+f.score)}/10</b>`}</div>
        <div class="tag" style="display:inline-block;margin:6px 0">${esc(TOPICS[f.topic] || f.topic || "–")}</div>
        <div class="hist-task">${esc(f.task)}</div></summary>
      <div class="feedback">${esc(f.feedback || "(nessun testo)")}</div>
      <div class="row end">${byFb[f.id] ? `<button class="btn secondary" data-det="${esc(f.id)}">🔎 Vedi dettaglio</button>` : ""}<button class="btn ghost" data-del="${esc(f.id)}">🗑 Elimina</button></div></details>`).join("")}</div>`;
  $("#hl").onclick = async (e) => {
    const det = e.target.closest("[data-det]")?.dataset.det;
    if (det) {
      const f = list.find((x) => x.id === det);
      return go(voiceEvalDetail, byFb[det], { topic: f.topic, title: f.task });
    }
    const id = e.target.closest("[data-del]")?.dataset.del; if (!id) return;
    const v = byFb[id]; // prova in-app: si cancella con quiz_voice_delete (elimina anche la copia nello storico)
    if (!confirm(v ? "Eliminare questa prova? Si cancellano anche la trascrizione e il dettaglio della valutazione." : "Eliminare questa prova dallo storico?")) return;
    try {
      if (v) await userRpc("quiz_voice_delete", { p_id: v.id }); else await userRpc("quiz_feedback_delete", { p_id: id });
      toast("Prova eliminata"); historyPage();
    } catch (err) { if (err.message !== CANCELLED) toast(err.message); }
  };
}
// Andamento delle ultime 10 prove registrate in-app: voto e intercalari al minuto.
function voiceTrend(items) {
  const last = items.slice(0, 10).reverse(); // dalla più vecchia alla più recente
  if (!last.length) return "";
  const rows = last.map((x) => {
    const tot = Object.values(x.fillers || {}).reduce((a, n) => a + (+n || 0), 0);
    return { score: x.score == null ? null : +x.score, fpm: x.duration_sec > 0 ? tot / (x.duration_sec / 60) : null };
  });
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const avgS = mean(rows.filter((r) => r.score != null).map((r) => r.score)), avgF = mean(rows.filter((r) => r.fpm != null).map((r) => r.fpm));
  const fmt1 = (n) => (n == null ? "–" : (Math.round(n * 10) / 10).toLocaleString("it-IT"));
  return `<h3>Prove registrate nell'app</h3><div class="card">
    <div class="grid2 stats"><div><div class="big">${fmtScore(avgS)}</div><div class="small muted">voto medio (ultime ${last.length})</div></div>
    <div><div class="big">${fmt1(avgF)}</div><div class="small muted">intercalari al minuto</div></div></div>
    <div class="trend" aria-label="Andamento delle ultime prove">${rows.map((r) => `<div class="trend-col" title="Voto ${fmtScore(r.score)} · ${fmt1(r.fpm)} intercalari/min">
      <div class="trend-bar"><i style="height:${(r.score || 0) * 10}%"></i></div><div class="trend-v">${fmtScore(r.score)}</div><div class="trend-f">${fmt1(r.fpm)}</div></div>`).join("")}</div>
    <p class="small muted" style="margin-top:6px">Colonne: voto di ogni prova, dalla più vecchia alla più recente. Sotto, in grigio, gli intercalari al minuto (meno è meglio).</p></div>`;
}
// Dettaglio di una prova in-app aperto dallo storico.
function voiceEvalDetail(item, task) {
  const pool = S.questions.filter((q) => q.topic === item.topic), ctx = { pool: pool.length ? pool : S.questions, topics: item.topic ? [item.topic] : [] };
  // con una domanda precisa i punti chiave li ricava la funzione; altrimenti si ricavano dall'argomento
  const q = item.question_id && S.questions.find((x) => x.id === item.question_id);
  const again = { ...task, dur: item.kind, questionId: q ? q.id : undefined, points: q ? [q] : keyPoints([ctx.pool]) };
  renderVoiceEval(item, {
    retry: async () => { if (store.get("voiceConsent", null) || (await voicePrivacy())) go(voiceRecord, again, item.kind, ctx); },
    other: () => go(voiceTask, ctx.pool, ctx.topics),
    close: () => back(),
  });
}

/* ---------- i miei risultati ---------- */
const RES_LABEL = { quiz: "📝 Quiz", simulazione: "⏱️ Simulazione", quiz_voce: "🎙️ Quiz a voce", simulazione_voce: "🎙️ Simulazione a voce" };
const resTopic = (t) => (!t || t === "tutti" ? "Tutti gli argomenti" : t === "vari" ? "Più argomenti" : t.split(",").map((k) => TOPICS[k] || k).join(", "));
const fmtPct = (n) => Math.round(+n) + "%";
async function resultsPage(filter = "all") {
  setTitle("I miei risultati", true);
  if (!navigator.onLine) { view.innerHTML = `<div class="card empty">📡 I risultati richiedono la connessione.</div>`; return; }
  view.innerHTML = `<div class="card empty">Caricamento…</div>`;
  let list;
  try { list = await userRpc("quiz_result_list"); }
  catch (e) {
    if (S.stack[S.stack.length - 1]?.[0] !== resultsPage) return;
    if (e.message === CANCELLED) return back();
    view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return;
  }
  if (S.stack[S.stack.length - 1]?.[0] !== resultsPage) return;
  S.stack[S.stack.length - 1][1] = [filter];
  const draw = () => {
    const shown = list.filter((r) => filter === "all" || r.mode === filter);
    const avg = shown.length ? shown.reduce((a, r) => a + +r.score, 0) / shown.length : null;
    const best = shown.reduce((b, r) => (!b || +r.score > +b.score ? r : b), null);
    view.innerHTML = `
      <div class="chips" id="rf">${[["all", "Tutte"], ...Object.entries(RES_LABEL)].map(([k, v]) => `<button class="chip" data-f="${k}" aria-pressed="${filter === k}">${k === "all" ? v : v.replace(/^\S+ /, "")}</button>`).join("")}</div>
      <div class="card" style="margin-top:12px"><div class="stats res-stats">
        <div><div class="big">${shown.length}</div><div class="small muted">${shown.length === 1 ? "prova" : "prove"}</div></div>
        <div><div class="big">${avg == null ? "–" : fmtPct(avg)}</div><div class="small muted">media</div></div>
        <div><div class="big pass">${best ? fmtPct(best.score) : "–"}</div><div class="small muted">miglior risultato</div></div></div></div>
      ${shown.length ? `<div id="rl">${shown.map((r) => {
        const sim = r.mode === "simulazione" || r.mode === "simulazione_voce", wrong = Array.isArray(r.wrong_ids) ? r.wrong_ids.length : 0;
        return `<div class="card res">
          <div class="row"><span class="small muted">${new Date(r.created_at).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span><span class="spacer"></span>
            ${sim && r.passed != null ? `<span class="tag ${r.passed ? "on" : "lock"}">${r.passed ? "Promosso" : "Non promosso"}</span>` : ""}</div>
          <div class="row" style="margin-top:4px"><b class="res-mode">${RES_LABEL[r.mode] || esc(r.mode)}</b><span class="spacer"></span><b class="${+r.score >= 80 ? "pass" : +r.score >= 60 ? "mid" : "fail"}">${fmtPct(r.score)}</b></div>
          <div class="small muted">${esc(resTopic(r.topic))} · ${r.correct}/${r.total} corrette</div>
          <div class="row end" style="margin-top:8px">${wrong ? `<button class="btn secondary" data-rev="${esc(r.id)}">🔁 Ripassa gli errori (${wrong})</button>` : ""}<button class="btn ghost" data-del="${esc(r.id)}">🗑 Elimina</button></div>
        </div>`;
      }).join("")}</div>` : `<div class="card empty">${list.length ? "Nessun risultato con questo filtro." : "Nessun risultato salvato.<br>Finisci un quiz o una simulazione: il risultato arriva qui."}</div>`}`;
    $("#rf").onclick = (e) => { const b = e.target.closest(".chip"); if (!b) return; filter = b.dataset.f; S.stack[S.stack.length - 1][1] = [filter]; draw(); };
    if ($("#rl")) $("#rl").onclick = async (e) => {
      const rev = e.target.closest("[data-rev]")?.dataset.rev, del = e.target.closest("[data-del]")?.dataset.del;
      if (rev) {
        const r = list.find((x) => x.id === rev), ids = new Set(r.wrong_ids);
        const qs = S.questions.filter((q) => ids.has(q.id)); // solo le domande ancora attive
        if (!qs.length) return toast("Le domande sbagliate non sono più disponibili.");
        if (qs.length < ids.size) toast(`${ids.size - qs.length} domande non sono più disponibili: ripassi le altre ${qs.length}.`);
        return go(runQuiz, { list: shuffle(qs), mode: "train", topic: r.mode.startsWith("simulazione") ? "tutti" : r.topic });
      }
      if (del) {
        if (!confirm("Eliminare questo risultato?")) return;
        try { await userRpc("quiz_result_delete", { p_id: del }); list = list.filter((x) => x.id !== del); toast("Risultato eliminato"); draw(); }
        catch (err) { if (err.message !== CANCELLED) toast(err.message); }
      }
    };
  };
  draw();
}

/* ---------- podcast ---------- */
const POD_MAX = 50 * 1024 * 1024;
const POD_TYPES = ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/ogg", "audio/webm"];
const POD_EXT = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", aac: "audio/aac", webm: "audio/webm" };
const POD_RATES = [1, 1.25, 1.5];
const podTopic = (k) => TOPICS[k] || (k === "generale" ? "Generale" : k || "Generale");
const podType = (f) => f.type || POD_EXT[(f.name.split(".").pop() || "").toLowerCase()] || "";
const fmtDur = (s) => {
  if (!(s > 0)) return "";
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${String(m).padStart(2, "0")}:${x}`;
};
const fmtMB = (b) => (b / 1048576).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " MB";
const fmtDay = (d) => new Date(d).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
const byTopicOrder = (a, b) => { const o = Object.keys(TOPICS), i = (k) => (o.includes(k) ? o.indexOf(k) : 999); return i(a) - i(b) || String(a).localeCompare(b); };
// Un solo audio alla volta in tutta l'app.
document.addEventListener("play", (e) => document.querySelectorAll("audio").forEach((a) => a !== e.target && a.pause()), true);

async function podcastPage() {
  setTitle("Podcast", true);
  view.innerHTML = `<div class="card empty">Caricamento…</div>`;
  let list;
  try {
    if (!navigator.onLine) throw new Error("offline");
    list = (await podcastApi({ action: "list", code: S.user.code })).podcasts || [];
  } catch (e) {
    if (S.stack[S.stack.length - 1]?.[0] !== podcastPage) return; // l'utente è già tornato indietro
    if (/codice_non_valido/.test(e.message)) { toast("Il codice corso è cambiato: rientra."); login(); return; }
    view.innerHTML = `<div class="card empty">📡 Per ascoltare i podcast serve la connessione.</div>`; return;
  }
  if (S.stack[S.stack.length - 1]?.[0] !== podcastPage) return;
  renderPodcasts(list, "all");
}
function renderPodcasts(list, filter) {
  const note = `<p class="small muted" style="margin-top:16px">Podcast di ripasso generati con l'intelligenza artificiale a partire dai documenti del corso: possono contenere imprecisioni, in caso di dubbio fa fede il testo originale (vedi Fonti).</p>`;
  if (!list.length) { view.innerHTML = `<div class="card empty">Nessun podcast disponibile per ora.</div>${note}`; return; }
  const rate = store.get("podrate", 1), seen = store.get("podseen", {});
  const topics = [...new Set(list.map((p) => p.topic || "generale"))].sort(byTopicOrder);
  const shown = topics.filter((t) => filter === "all" || t === filter);
  view.innerHTML = `
    <div class="chips" id="ptop"><button class="chip" data-t="all" aria-pressed="${filter === "all"}">Tutti</button>${topics.map((t) => `<button class="chip" data-t="${esc(t)}" aria-pressed="${filter === t}">${esc(podTopic(t))}</button>`).join("")}</div>
    <div class="row" style="margin-top:10px"><span class="small muted">Velocità</span><div class="chips" id="prate">${POD_RATES.map((r) => `<button class="chip" data-r="${r}" aria-pressed="${rate === r}">${String(r).replace(".", ",")}x</button>`).join("")}</div></div>
    ${shown.map((t) => `<h3>${esc(podTopic(t))}</h3>` + list.filter((p) => (p.topic || "generale") === t).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map((p) => `
      <div class="card pod" data-id="${esc(p.id)}">
        <div class="row"><b class="pod-title">${esc(p.title)}</b><span class="spacer"></span>${seen[p.id] ? '<span class="seen">✓ ascoltato</span>' : ""}</div>
        <div class="small muted">${[esc(podTopic(p.topic)), fmtDur(p.duration_sec), fmtDay(p.created_at)].filter(Boolean).join(" · ")}</div>
        ${p.description ? `<p class="small">${esc(p.description)}</p>` : ""}
        <audio controls preload="none" src="${esc(p.url)}" data-id="${esc(p.id)}" data-dur="${+p.duration_sec || ""}"></audio>
      </div>`).join("")).join("")}
    ${note}`;
  const savePos = (a) => { if (a.ended || !(a.currentTime > 0)) return; const p = store.get("podpos", {}); p[a.dataset.id] = Math.floor(a.currentTime); store.set("podpos", p); };
  view.querySelectorAll("audio").forEach((a) => {
    a.defaultPlaybackRate = a.playbackRate = rate;
    a.onloadedmetadata = () => {
      const s = store.get("podpos", {})[a.dataset.id];
      const d = isFinite(a.duration) ? a.duration : +a.dataset.dur || Infinity; // senza durata dal file uso quella registrata
      if (s && d - s > 10) a.currentTime = s;
      a.playbackRate = store.get("podrate", 1);
    };
    a.ontimeupdate = () => { if (Date.now() - (a._saved || 0) >= 5000) { a._saved = Date.now(); savePos(a); } };
    a.onpause = () => savePos(a);
    a.onended = () => {
      const p = store.get("podpos", {}); delete p[a.dataset.id]; store.set("podpos", p);
      const s = store.get("podseen", {}); s[a.dataset.id] = Date.now(); store.set("podseen", s);
      const row = a.closest(".pod").querySelector(".row");
      if (!row.querySelector(".seen")) row.insertAdjacentHTML("beforeend", '<span class="seen">✓ ascoltato</span>');
    };
  });
  $("#ptop").onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    view.querySelectorAll("audio").forEach((a) => { savePos(a); a.pause(); });
    renderPodcasts(list, b.dataset.t);
  };
  $("#prate").onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    const r = +b.dataset.r; store.set("podrate", r);
    $("#prate").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
    view.querySelectorAll("audio").forEach((a) => (a.defaultPlaybackRate = a.playbackRate = r));
  };
}

// Area amministratore: caricamento ed elenco dei podcast.
function podAdminError(e) {
  if (/pin_non_valido/.test(e.message)) { S.adminPin = null; S.admin = null; toast("PIN amministratore non più valido: rientra."); adminLogin(); return; }
  toast(errMsg(e));
}
function putWithProgress(url, file, type, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url); x.setRequestHeader("Content-Type", type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error("file_non_caricato")));
    x.onerror = () => reject(new Error("Failed to fetch"));
    x.send(file);
  });
}
async function adminPodcasts(ap) {
  ap.innerHTML = `<div class="card"><h2>Carica un nuovo podcast</h2>
    <form id="pform" novalidate>
      <label for="pfile">File audio (MP3, M4A, WAV, OGG, AAC, WEBM · max 50 MB)</label><input id="pfile" type="file" accept="audio/*">
      <p class="small muted" id="pinfo"></p>
      <label for="ptopic">Argomento</label><select id="ptopic">${Object.entries(TOPICS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}<option value="generale">Generale</option></select>
      <label for="ptitle">Titolo</label><input id="ptitle" type="text" required maxlength="200">
      <label for="pdesc">Descrizione (facoltativa)</label><textarea id="pdesc" maxlength="2000"></textarea>
      <div id="pprog" hidden style="margin-top:12px"><div class="bar"><i style="width:0%"></i></div><p class="small muted" id="ppct">0%</p></div>
      <button class="btn block" id="pgo" style="margin-top:12px">Carica e pubblica</button>
    </form></div>
    <div id="plist"><div class="card empty">Caricamento…</div></div>`;
  let dur = null, pick = 0;
  $("#pfile").onchange = () => {
    const f = $("#pfile").files[0], my = ++pick; dur = null; $("#pinfo").textContent = "";
    if (!f) return;
    if (!$("#ptitle").value.trim()) $("#ptitle").value = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    $("#pinfo").textContent = fmtMB(f.size);
    const u = URL.createObjectURL(f), a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => { URL.revokeObjectURL(u); if (my !== pick) return; dur = isFinite(a.duration) ? Math.round(a.duration) : null; $("#pinfo").textContent = `${fmtMB(f.size)}${dur ? " · durata " + fmtDur(dur) : ""}`; };
    a.onerror = () => { URL.revokeObjectURL(u); if (my === pick) $("#pinfo").textContent = `${fmtMB(f.size)} · durata non leggibile`; };
    a.src = u;
  };
  $("#pform").onsubmit = async (e) => {
    e.preventDefault();
    const f = $("#pfile").files[0], type = f ? podType(f) : "", title = $("#ptitle").value.trim();
    if (!f) return toast("Scegli un file audio");
    if (f.size > POD_MAX) return toast("File oltre 50 MB: convertilo in MP3 e riprova");
    if (!POD_TYPES.includes(type)) return toast(ERRORS.formato_non_supportato);
    if (!title) return toast("Scrivi il titolo");
    const btn = $("#pgo"), bar = $("#pprog i"), pct = $("#ppct");
    const show = (p, t) => { $("#pprog").hidden = false; bar.style.width = Math.round(p * 100) + "%"; pct.textContent = t || Math.round(p * 100) + "%"; };
    btn.disabled = true; show(0, "Preparazione…");
    try {
      const up = await podcastApi({ action: "upload_url", pin: S.adminPin, contentType: type, size: f.size });
      await putWithProgress(up.signedUrl, f, type, (p) => show(p));
      show(1, "Registrazione…");
      await podcastApi({ action: "register", pin: S.adminPin, path: up.path, topic: $("#ptopic").value, title, description: $("#pdesc").value.trim(), size: f.size, duration: dur });
      toast("Podcast pubblicato"); adminPodcasts(ap);
    } catch (err) { $("#pprog").hidden = true; podAdminError(err); }
    finally { btn.disabled = false; }
  };
  let list;
  try { list = (await podcastApi({ action: "admin_list", pin: S.adminPin })).podcasts || []; }
  catch (err) { if (!ap.isConnected) return; $("#plist").innerHTML = `<div class="card empty">${esc(errMsg(err))}</div>`; if (/pin_non_valido/.test(err.message)) podAdminError(err); return; }
  if (!ap.isConnected) return;
  list.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  $("#plist").innerHTML = `<h3>Podcast caricati (${list.length})</h3>` + (list.length ? list.map((p) => `<div class="card pod">
      <div class="row"><b class="pod-title">${esc(p.title)}</b><span class="spacer"></span><span class="tag ${p.active ? "on" : "off"}">${p.active ? "Attivo" : "Nascosto"}</span></div>
      <div class="small muted">${[esc(podTopic(p.topic)), fmtDur(p.duration_sec), p.size_bytes ? fmtMB(p.size_bytes) : "", fmtDay(p.created_at)].filter(Boolean).join(" · ")}</div>
      ${p.description ? `<p class="small">${esc(p.description)}</p>` : ""}
      ${p.url ? `<audio controls preload="none" src="${esc(p.url)}"></audio>` : ""}
      <div class="row end" style="margin-top:10px"><button class="btn secondary" data-edit="${esc(p.id)}">Modifica</button><button class="btn secondary" data-act="${esc(p.id)}">${p.active ? "Nascondi" : "Pubblica"}</button><button class="btn danger" data-del="${esc(p.id)}">Elimina</button></div>
    </div>`).join("") : `<div class="card empty">Nessun podcast caricato.</div>`);
  $("#plist").onclick = async (e) => {
    const b = e.target.closest("button[data-edit],button[data-act],button[data-del]"); if (!b) return;
    const p = list.find((x) => x.id === (b.dataset.edit || b.dataset.act || b.dataset.del));
    if (b.dataset.edit) {
      return dialog(`<h2>Modifica podcast</h2>
        <label for="et">Titolo</label><input id="et" type="text" required maxlength="200" value="${esc(p.title)}">
        <label for="eto">Argomento</label><select id="eto">${[...Object.entries(TOPICS), ["generale", "Generale"]].map(([k, v]) => `<option value="${k}" ${p.topic === k ? "selected" : ""}>${esc(v)}</option>`).join("")}${p.topic && !TOPICS[p.topic] && p.topic !== "generale" ? `<option value="${esc(p.topic)}" selected>${esc(p.topic)}</option>` : ""}</select>
        <label for="ed">Descrizione</label><textarea id="ed" maxlength="2000">${esc(p.description || "")}</textarea>`,
        async (f) => {
          try { await podcastApi({ action: "update", pin: S.adminPin, id: p.id, title: $("#et", f).value.trim(), topic: $("#eto", f).value, description: $("#ed", f).value.trim() }); }
          catch (err) { if (/pin_non_valido/.test(err.message)) { podAdminError(err); return; } throw new Error(errMsg(err)); }
          toast("Podcast aggiornato"); adminPodcasts(ap);
        }, { ok: "Salva" });
    }
    if (b.dataset.del && !confirm("Eliminare definitivamente il podcast e il file audio?")) return;
    b.disabled = true;
    try {
      if (b.dataset.act) { await podcastApi({ action: "update", pin: S.adminPin, id: p.id, active: !p.active }); toast(p.active ? "Podcast nascosto ai corsisti" : "Podcast pubblicato"); }
      else { await podcastApi({ action: "delete", pin: S.adminPin, id: p.id }); toast("Podcast eliminato"); }
      adminPodcasts(ap);
    } catch (err) { b.disabled = false; podAdminError(err); }
  };
}

/* ---------- fonti ---------- */
function fontiPage() {
  setTitle("Fonti", true);
  view.innerHTML = `<div class="card"><h2>Documenti di riferimento</h2>
    <table class="fonti"><thead><tr><th>Documento</th><th>Versione</th></tr></thead>
    <tbody>${FONTI.map(([d, v]) => `<tr><td>${esc(d)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table>
    <p class="small muted" style="margin-top:14px">Strumento di studio non ufficiale. In caso di dubbio fa fede il testo dei documenti originali.
    Per segnalare un documento più recente o proporne uno nuovo, scrivi all'amministratore.</p></div>`;
}

/* ---------- amministratore ---------- */
function adminLogin() {
  setTitle("Area amministratore", true);
  if (S.adminPin) return adminPanel();
  view.innerHTML = `<div class="card"><form id="af"><label for="pin">PIN amministratore</label><input id="pin" type="password" inputmode="numeric" required autocomplete="off">
    <button class="btn block" style="margin-top:12px">Entra</button></form></div>`;
  $("#af").onsubmit = async (e) => {
    e.preventDefault();
    try { S.admin = await rpc("quiz_admin_list", { p_pin: $("#pin").value }); S.adminPin = $("#pin").value; adminPanel(); }
    catch (err) { toast(/pin_non_valido/.test(err.message) ? "PIN non valido" : "Connessione non riuscita"); }
  };
}
async function adminRefresh() { S.admin = await rpc("quiz_admin_list", { p_pin: S.adminPin }); await loadQuestions(S.user.code).catch(() => {}); }
function adminPanel(tab = "prop") {
  setTitle("Area amministratore", true);
  const A = S.admin;
  const tabs = { prop: `Proposte (${A.proposals.length})`, rep: `Segnalazioni (${A.reports.length})`, q: "Domande", users: "Corsisti", pod: "Podcast", set: "Impostazioni" };
  view.innerHTML = `<div class="tabs">${Object.entries(tabs).map(([k, v]) => `<button class="chip" data-t="${k}" aria-pressed="${k === tab}">${v}</button>`).join("")}</div><div id="ap"></div>`;
  view.querySelector(".tabs").onclick = (e) => { const b = e.target.closest(".chip"); if (b) adminPanel(b.dataset.t); };
  const cur = view.querySelector('.tabs [aria-pressed="true"]'), tb = cur.parentElement;
  tb.scrollLeft = Math.max(0, cur.offsetLeft - tb.offsetLeft - (tb.clientWidth - cur.offsetWidth) / 2); // scheda attiva sempre visibile
  const ap = $("#ap");
  if (tab === "prop") {
    ap.innerHTML = A.proposals.length ? A.proposals.map((p, i) => `<div class="card"><div class="small muted">${esc(p.author)} · ${new Date(p.created_at).toLocaleString("it-IT")}</div>
      <div class="question">${esc(p.payload.question)}</div>
      <ol type="A">${p.payload.options.map((o, j) => `<li ${j === p.payload.answer ? 'style="color:var(--ok);font-weight:600"' : ""}>${esc(o)}</li>`).join("")}</ol>
      <div class="small muted">${esc(p.payload.explanation)} <i>(${esc(p.payload.source)})</i></div>
      <div class="row end" style="margin-top:10px"><button class="btn secondary" data-rej="${i}">Scarta</button><button class="btn" data-ok="${i}">Rivedi e approva</button></div></div>`).join("") : `<div class="card empty">Nessuna proposta in attesa.</div>`;
    ap.onclick = async (e) => {
      const ok = e.target.dataset.ok, rej = e.target.dataset.rej;
      if (rej != null) { if (!confirm("Scartare questa proposta?")) return; await rpc("quiz_admin_set_status", { p_pin: S.adminPin, p_kind: "proposal", p_id: A.proposals[rej].id, p_status: "scartata" }); await adminRefresh(); adminPanel("prop"); }
      if (ok != null) { const p = A.proposals[ok]; editQuestion({ ...p.payload, status: "verificata", origin: "proposta:" + p.author }, async () => rpc("quiz_admin_set_status", { p_pin: S.adminPin, p_kind: "proposal", p_id: p.id, p_status: "approvata" }), "prop"); }
    };
  } else if (tab === "rep") {
    ap.innerHTML = A.reports.length ? A.reports.map((r, i) => `<div class="card"><div class="small muted">${esc(r.author)} · ${new Date(r.created_at).toLocaleString("it-IT")}</div>
      <div style="font-weight:600;margin:6px 0">${esc(r.question)}</div><div class="explain ko">${esc(r.message)}</div>
      <div class="row end" style="margin-top:10px"><button class="btn secondary" data-close="${i}">Chiudi</button><button class="btn" data-edit="${i}">Correggi domanda</button></div></div>`).join("") : `<div class="card empty">Nessuna segnalazione aperta.</div>`;
    ap.onclick = async (e) => {
      const c = e.target.dataset.close, ed = e.target.dataset.edit;
      const closeIt = (r) => rpc("quiz_admin_set_status", { p_pin: S.adminPin, p_kind: "report", p_id: r.id, p_status: "chiusa" });
      if (c != null) { await closeIt(A.reports[c]); await adminRefresh(); adminPanel("rep"); }
      if (ed != null) { const r = A.reports[ed]; const q = S.questions.find((x) => x.id === r.question_id) || A.inactive.find((x) => x.id === r.question_id); if (q) editQuestion(q, () => closeIt(r), "rep"); }
    };
  } else if (tab === "q") {
    ap.innerHTML = `<div class="card"><div class="row"><input type="text" id="qs" placeholder="Cerca nel testo…" style="flex:1"><button class="btn" id="nq">+ Nuova</button></div>
      <div class="chips" style="margin-top:10px"><button class="chip" id="fv" aria-pressed="false">Solo da validare</button><button class="chip" id="fi" aria-pressed="false">Disattivate (${A.inactive.length})</button></div></div><div id="ql"></div>`;
    let onlyVal = false, inact = false;
    const draw = () => {
      const term = $("#qs").value.toLowerCase();
      const src = inact ? A.inactive : S.questions;
      const list = src.filter((q) => (!onlyVal || q.status === "da_validare") && (!term || (q.question + q.options.join(" ")).toLowerCase().includes(term))).slice(0, 60);
      $("#ql").innerHTML = `<p class="small muted">${list.length} risultati${list.length === 60 ? " (primi 60)" : ""}</p>` + list.map((q) => `<div class="card" data-id="${q.id}" style="cursor:pointer">${qHeader(q)}<div>${esc(q.question)}</div></div>`).join("");
    };
    $("#qs").oninput = draw;
    $("#fv").onclick = (e) => { onlyVal = !onlyVal; e.target.setAttribute("aria-pressed", onlyVal); draw(); };
    $("#fi").onclick = (e) => { inact = !inact; e.target.setAttribute("aria-pressed", inact); draw(); };
    $("#nq").onclick = () => editQuestion({ status: "verificata" }, null, "q");
    $("#ql").onclick = (e) => { const c = e.target.closest("[data-id]"); if (!c) return; const q = (inact ? A.inactive : S.questions).find((x) => x.id === c.dataset.id); editQuestion(q, null, "q"); };
    draw();
  } else if (tab === "users") {
    adminUsers(ap);
  } else if (tab === "pod") {
    adminPodcasts(ap);
  } else {
    ap.innerHTML = `<div class="card"><h2>Codice corso</h2><p class="small muted">Da comunicare ai corsisti. Cambiandolo, chi è già dentro dovrà reinserirlo.</p>
      <div class="row"><input type="text" id="cc" placeholder="Nuovo codice corso" style="flex:1"><button class="btn" id="scc">Salva</button></div></div>
      <div class="card"><h2>PIN iniziale comune</h2><p class="small muted">Lo usano i corsisti al primo accesso all'app e dopo un azzeramento; poi ognuno sceglie il suo. Chi ha già il PIN personale non cambia nulla.</p>
      <div class="row"><input type="password" id="dp" inputmode="numeric" maxlength="8" placeholder="Nuovo PIN iniziale (4-8 cifre)" style="flex:1"><button class="btn" id="sdp">Salva</button></div></div>
      <div class="card"><h2>PIN amministratore</h2><div class="row"><input type="password" id="np" placeholder="Nuovo PIN" style="flex:1"><button class="btn" id="snp">Salva</button></div></div>
      <div class="card"><button class="btn secondary block" id="lo">Esci dall'area amministratore</button></div>`;
    $("#scc").onclick = async () => { const v = $("#cc").value.trim(); if (v.length < 4) return toast("Almeno 4 caratteri"); await rpc("quiz_admin_set_code", { p_pin: S.adminPin, p_key: "course_code", p_new: v }); S.user.code = v; store.set("user", S.user); toast("Codice corso aggiornato"); };
    $("#snp").onclick = async () => { const v = $("#np").value.trim(); if (v.length < 4) return toast("Almeno 4 caratteri"); await rpc("quiz_admin_set_code", { p_pin: S.adminPin, p_key: "admin_pin", p_new: v }); S.adminPin = v; toast("PIN aggiornato"); };
    $("#sdp").onclick = async () => {
      const v = $("#dp").value.trim(); if (!/^\d{4,8}$/.test(v)) return toast("Il PIN iniziale deve avere da 4 a 8 cifre");
      try { await rpc("quiz_admin_set_code", { p_pin: S.adminPin, p_key: "default_pin", p_new: v }); $("#dp").value = ""; toast("PIN iniziale aggiornato"); }
      catch (e) { toast(errMsg(e)); }
    };
    $("#lo").onclick = () => { S.adminPin = null; S.admin = null; home(); };
  }
}
async function adminUsers(ap) {
  ap.innerHTML = `<div class="card empty">Caricamento…</div>`;
  let users;
  try { users = (await rpc("quiz_admin_users", { p_pin: S.adminPin })) || []; }
  catch (e) { ap.innerHTML = `<div class="card empty">${esc(errMsg(e))}</div>`; return; }
  if (!ap.isConnected) return;
  const when = (d) => (d ? new Date(d).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "mai");
  users.sort((a, b) => (Date.parse(b.last_seen) || 0) - (Date.parse(a.last_seen) || 0)); // il più recente in cima
  ap.innerHTML = `<p class="small muted">Ultimo accesso = ultima apertura dell'app con connessione. Da questa versione il PIN è obbligatorio, quindi compaiono tutti i corsisti man mano che aggiornano l'app. Risultati e voti sono privati e non si vedono qui.</p>
    ${users.length ? users.map((u) => `<div class="card"><div class="row"><b style="color:var(--text)">${esc(u.name)}</b><span class="spacer"></span>
      ${u.locked ? '<span class="tag lock">bloccato</span>' : ""}${u.must_change ? '<span class="tag val">deve scegliere il PIN</span>' : ""}</div>
      <div class="small muted" style="margin:6px 0">Ultimo accesso: ${when(u.last_seen)}</div>
      <div class="row end"><button class="btn secondary" data-reset="${esc(u.id)}" data-name="${esc(u.name)}">Azzera PIN</button></div></div>`).join("") : `<div class="card empty">Nessun corsista ha ancora fatto l'accesso con il PIN.</div>`}`;
  ap.onclick = async (e) => {
    const b = e.target.closest("[data-reset]"); if (!b) return;
    if (!confirm(`Azzerare il PIN di ${b.dataset.name}? Rientrerà con il PIN iniziale comune e ne sceglierà uno nuovo. I suoi dati restano.`)) return;
    try { await rpc("quiz_admin_reset_user_pin", { p_pin: S.adminPin, p_user_id: b.dataset.reset }); toast(`PIN di ${b.dataset.name} azzerato`); adminUsers(ap); }
    catch (err) { toast(errMsg(err)); }
  };
}
function editQuestion(q, after, tabBack) {
  setTitle(q.id ? "Modifica domanda" : "Nuova domanda", true);
  view.innerHTML = `<div class="card"><form id="ef">${questionForm(q)}
    <label><input type="checkbox" id="q_sit" ${q.situational ? "checked" : ""}> Caso pratico (situazionale)</label>
    <label for="q_st">Stato</label><select id="q_st"><option value="verificata" ${q.status !== "da_validare" ? "selected" : ""}>Verificata</option><option value="da_validare" ${q.status === "da_validare" ? "selected" : ""}>Da validare</option></select>
    <label><input type="checkbox" id="q_ac" ${q.active === false ? "" : "checked"}> Attiva (visibile nel quiz)</label>
    <div class="grid2" style="margin-top:14px"><button type="button" class="btn secondary" id="cx">Annulla</button><button class="btn">Salva</button></div></form></div>`;
  $("#cx").onclick = () => adminPanel(tabBack);
  $("#ef").onsubmit = async (e) => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true;
    try {
      const d = { ...readQuestionForm($("#ef")), id: q.id || "", origin: q.origin, situational: $("#q_sit").checked, status: $("#q_st").value, active: $("#q_ac").checked };
      if (new Set(d.options).size < 4) throw new Error("Le 4 risposte devono essere diverse.");
      await rpc("quiz_admin_upsert_question", { p_pin: S.adminPin, p_q: d });
      if (after) await after();
      await adminRefresh(); toast("Salvato"); adminPanel(tabBack);
    } catch (err) { toast(err.message); btn.disabled = false; }
  };
}

/* ---------- avvio ---------- */
updateNet();
// Aggiornamento automatico: quando il service worker di una nuova versione prende il controllo, la pagina si ricarica
// (subito, o alla fine del quiz in corso).
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").then((reg) => {
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || S.reloadPending) return; // primo avvio: niente da ricaricare
    if (!S.inProgress && !$("#dlg").open) return location.reload();
    // quiz in corso: si aggiorna al ritorno alla home, oppure subito con il pulsante
    S.reloadPending = true;
    const bar = document.createElement("div");
    bar.className = "update-bar"; bar.setAttribute("role", "status");
    bar.innerHTML = `<span>Nuova versione disponibile</span><button class="btn">Aggiorna ora</button>`;
    bar.querySelector("button").onclick = () => { if (!S.inProgress || confirm("Aggiornare adesso? Il quiz in corso si interrompe (le risposte date restano nelle statistiche).")) location.reload(); };
    document.body.appendChild(bar);
  });
}
// Dopo un aggiornamento la home mostra una volta le novità (non al primo utilizzo in assoluto).
{
  const prev = store.get("version", null);
  if (prev !== CFG.appVersion) { if (prev || S.user) S.updatedFrom = prev || "precedente"; store.set("version", CFG.appVersion); }
}
if (S.user && S.questions.length) {
  home(); pingUser();
  if (navigator.onLine) loadQuestions(S.user.code).then(() => { if (S.stack.length <= 1 && S.stack[0]?.[0] === home) home(); }).catch((e) => { if (/codice_non_valido/.test(e.message)) login(); });
}
else login();
