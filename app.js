import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, onSnapshot, addDoc, updateDoc, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, TEAM, PACKAGES, DAILY_GOAL, INTEREST_REASONS, NO_INTEREST_REASONS, EMAIL_TEMPLATES, SENDER_NAME } from "./config.js?v=20261204223835";
import * as G from "./gmail.js?v=20261204223835";
import {
  STATUS, DAY, MISSES_FOR_CALLBACK, startOfDay, telHref, cleanPhone, autoHotReason, isHot, isCallbackDue, nextStep, sortLeads, filterLeads,
  kpis, reasonStats, applyCallResult, isReplied, fmtDate, fmtDateTime, fmtDur, IMPORT_FIELDS, mapColumns, rowsToLeads
} from "./logic.js?v=20261204223835";

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);
setPersistence(auth, browserLocalPersistence).catch(() => {});

// ---------- State ----------
const S = {
  user: null, leads: [], calls: [], online: true,
  view: "dashboard", filter: "alle", search: "", scope: "me", limit: 150,
  active: loadActive(), flashId: null, importData: null,
  mail: { unread: 0, msgs: [], err: "" }, calWeek: 0
};
let unsubs = [];

function loadActive() { try { return JSON.parse(localStorage.getItem("cm_active") || "null"); } catch { return null; } }
function saveActive() { try { S.active ? localStorage.setItem("cm_active", JSON.stringify(S.active)) : localStorage.removeItem("cm_active"); } catch {} }

const $app = document.getElementById("app");
const $modal = document.getElementById("modal");
const $toast = document.getElementById("toast");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const me = () => S.user?.email || "";
const TEAM_RE = /^colben\.media(\+[a-z0-9]+)?@gmail\.com$/;
const isTeamEmail = e => !!e && (TEAM_RE.test(e) || !!TEAM[e]);
const nameOf = email => {
  if (!email) return "";
  if (TEAM[email]) return TEAM[email];
  const plus = /\+([a-z0-9]+)@/.exec(email);
  return plus ? plus[1][0].toUpperCase() + plus[1].slice(1) : email.split("@")[0];
};
const leadById = id => S.leads.find(l => l.id === id);
const now = () => Date.now();

function toast(msg) {
  $toast.textContent = msg; $toast.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("show"), 2600);
}
function fail(e) { console.error(e); toast("Fehler: " + (e?.message || e)); }

// ---------- Icons ----------
const LOGO = s => `<svg width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true"><path d="M31.3 8.7 A16 16 0 1 0 31.3 31.3" fill="none" stroke="#12307E" stroke-width="3" stroke-linecap="round"/><path d="M13 27 V14 L20 22 L27 14 V27" fill="none" stroke="#4F8EF7" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const PHONE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>`;
const HANGUP = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M3 14.5c5-4.7 13-4.7 18 0l-2.3 2.6-3.4-1.5v-2.4c-2.8-1-5.8-1-8.6 0v2.4l-3.4 1.5z"/></svg>`;
const FLAME = (c = "#EA580C") => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${c}" aria-hidden="true"><path d="M12 22c4 0 7-3 7-7 0-4-3-6-4-9-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 4-5 7 0 4 3 7 7 7z"/></svg>`;

// ---------- Auth ----------
onAuthStateChanged(auth, user => {
  S.user = user;
  unsubs.forEach(u => u()); unsubs = [];
  if (!user) { renderLogin(); return; }
  if (!isTeamEmail(user.email)) { $app.innerHTML = `<div class="login"><form><h1>Kein Zugriff</h1><p class="sub">${esc(user.email)} ist nicht im Team.</p><button class="btn" type="button" data-action="logout">Abmelden</button></form></div>`; return; }
  subscribe();
  render();
  setTimeout(pollMail, 2500);
});

function renderLogin(error = "") {
  $modal.innerHTML = "";
  $app.innerHTML = `
  <div class="login">
    <form id="loginForm">
      <div class="brand">${LOGO(44)}<span>Colben</span><b style="margin-left:-10px">Media</b></div>
      <h1 style="font-size:24px">Ab ans Telefon 📞</h1>
      <label class="lbl">E-Mail<input class="in" type="email" name="email" autocomplete="username" required></label>
      <label class="lbl">Passwort<input class="in" type="password" name="pw" autocomplete="current-password" required></label>
      ${error ? `<div class="err">${esc(error)}</div>` : ""}
      <button class="btn pri" type="submit">Anmelden</button>
      <span class="meta" style="text-align:center">Nur für das Colben-Media-Team</span>
    </form>
  </div>`;
  document.getElementById("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try { await signInWithEmailAndPassword(auth, fd.get("email"), fd.get("pw")); }
    catch { renderLogin("E-Mail oder Passwort falsch."); }
  });
}

function subscribe() {
  const onErr = e => { S.online = false; render(); fail(e); };
  unsubs.push(onSnapshot(collection(db, "leads"), snap => {
    S.online = true;
    S.leads = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    migrateOldCallbacks();
    // Lokalen aktiven Anruf verwerfen, wenn Lead gelöscht wurde
    if (S.active && !leadById(S.active.leadId)) { S.active = null; saveActive(); }
    render();
    // Nach Reload: beendeter, aber nicht ausgewerteter Anruf → Auswertung wieder öffnen
    if (S.active?.endedAt && !$modal.innerHTML) openCallModal();
  }, onErr));
  unsubs.push(onSnapshot(collection(db, "calls"), snap => {
    S.calls = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  }, onErr));
}

// Alte Version hat "Nicht erreicht" sofort in den Rückruf gesteckt → einmalig korrigieren
let migrated = false;
function migrateOldCallbacks() {
  if (migrated || !S.leads.length) return; migrated = true;
  const fix = S.leads.filter(l => l.status === "nicht_erreicht" && l.missCount == null && !l.callbackDone && (l.attempts || 0) < MISSES_FOR_CALLBACK);
  fix.forEach(l => updateDoc(doc(db, "leads", l.id), { missCount: l.attempts || 1, followUp: null, callbackDone: true }).catch(() => {}));
  if (fix.length) toast(`🧹 ${fix.length} Leads aus dem Rückruf zurück in die Liste (unter 3 Versuche)`);
}

// ---------- Render ----------
function render() {
  if (!S.user || !isTeamEmail(S.user.email)) return;
  // Fokus im Suchfeld erhalten
  const fe = document.activeElement, fid = fe?.id, sel = fid && fe.selectionStart;
  const y = window.scrollY;
  const view = S.view === "pipeline" ? viewPipeline() : S.view === "import" ? viewImport() : S.view === "kalender" ? viewCalendar() : viewDashboard();
  $app.innerHTML = header() + `<main class="wrap">${view}</main>`;
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { el.setSelectionRange(sel, sel); } catch {} } }
  window.scrollTo(0, y);
  if (S.view === "import") bindImport();
  tick();
}

function header() {
  const offers = S.leads.filter(l => l.status === "interesse" || l.status === "angebot").length;
  const todayCnt = calItems(startOfDay(now()), startOfDay(now()) + DAY).length;
  const nav = [["dashboard", "Dashboard"], ["kalender", `📅 Kalender ${todayCnt ? `<span class="count">${todayCnt}</span>` : ""}`], ["pipeline", `Angebote &amp; Gründe ${offers ? `<span class="count">${offers}</span>` : ""}`], ["import", "Import"]];
  return `
  <header class="top">
    <div class="brand">${LOGO(36)}<span>Colben</span><b style="margin-left:-10px">Media</b><span class="badge-crm">CRM</span></div>
    <nav class="nav">${nav.map(([v, l]) => `<button data-action="view" data-view="${v}" class="${S.view === v ? "on" : ""}">${l}</button>`).join("")}</nav>
    <div class="who">
      ${mailHeaderButton()}
      <span class="live ${S.online ? "" : "off"}"><i></i>${S.online ? "Live synchron" : "Offline"}</span>
      <span class="avatar" title="${esc(me())}">${esc(nameOf(me()).slice(0, 1).toUpperCase())}</span>
      <button class="linkbtn" data-action="logout">Abmelden</button>
    </div>
  </header>`;
}

function viewDashboard() {
  const t = now();
  const k = kpis({ leads: S.leads, calls: S.calls, packages: PACKAGES, scope: S.scope, email: me(), now: t });
  const goal = S.scope === "me" ? DAILY_GOAL : DAILY_GOAL * Object.keys(TEAM).length;
  const dateStr = new Date(t).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  const hot = sortLeads(S.leads.filter(isHot), t).slice(0, 6);
  const all = filterLeads(S.leads, S.filter, S.search, t);
  const list = sortLeads(all, t);
  // aktiver Anruf immer ganz oben
  if (S.active) { const i = list.findIndex(l => l.id === S.active.leadId); if (i > 0) list.unshift(list.splice(i, 1)[0]); }
  const cnt = f => filterLeads(S.leads, f, "", t).length;
  const filters = [["alle", "Alle offenen"], ["faellig", `Rückruf fällig · ${cnt("faellig")}`], ["heiss", `🔥 Heiß · ${cnt("heiss")}`], ["antworten", `📩 Antworten · ${cnt("antworten")}`], ["neu", `Neu · ${cnt("neu")}`], ["nicht_erreicht", `Nicht erreicht · ${cnt("nicht_erreicht")}`], ["interesse", `Interesse · ${cnt("interesse")}`], ["erledigt", "Erledigt"]];
  const delta = k.rateDelta == null ? "" : k.rateDelta >= 0 ? `<span class="up">▲ ${k.rateDelta} % zur Vorwoche</span>` : `<span class="down">▼ ${-k.rateDelta} % zur Vorwoche</span>`;

  return `
  <div class="headline">
    <div>
      <h1>Moin ${esc(nameOf(me()))}, los geht's 🔥</h1>
      <p class="sub">${esc(dateStr)} · ${k.due} Rückruf${k.due === 1 ? "" : "e"} fällig · Tagesziel ${goal} Anrufe</p>
    </div>
    <div class="chips">
      <button class="chip ${S.scope === "me" ? "on" : ""}" data-action="scope" data-scope="me">Nur ich</button>
      <button class="chip ${S.scope === "team" ? "on" : ""}" data-action="scope" data-scope="team">Team</button>
    </div>
  </div>

  ${S.active && leadById(S.active.leadId) && !S.active.endedAt ? leadOverview(leadById(S.active.leadId), { live: true }) : ""}

  <section class="kpis">
    <div class="kpi"><span class="kl">Anrufe gesamt</span><span class="kv">${k.total.toLocaleString("de-DE")}</span><span class="ks">seit Start</span></div>
    <div class="kpi dark"><span class="kl">Anrufe heute</span><span class="kv">${k.today}</span><div class="prog"><div style="width:${Math.min(100, Math.round(k.today / goal * 100))}%"></div></div><span class="ks">${k.today} / ${goal} · ${k.todayReached} erreicht</span></div>
    <div class="kpi"><span class="kl">Abnahmequote</span><span class="kv">${k.rate} %</span><span class="ks">${delta || "erreicht / angerufen"}</span></div>
    <div class="kpi"><span class="kl">Angebote raus</span><span class="kv">${k.offers}</span><span class="ks">${k.offersWeek} diese Woche</span></div>
    <div class="kpi"><span class="kl">Gewonnen</span><span class="kv">${k.won}</span><span class="ks">${k.revenue.toLocaleString("de-DE")} € Umsatz</span></div>
    <div class="kpi warn"><span class="kl">Rückrufe heute</span><span class="kv">${k.due}</span><span class="ks">${k.overdue} überfällig</span></div>
  </section>

  <section style="display:flex;flex-direction:column;gap:12px">
    <h2>${FLAME()} Heiße Leads <span class="meta" style="font-weight:500;font-size:14px">· zuerst anrufen</span></h2>
    ${hot.length ? `<div class="hotgrid">${hot.map(hotCard).join("")}</div>` : `<div class="empty">Noch keine heißen Leads. Markier sie nach dem Anruf mit 🔥 oder importier Leads mit Google-Bewertungen.</div>`}
  </section>

  <section class="card">
    <div class="cardhead">
      <h2>Lead-Liste <span class="meta" style="font-weight:500;font-size:14px">· ${all.length}</span></h2>
      <input id="search" class="search" type="search" placeholder="Suchen: Firma, Ort, Nummer …" value="${esc(S.search)}" data-action="search" aria-label="Leads suchen">
    </div>
    <div class="chips" style="padding:0 20px 16px">${filters.map(([f, l]) => `<button class="chip ${f === "faellig" ? "warn" : ""} ${S.filter === f ? "on" : ""}" data-action="filter" data-filter="${f}">${l}</button>`).join("")}</div>
    <div class="scroll"><div class="tbl">
      <div class="row head"><span></span><span>Firma</span><span>Status</span><span>Nächster Schritt</span><span>Versuche</span><span></span></div>
      ${list.length ? list.slice(0, S.limit).map(leadRow).join("") : `<div style="padding:28px 20px" class="meta">${S.leads.length ? "Nichts in diesem Filter." : "Noch keine Leads – ab zum Import!"}</div>`}
    </div></div>
    ${list.length > S.limit ? `<button class="more" data-action="more">Weitere ${Math.min(150, list.length - S.limit)} von ${list.length - S.limit} anzeigen</button>` : ""}
  </section>`;
}

function lockedByOther(l) {
  return l.lockedBy && l.lockedBy !== me() && l.lockedAt && now() - l.lockedAt < 45 * 60000;
}

function callButton(l) {
  if (S.active?.leadId === l.id) return `<button class="callbtn end" data-action="hangup" aria-label="Anruf beenden">${HANGUP}</button>`;
  if (lockedByOther(l)) return `<div class="lockinfo">📞 ${esc(nameOf(l.lockedBy))}</div>`;
  if (!telHref(l.phone)) return `<button class="callbtn" disabled aria-label="Keine Nummer">${PHONE}</button>`;
  return `<button class="callbtn" data-action="call" data-id="${l.id}" aria-label="${esc(l.name)} anrufen" ${S.active ? "disabled title='Erst laufenden Anruf beenden'" : ""}>${PHONE}</button>`;
}

function hotCard(l) {
  const why = l.hot ? l.hotReason : autoHotReason(l);
  return `
  <div class="hotcard">
    <div class="t">
      <button class="nm" data-action="detail" data-id="${l.id}">${esc(l.name)}</button>
      <span class="meta">${esc([l.city, STATUS[l.status]?.label].filter(Boolean).join(" · "))}</span>
      ${why ? `<span class="why ${l.hot ? "" : "auto"}">${l.hot ? "" : "Vorschlag: "}„${esc(why)}“</span>` : ""}
    </div>
    ${callButton(l)}
  </div>`;
}

function leadRow(l) {
  const t = now();
  const live = S.active?.leadId === l.id;
  const ns = nextStep(l, t);
  const showCheck = l.followUp && l.status !== "gewonnen";
  const st = STATUS[l.status] || STATUS.neu;
  return `
  <div class="row ${live ? "live" : ""} ${S.flashId === l.id ? "flash" : ""} ${l.callbackDone && showCheck ? "done" : ""}" id="row-${l.id}">
    ${live ? `<span style="width:12px;height:12px;border-radius:50%;background:#DC2626;margin-left:14px"></span>`
      : showCheck ? `<input class="cbx" type="checkbox" data-action="check" data-id="${l.id}" ${l.callbackDone ? "checked" : ""} aria-label="Rückruf erledigt">` : `<span></span>`}
    <div style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <span style="display:flex;gap:6px;align-items:center">${isHot(l) ? FLAME() : ""}<button class="nm" style="font-size:15px" data-action="detail" data-id="${l.id}">${esc(l.name)}</button>${isReplied(l) ? `<span class="replied" title="Hat per Mail geantwortet">📩 Antwort</span>` : ""}${l.email && G.gmailConfigured() ? `<button class="mailbtn" data-action="compose" data-id="${l.id}" title="Mail an ${esc(l.email)}" aria-label="Mail an ${esc(l.name)}">✉️</button>` : ""}</span>
      <span class="meta">${esc([l.city, cleanPhone(l.phone), l.category].filter(Boolean).join(" · "))}</span>
    </div>
    ${live ? `<span style="font-weight:700;color:#B91C1C">● Im Gespräch</span>` : `<span class="tag t-${l.status || "neu"}">${st.label}</span>`}
    ${live ? `<span class="timer" data-timer>${fmtDur((t - S.active.startedAt) / 1000)}</span>` : `<span class="next ${ns.overdue ? "overdue" : ""}">${esc(ns.text)}</span>`}
    <span style="font-size:14px;color:#5B6478">${l.attempts || 0}×</span>
    ${callButton(l)}
  </div>`;
}

function viewPipeline() {
  const t = now();
  const by = s => sortLeads(S.leads.filter(l => l.status === s), t);
  const lost = S.leads.filter(l => l.status === "verloren").sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const won = by("gewonnen").sort((a, b) => (b.wonAt || 0) - (a.wonAt || 0));
  const pkg = id => PACKAGES.find(p => p.id === id)?.name || "";
  const rs = reasonStats(S.leads);
  const card = (l, acts) => `
    <div class="pcard ${isHot(l) ? "hotb" : ""}">
      <button class="nm" style="font-size:15px" data-action="detail" data-id="${l.id}">${isHot(l) ? "🔥 " : ""}${esc(l.name)}</button>
      <span class="meta">${esc([pkg(l.package), nextStep(l, t).text].filter(s => s && s !== "–").join(" · ") || l.city || "")}</span>
      ${l.hot && l.hotReason ? `<span class="why">„${esc(l.hotReason)}“</span>` : ""}
      ${acts ? `<div class="acts">${acts}</div>` : ""}
    </div>`;
  const bars = (list, neg) => list.length ? (() => {
    const max = list[0].n;
    return list.slice(0, 8).map(r => `<div class="barrow"><div class="l"><span>${esc(r.t)}</span><strong>${r.n}</strong></div><div class="bar ${neg ? "neg" : ""}"><div style="width:${Math.round(r.n / max * 100)}%"></div></div></div>`).join("");
  })() : `<span class="meta">Noch keine Daten – kommt mit jedem Anruf.</span>`;

  return `
  <div class="headline"><div><h1>Angebots-Pipeline</h1><p class="sub">Ab Entwurf wird's ernst: hier sind alle, die kurz vorm Abschluss stehen.</p></div></div>
  <section class="kanban">
    <div class="col"><div class="ch"><span>Entwurf in Arbeit</span><span>${by("interesse").length}</span></div>
      ${by("interesse").map(l => card(l, `<button class="mini pri" data-action="offer" data-id="${l.id}">📨 Angebot raus</button>${l.email && G.gmailConfigured() ? `<button class="mini" data-action="compose" data-id="${l.id}">✉️ Mail</button>` : ""}<button class="mini lose" data-action="lose" data-id="${l.id}">✕ Verloren</button>`)).join("") || `<span class="meta">Leer</span>`}
    </div>
    <div class="col hot"><div class="ch" style="color:#9A3412"><span>🔥 Angebot verschickt</span><span>${by("angebot").length}</span></div>
      ${by("angebot").map(l => card(l, `<button class="mini win" data-action="win" data-id="${l.id}">🏆 Gewonnen</button>${l.email && G.gmailConfigured() ? `<button class="mini" data-action="compose" data-id="${l.id}">✉️ Nachfassen</button>` : ""}<button class="mini lose" data-action="lose" data-id="${l.id}">✕ Verloren</button>`)).join("") || `<span class="meta">Leer</span>`}
    </div>
    <div class="col win"><div class="ch" style="color:#166534"><span>Gewonnen</span><span>${won.length}</span></div>
      ${won.slice(0, 20).map(l => card(l, "")).join("") || `<span class="meta">Der erste kommt bald 💪</span>`}
    </div>
    <div class="col"><div class="ch" style="color:#5B6478"><span>Verloren</span><span>${lost.length}</span></div>
      ${lost.slice(0, 20).map(l => card(l, "")).join("") || `<span class="meta">Leer</span>`}
    </div>
  </section>
  <section class="panels">
    <div class="panel"><h2>Warum Interesse?</h2>${bars(rs.pos, false)}</div>
    <div class="panel"><h2>Warum kein Interesse / verloren?</h2>${bars(rs.neg, true)}</div>
  </section>`;
}

function viewImport() {
  const d = S.importData;
  return `
  <div class="headline"><div><h1>Leads importieren</h1><p class="sub">Excel (.xlsx) oder CSV reinziehen. Duplikate (gleiche Nummer) werden automatisch übersprungen.</p></div></div>
  <label class="drop" id="drop">
    <strong style="font-size:18px">Datei hierher ziehen oder klicken</strong>
    <span class="meta">.xlsx · .xls · .csv – erste Tabelle wird gelesen</span>
    <input type="file" id="file" accept=".xlsx,.xls,.csv" hidden>
  </label>
  ${d ? `
  <section class="card" style="padding:20px;display:flex;flex-direction:column;gap:16px">
    <h2>${esc(d.fileName)} · ${d.rows.length} Zeilen</h2>
    <p class="meta" style="margin:0">Spalten prüfen – automatisch erkannt, kannst du ändern:</p>
    <div class="mapgrid">
      ${IMPORT_FIELDS.map(f => `<label class="lbl">${f.label}<select class="in" data-map="${f.key}"><option value="">– nicht importieren –</option>${d.headers.map(h => `<option ${d.map[f.key] === h ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></label>`).join("")}
    </div>
    <div class="scroll"><table class="preview"><thead><tr>${d.headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${d.rows.slice(0, 5).map(r => `<tr>${d.headers.map(h => `<td>${esc(r[h])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <button class="btn pri" data-action="do-import">Importieren</button>
      <button class="btn" data-action="cancel-import">Abbrechen</button>
      <span class="meta" id="importInfo"></span>
    </div>
  </section>` : ""}
  <section class="card" style="padding:20px;display:flex;flex-direction:column;gap:14px">
    <h2>Einzelnen Lead anlegen</h2>
    <form id="quickAdd" class="grid3" style="align-items:end">
      <label class="lbl">Firma<input class="in" name="name" required></label>
      <label class="lbl">Telefon<input class="in" name="phone" required></label>
      <label class="lbl">Ort<input class="in" name="city"></label>
      <button class="btn dark" type="submit">+ Lead anlegen</button>
    </form>
  </section>`;
}

function bindImport() {
  const drop = document.getElementById("drop"), file = document.getElementById("file");
  file.addEventListener("change", () => file.files[0] && readFile(file.files[0]));
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]); });
  document.querySelectorAll("[data-map]").forEach(s => s.addEventListener("change", () => { S.importData.map[s.dataset.map] = s.value; }));
  document.getElementById("quickAdd").addEventListener("submit", async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const { leads, dupes } = rowsToLeads([fd], { name: "name", phone: "phone", city: "city" }, S.leads, now());
    if (!leads.length) return toast(dupes ? "Nummer gibt's schon." : "Firma + gültige Nummer nötig.");
    try { await addDoc(collection(db, "leads"), { ...leads[0], createdBy: me() }); toast("Lead angelegt ✅"); e.target.reset(); } catch (err) { fail(err); }
  });
}

async function readFile(f) {
  if (!window.XLSX) return toast("Import-Bibliothek lädt noch – kurz warten.");
  try {
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: "array" });
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });
    if (!rows.length) return toast("Keine Zeilen gefunden.");
    const headers = Object.keys(rows[0]);
    S.importData = { fileName: f.name, rows, headers, map: mapColumns(headers) };
    render();
  } catch (e) { fail(e); }
}

async function doImport() {
  const d = S.importData;
  if (!d.map.name || !d.map.phone) return toast("Firma und Telefon müssen zugeordnet sein.");
  const t = now();
  const { leads, dupes, invalid } = rowsToLeads(d.rows, d.map, S.leads, t);
  if (!leads.length) return toast(`Nichts Neues: ${dupes} Duplikate, ${invalid} ohne Nummer.`);
  try {
    for (let i = 0; i < leads.length; i += 400) {
      const b = writeBatch(db);
      leads.slice(i, i + 400).forEach(l => b.set(doc(collection(db, "leads")), { ...l, createdBy: me() }));
      await b.commit();
    }
    S.importData = null; S.view = "dashboard"; S.filter = "alle";
    toast(`🚀 ${leads.length} Leads importiert · ${dupes} Duplikate · ${invalid} übersprungen`);
    render();
  } catch (e) { fail(e); }
}

// ---------- Anruf ----------
async function startCall(id) {
  const l = leadById(id); if (!l) return;
  if (S.active) return toast("Erst den laufenden Anruf beenden.");
  if (lockedByOther(l)) return toast(`${nameOf(l.lockedBy)} telefoniert gerade mit ${l.name}.`);
  S.active = { leadId: id, startedAt: now() }; saveActive();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
  // Mac: tel:-Link → FaceTime → "Über iPhone anrufen"
  const a = document.createElement("a"); a.href = telHref(l.phone); a.click();
  try { await updateDoc(doc(db, "leads", id), { lockedBy: me(), lockedAt: now() }); } catch (e) { fail(e); }
}

function hangup() {
  if (!S.active) return;
  S.active.endedAt = S.active.endedAt || now(); saveActive();
  openCallModal();
}

async function discardCall() {
  const id = S.active?.leadId;
  S.active = null; saveActive(); closeModal(); render();
  if (id) try { await updateDoc(doc(db, "leads", id), { lockedBy: null, lockedAt: null }); } catch {}
}

const CM = {}; // Zustand des Auswertungs-Fensters

function toLocalInput(ts, withTime) {
  if (!ts) return "";
  const d = new Date(ts), p = n => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return withTime ? `${date}T${p(d.getHours())}:${p(d.getMinutes())}` : date;
}
const fromInput = v => v ? new Date(v).getTime() : null;

function openCallModal() {
  const l = leadById(S.active.leadId); if (!l) return discardCall();
  const dur = (S.active.endedAt - S.active.startedAt) / 1000;
  Object.assign(CM, {
    tile: null, reached: null, outcome: null,
    reasons: new Set(l.interestReasons || []),
    hot: isHot(l), pkg: l.package || ""
  });
  const tomorrow10 = startOfDay(now()) + DAY + 10 * 3600000;
  const missNo = (l.missCount || 0) + 1;
  CM.missNo = missNo;
  $modal.innerHTML = `
  <div class="overlay">
    <section class="dialog" role="dialog" aria-modal="true" aria-label="Anruf auswerten">
      <div class="dhead">
        <div style="display:flex;flex-direction:column;gap:4px">
          <span class="over">Anruf beendet · ${fmtDur(dur)} Min</span>
          <h2>${esc(l.name)}</h2>
          <span class="meta">${esc([l.city, cleanPhone(l.phone), `${(l.attempts || 0) + 1}. Versuch`].filter(Boolean).join(" · "))}</span>
        </div>
        <button class="hotbtn" data-cm="hot">${FLAME()} Heißer Lead</button>
      </div>
      <div class="dbody">
        <div style="display:flex;flex-direction:column;gap:10px"><span class="step" style="font-size:15px">Was ist passiert? <span>(Taste 1–6)</span></span>
          <div class="tiles">${TILES.map((t, n) => `<button class="tile" data-tone="${t.tone}" data-cm="tile" data-v="${t.id}"><span class="ico">${t.ico}</span><span class="tt">${t.label}</span><span class="td" data-tile-dest="${t.id}"></span><kbd>${n + 1}</kbd></button>`).join("")}</div>
        </div>
        <div data-show="reached" style="display:flex;flex-direction:column;gap:20px">
          <div style="display:flex;flex-direction:column;gap:8px"><span class="step" id="reasonTitle"></span>
            <div class="seg-row" id="reasonPills" style="flex:none"></div>
            <input class="in" id="customReason" placeholder="Eigener Grund + Enter" style="max-width:320px">
          </div>
          <label class="lbl" data-show="hot">Heiß, weil … (ein Satz)<input class="in hot" id="hotReason" value="${esc(l.hotReason || autoHotReason(l))}"></label>
          <div class="grid2">
            <label class="lbl">Ansprechpartner<input class="in" id="contactPerson" value="${esc(l.contactPerson)}"></label>
            <label class="lbl">E-Mail<input class="in" id="email" type="email" value="${esc(l.email)}"></label>
            <div class="lbl" data-show="interesse"><label for="draftDue">Frist: Entwurf schicken bis</label><input class="in" id="draftDue" type="date" value="${toLocalInput(l.draftDue || now() + 3 * DAY)}">${quickChips("draftDue", false)}</div>
            <div class="lbl"><label for="followUp" id="followLabel">Folgetermin (Anruf)</label><input class="in" id="followUp" type="datetime-local" value="${toLocalInput(l.followUp && !l.callbackDone ? l.followUp : null, true)}">${quickChips("followUp", true)}</div>
          </div>
          <div data-show="pkg" style="display:flex;flex-direction:column;gap:8px"><span class="step">Paket</span>
            <div class="grid3">${PACKAGES.map(p => `<button class="seg pkg" data-tone="blue" data-cm="pkg" data-v="${p.id}">${esc(p.name)}<small>${p.price ? p.price.toLocaleString("de-DE") + " €" : "Preis in config.js"}</small></button>`).join("")}</div>
          </div>
        </div>
        <label class="lbl" data-show="notreached"><span>${missNo >= MISSES_FOR_CALLBACK
          ? `📅 ${missNo}. Mal nicht erreicht → bleibt in der Lead-Liste und bekommt einen Rückruf-Termin. Wann?`
          : `${missNo}× nicht erreicht → bleibt einfach in der Lead-Liste. Rückruf-Termin festlegen? <span style="font-weight:500;color:#5B6478">(optional)</span>`}</span>
          <input class="in" id="followUpNR" type="datetime-local" value="${missNo >= MISSES_FOR_CALLBACK ? toLocalInput(tomorrow10, true) : ""}">${quickChips("followUpNR", true)}</label>
        <label class="lbl">Notiz<textarea class="in" id="notes" rows="2" style="resize:vertical" placeholder="Was war los?"></textarea></label>
        ${G.gmailConfigured() ? calCheckbox("calAfter") : ""}
        ${G.gmailConfigured() ? `<label data-show="mailafter" style="display:flex;gap:8px;align-items:center;font-size:14px;font-weight:600"><input type="checkbox" id="mailAfter" style="width:18px;height:18px;accent-color:#1D4ED8"> ✉️ Danach direkt Mail schreiben (Angebot/Entwurf)</label>` : ""}
      </div>
      <div class="dfoot">
        <div style="display:flex;flex-direction:column;gap:6px">
          <span class="dest" id="destInfo"></span>
          <button class="linkbtn danger" data-cm="discard" title="z. B. verwählt – wird nicht gezählt">🗑 Anruf verwerfen</button>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <button class="btn ghost" data-cm="save">Speichern</button>
          <button class="btn pri big" data-cm="save-next">✓ Speichern &amp; nächster Lead <kbd class="lt">⌘↵</kbd></button>
        </div>
      </div>
    </section>
  </div>`;
  document.getElementById("followUpNR").addEventListener("input", updateCM);
  document.getElementById("customReason").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = e.target.value.trim(); if (!v) return;
    CM.reasons.add(v); e.target.value = ""; updateCM();
  });
  updateCM();
}

const TILES = [
  { id: "interesse", ico: "💡", label: "Interesse", tone: "blue", reached: "erreicht", outcome: "interesse" },
  { id: "rueckruf", ico: "📅", label: "Rückruf vereinbart", tone: "orange", reached: "erreicht", outcome: "rueckruf" },
  { id: "kein_interesse", ico: "👎", label: "Kein Interesse", tone: "red", reached: "erreicht", outcome: "kein_interesse" },
  { id: "nicht_erreicht", ico: "📵", label: "Nicht erreicht", tone: "gray", reached: "nicht_erreicht", outcome: null },
  { id: "mailbox", ico: "📼", label: "Mailbox", tone: "gray", reached: "mailbox", outcome: null },
  { id: "falsche_nummer", ico: "⛔", label: "Falsche Nummer", tone: "red", reached: "falsche_nummer", outcome: null }
];
function setTile(id) {
  const t = TILES.find(x => x.id === id); if (!t) return;
  const wasNeg = CM.outcome === "kein_interesse";
  CM.tile = id; CM.reached = t.reached; CM.outcome = t.outcome;
  if (wasNeg !== (CM.outcome === "kein_interesse")) CM.reasons = new Set();
  if (CM.outcome === "kein_interesse") CM.hot = false;
  updateCM();
}

function quickChips(target, withTime) {
  const opts = withTime
    ? [["heute18", "Heute 18:00"], ["morgen10", "Morgen 10:00"], ["d3", "In 3 Tagen"], ["w1", "Nächste Woche"], ["clear", "✕"]]
    : [["d2", "+2 Tage"], ["d3", "+3 Tage"], ["w1", "+1 Woche"]];
  return `<div class="quick">${opts.map(([k, t]) => `<button type="button" class="qchip" data-cm="quick" data-target="${target}" data-k="${k}" data-time="${withTime ? 1 : 0}">${t}</button>`).join("")}</div>`;
}
function applyQuick(c) {
  const el = document.getElementById(c.dataset.target); if (!el) return;
  if (c.dataset.k === "clear") { el.value = ""; updateCM(); return; }
  const base = startOfDay(now());
  const map = { heute18: 18 * 3600000, morgen10: DAY + 10 * 3600000, d2: 2 * DAY + 10 * 3600000, d3: 3 * DAY + 10 * 3600000, w1: 7 * DAY + 10 * 3600000 };
  el.value = toLocalInput(base + map[c.dataset.k], c.dataset.time === "1");
  el.closest(".lbl")?.querySelectorAll(".qchip").forEach(b => b.classList.toggle("on", b === c));
  updateCM();
}

function updateCM() {
  const q = s => $modal.querySelector(s);
  const reached = CM.reached === "erreicht";
  const chosen = !!CM.tile;
  $modal.querySelectorAll("[data-cm=tile]").forEach(b => b.classList.toggle("on", b.dataset.v === CM.tile));
  const nr = CM.missNo >= MISSES_FOR_CALLBACK ? `${CM.missNo}× · bleibt in Liste + Rückruf` : `${CM.missNo}× · bleibt in Lead-Liste`;
  const tdest = { interesse: "→ Interesse · Entwurf", rueckruf: "→ Rückruf-Liste", kein_interesse: "→ Kein Interesse", nicht_erreicht: nr, mailbox: nr, falsche_nummer: "→ Verloren" };
  $modal.querySelectorAll("[data-tile-dest]").forEach(s => { s.textContent = tdest[s.dataset.tileDest]; });
  $modal.querySelectorAll("[data-cm=reached]").forEach(b => b.classList.toggle("on", b.dataset.v === CM.reached));
  $modal.querySelectorAll("[data-cm=outcome]").forEach(b => b.classList.toggle("on", b.dataset.v === CM.outcome));
  $modal.querySelectorAll("[data-cm=pkg]").forEach(b => b.classList.toggle("on", b.dataset.v === CM.pkg));
  q("[data-cm=hot]").classList.toggle("on", CM.hot);
  q("[data-show=reached]").hidden = !chosen || !reached;
  q("[data-show=notreached]").hidden = !chosen || reached || CM.reached === "falsche_nummer";
  q("[data-show=hot]").hidden = !CM.hot || !reached;
  q("[data-show=interesse]").hidden = CM.outcome !== "interesse";
  q("[data-show=pkg]").hidden = CM.outcome === "kein_interesse";
  const ma = q("[data-show=mailafter]"); if (ma) ma.hidden = !reached || CM.outcome === "kein_interesse";
  const ca = q("[data-show=calafter]"); if (ca) ca.hidden = !chosen || CM.reached === "falsche_nummer";
  q("#followLabel").textContent = CM.outcome === "rueckruf" ? "Rückruf-Termin *" : CM.outcome === "kein_interesse" ? "Später nochmal probieren? (optional)" : "Folgetermin (Anruf, optional)";
  const neg = CM.outcome === "kein_interesse";
  const base = neg ? NO_INTEREST_REASONS : INTEREST_REASONS;
  const all = [...new Set([...base, ...CM.reasons])];
  q("#reasonTitle").innerHTML = (neg ? "Warum kein Interesse?" : "Warum Interesse?") + ` <span>(mehrere möglich, wird ausgewertet)</span>`;
  q("#reasonPills").innerHTML = all.map(r => `<button class="pill ${neg ? "neg" : ""} ${CM.reasons.has(r) ? "on" : ""}" data-cm="reason" data-v="${esc(r)}">${esc(r)}</button>`).join("");
  const nrDate = document.getElementById("followUpNR")?.value;
  const dest = !reached ? (CM.reached === "falsche_nummer" ? "Verloren (falsche Nummer)" : (CM.missNo >= MISSES_FOR_CALLBACK || nrDate) ? `Lead-Liste + Rückruf-Termin (${CM.missNo}× nicht erreicht)` : `Lead-Liste – bleibt an seiner Stelle (${CM.missNo}× nicht erreicht)`)
    : { interesse: "Interesse · Entwurf schicken", rueckruf: "Rückruf-Liste", kein_interesse: "Kein Interesse" }[CM.outcome];
  q("#destInfo").innerHTML = chosen ? `Landet in: <strong>${dest}</strong>` : `<span style="color:#B91C1C;font-weight:700">↑ Erst auswählen, was passiert ist</span>`;
  $modal.querySelectorAll("[data-cm^=save]").forEach(b => b.classList.toggle("wait", !chosen));
}

async function saveCall(next) {
  const l = leadById(S.active.leadId); if (!l) return discardCall();
  if (!CM.tile) { toast("Erst auswählen, was passiert ist ☝️"); $modal.querySelector(".tiles")?.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  const v = id => document.getElementById(id)?.value ?? "";
  const reached = CM.reached === "erreicht";
  const followUp = reached ? fromInput(v("followUp")) : fromInput(v("followUpNR"));
  if (reached && CM.outcome === "rueckruf" && !followUp) return toast("Bitte Rückruf-Termin setzen.");
  const negSet = new Set(NO_INTEREST_REASONS), posSet = new Set(INTEREST_REASONS);
  const reasons = [...CM.reasons].filter(r => CM.outcome === "kein_interesse" ? !posSet.has(r) : !negSet.has(r));
  const form = {
    reached: CM.reached, outcome: CM.outcome, reasons, hot: reached && CM.hot, hotReason: v("hotReason"),
    contactPerson: reached ? v("contactPerson") : undefined, email: reached ? v("email") : undefined,
    draftDue: fromInput(v("draftDue")), followUp, package: CM.pkg, notes: v("notes")
  };
  const { call, update } = applyCallResult(l, form, { user: me(), startedAt: S.active.startedAt, endedAt: S.active.endedAt || now() });
  if (!reached) { delete update.contactPerson; delete update.email; }
  const mailAfter = reached && CM.outcome !== "kein_interesse" && !!document.getElementById("mailAfter")?.checked;
  if (mailAfter && !G.isSingleEmail(form.email)) return toast("Für die Mail bitte eine gültige E-Mail eintragen.");
  const btns = $modal.querySelectorAll("[data-cm^=save]"); btns.forEach(b => b.disabled = true);
  try {
    await addDoc(collection(db, "calls"), call);
    await updateDoc(doc(db, "leads", l.id), update);
  } catch (e) { btns.forEach(b => b.disabled = false); return fail(e); }
  if (document.getElementById("calAfter")?.checked && G.calendarConnected()) {
    syncCalendar({ ...l, ...update }).catch(e => toast("Kalender: " + e.message));
  }
  // nächsten Lead aus aktueller Liste bestimmen (vor dem Speichern-Stand)
  const t = now();
  const list = sortLeads(filterLeads(S.leads, S.filter, S.search, t), t).filter(x => x.id !== l.id && telHref(x.phone) && !lockedByOther(x));
  S.active = null; saveActive(); closeModal();
  toast(reached ? "Gespeichert 💪" : update.followUp ? "Rückruf eingeplant 📅" : `${update.missCount}× nicht erreicht – bleibt in der Lead-Liste`);
  if (mailAfter) { setTimeout(() => openCompose(l.id, form.email, CM.outcome === "interesse" ? "entwurf" : "angebot"), 400); return; }
  if (next && list[0]) {
    S.flashId = list[0].id; render();
    document.getElementById("row-" + list[0].id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => { S.flashId = null; }, 1700);
  } else render();
}

function closeModal() { $modal.innerHTML = ""; }

// ---------- Pipeline-Aktionen ----------
async function setLead(id, data, msg) {
  try { await updateDoc(doc(db, "leads", id), { ...data, updatedAt: now() }); if (msg) toast(msg); } catch (e) { fail(e); }
}

function openLoseModal(id) {
  const l = leadById(id); if (!l) return;
  $modal.innerHTML = `
  <div class="overlay"><section class="dialog small" role="dialog" aria-modal="true" aria-label="Als verloren markieren">
    <div class="dhead"><div><span class="over">Als verloren markieren</span><h2>${esc(l.name)}</h2></div></div>
    <div class="dbody">
      <label class="lbl">Grund<select class="in" id="lossReason">${NO_INTEREST_REASONS.map(r => `<option>${esc(r)}</option>`).join("")}<option value="__other">Anderer Grund …</option></select></label>
      <label class="lbl" id="otherWrap" hidden>Anderer Grund<input class="in" id="lossOther"></label>
      <label class="lbl">Kurz notieren<input class="in" id="lossNote"></label>
      <label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="retry" checked style="width:18px;height:18px;accent-color:#1D4ED8">In 3 Monaten nochmal anrufen</label>
    </div>
    <div class="dfoot"><button class="linkbtn" data-cm="close">Abbrechen</button><button class="btn pri big" data-cm="lose-save" data-id="${id}">✕ Als verloren speichern</button></div>
  </section></div>`;
  document.getElementById("lossReason").addEventListener("change", e => { document.getElementById("otherWrap").hidden = e.target.value !== "__other"; });
}

async function saveLose(id) {
  const l = leadById(id);
  const sel = document.getElementById("lossReason").value;
  const reason = sel === "__other" ? document.getElementById("lossOther").value.trim() || "Sonstiges" : sel;
  const note = document.getElementById("lossNote").value.trim();
  const retry = document.getElementById("retry").checked;
  closeModal();
  await setLead(id, {
    status: "verloren", lossReason: reason, lossReasons: [...new Set([...(l.lossReasons || []), reason])],
    lostAt: now(), hot: false,
    followUp: retry ? startOfDay(now()) + 90 * DAY + 10 * 3600000 : null, callbackDone: !retry,
    ...(note ? { notes: [`${new Date().toLocaleDateString("de-DE")} ${nameOf(me())}: Verloren – ${note}`, l.notes || ""].filter(Boolean).join("\n") } : {})
  }, "Als verloren markiert");
}

// ---------- Lead-Details ----------
function openDetail(id) {
  const l = leadById(id); if (!l) return;
  const calls = S.calls.filter(c => c.leadId === id).sort((a, b) => b.startedAt - a.startedAt);
  const resLabel = { interesse: "Interesse", rueckruf: "Rückruf", kein_interesse: "Kein Interesse", nicht_erreicht: "Nicht erreicht", mailbox: "Mailbox", falsche_nummer: "Falsche Nummer" };
  $modal.innerHTML = `
  <div class="overlay"><section class="dialog" role="dialog" aria-modal="true" aria-label="Lead bearbeiten">
    <div class="dhead"><div style="display:flex;flex-direction:column;gap:4px"><span class="over">${esc(STATUS[l.status]?.label || "")} · ${l.attempts || 0} Anrufe</span><h2>${esc(l.name)}</h2><span class="meta">${esc([l.address || l.city, l.category, l.rating ? l.rating + "★ (" + (l.reviews || 0) + ")" : ""].filter(Boolean).join(" · "))}</span></div></div>
    <div class="dbody">
      ${leadOverview(l)}
      <span class="step" style="margin-top:4px">Bearbeiten</span>
      <div class="grid2">
        <label class="lbl">Firma<input class="in" id="d_name" value="${esc(l.name)}"></label>
        <label class="lbl">Telefon<input class="in" id="d_phone" value="${esc(cleanPhone(l.phone))}"></label>
        <label class="lbl">Ansprechpartner<input class="in" id="d_contactPerson" value="${esc(l.contactPerson)}"></label>
        <label class="lbl">E-Mail<input class="in" id="d_email" value="${esc(l.email)}"></label>
        <label class="lbl">Status<select class="in" id="d_status">${Object.entries(STATUS).map(([k, s]) => `<option value="${k}" ${l.status === k ? "selected" : ""}>${s.label}</option>`).join("")}</select></label>
        <label class="lbl">Rückruf / Folgetermin<input class="in" id="d_followUp" type="datetime-local" value="${toLocalInput(l.callbackDone ? null : l.followUp, true)}"></label>
        <label class="lbl">Paket<select class="in" id="d_package"><option value="">–</option>${PACKAGES.map(p => `<option value="${p.id}" ${l.package === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
        <label class="lbl">Heiß, weil … (leer = nicht heiß)<input class="in hot" id="d_hotReason" value="${esc(l.hot ? l.hotReason : "")}"></label>
      </div>
      ${G.gmailConfigured() ? calCheckbox("d_cal") : ""}
      <label class="lbl">Notizen<textarea class="in" id="d_notes" rows="4">${esc(l.notes)}</textarea></label>
      ${(l.mailLog || []).length ? `<div><span class="step">Gesendete Mails</span><div class="hist">${l.mailLog.slice().reverse().map(m => `<span>${fmtDateTime(m.at)} · ${esc(nameOf(m.by))} · ${esc(m.subject)}${m.files ? ` · 📎 ${m.files}` : ""}</span>`).join("")}</div></div>` : ""}
      <div><span class="step">Anrufverlauf</span><div class="hist">${calls.length ? calls.map(c => `<span>${fmtDateTime(c.startedAt)} · ${esc(nameOf(c.user))} · ${fmtDur(c.durationSec)} · ${esc(resLabel[c.result] || c.result)}</span>`).join("") : "Noch nicht angerufen."}</div></div>
    </div>
    <div class="dfoot"><span>${l.email && G.gmailConfigured() ? `<button class="btn" data-cm="compose" data-id="${id}">✉️ Mail schreiben</button>` : ""}</span><div style="display:flex;gap:10px;align-items:center"><button class="linkbtn" data-cm="close">Schließen</button><button class="btn pri big" data-cm="detail-save" data-id="${id}">✓ Speichern</button></div></div>
  </section></div>`;
}

async function saveDetail(id) {
  const v = k => document.getElementById("d_" + k).value;
  const hotReason = v("hotReason").trim();
  const followUp = fromInput(v("followUp"));
  const l = leadById(id);
  const data = {
    name: v("name").trim() || l.name, phone: v("phone").trim(), contactPerson: v("contactPerson").trim(), email: v("email").trim(),
    status: v("status"), package: v("package"), notes: v("notes"),
    hot: hotReason ? true : (l.hot ? false : l.hot ?? null), hotReason,
    followUp, callbackDone: !followUp
  };
  if (data.status === "gewonnen" && !l.wonAt) data.wonAt = now();
  if (data.status === "angebot" && !l.offerSentAt) { data.offerSentAt = now(); data.offerBy = me(); }
  const doCal = document.getElementById("d_cal")?.checked && G.calendarConnected();
  closeModal();
  await setLead(id, data, "Gespeichert ✅");
  if (doCal) syncCalendar({ ...l, ...data }).catch(e => toast("Kalender: " + e.message));
}



// ---------- Lead-Übersicht (für den Call) ----------
function leadOverview(l, { live = false } = {}) {
  const t = now();
  const calls = S.calls.filter(c => c.leadId === l.id).sort((a, b) => b.startedAt - a.startedAt);
  const resLabel = { interesse: "Interesse", rueckruf: "Rückruf vereinbart", kein_interesse: "Kein Interesse", nicht_erreicht: "Nicht erreicht", mailbox: "Mailbox", falsche_nummer: "Falsche Nummer" };
  const pkg = PACKAGES.find(p => p.id === l.package);
  const maps = l.address || l.city ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.name, l.address || l.city].filter(Boolean).join(" "))}` : "";
  const web = l.website ? (/^https?:/i.test(l.website) ? l.website : "https://" + l.website) : "";
  const stars = l.rating != null ? `${String(l.rating).replace(".", ",")} ★${l.reviews != null ? ` · ${l.reviews} Bewertungen` : ""}` : "";
  const why = l.hot ? l.hotReason : autoHotReason(l);
  const fact = (k, v) => v ? `<div class="ovf"><span>${k}</span><strong>${v}</strong></div>` : "";
  const extra = Object.entries(l.extra || {});
  const ns = nextStep(l, t);
  const lastNotes = String(l.notes || "").split("\n").filter(Boolean).slice(0, 4);
  return `
  <section class="ov ${live ? "oncall" : ""}">
    <div class="ovhead">
      <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
        <span class="over">${live ? `● IM GESPRÄCH · <span data-timer>${fmtDur((t - S.active.startedAt) / 1000)}</span>` : "LEAD-ÜBERSICHT"}</span>
        <h2 style="font-size:24px">${isHot(l) ? "🔥 " : ""}${esc(l.name)}</h2>
        <span class="ovsub">${esc([l.category, l.city].filter(Boolean).join(" · "))}${stars ? ` · ${esc(stars)}` : ""}</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <span class="tag t-${l.status || "neu"}">${STATUS[l.status]?.label || "Neu"}</span>
        ${live ? `<button class="callbtn end" data-action="hangup" aria-label="Anruf beenden">${HANGUP}</button>` : ""}
      </div>
    </div>
    ${why ? `<div class="why" style="margin:0 20px">${l.hot ? "🔥 " : "Vorschlag: "}„${esc(why)}“</div>` : ""}
    <div class="ovgrid">
      <div class="ovcol">
        <span class="ovt">Kontakt</span>
        ${fact("Telefon", esc(cleanPhone(l.phone)))}
        ${fact("Ansprechpartner", esc(l.contactPerson))}
        ${fact("E-Mail", l.email ? `${esc(l.email)}${G.gmailConfigured() ? ` <button class="mailbtn" style="display:inline-grid;vertical-align:middle" data-action="compose" data-id="${l.id}" aria-label="Mail schreiben">✉️</button>` : ""}` : "")}
        ${fact("Adresse", maps ? `<a href="${maps}" target="_blank" rel="noopener">${esc(l.address || l.city)} ↗</a>` : "")}
        ${fact("Website", web ? `<a href="${esc(web)}" target="_blank" rel="noopener">${esc(l.website)} ↗</a>` : `<span style="color:#C2410C">Keine Website ✓</span>`)}
      </div>
      <div class="ovcol">
        <span class="ovt">Stand</span>
        ${fact("Nächster Schritt", `<span class="${ns.overdue ? "next overdue" : ""}">${esc(ns.text)}</span>`)}
        ${fact("Paket", pkg ? `${esc(pkg.name)}${pkg.price ? ` · ${pkg.price.toLocaleString("de-DE")} €` : ""}` : "")}
        ${fact("Lead-Score", l.score != null ? String(l.score).replace(".", ",") : "")}
        ${fact("Versuche", `${l.attempts || 0}× angerufen${l.lastCallAt ? ` · zuletzt ${fmtDateTime(l.lastCallAt)}` : ""}`)}
        ${fact("Interesse wegen", esc((l.interestReasons || []).join(", ")))}
        ${fact("Kein Interesse wegen", esc((l.lossReasons || []).join(", ")))}
        ${isReplied(l) ? fact("Mail-Antwort", `📩 ${esc(l.lastReplySubject || "neue Antwort")} · ${fmtDateTime(l.lastReplyAt)}`) : ""}
      </div>
      <div class="ovcol">
        <span class="ovt">Verlauf</span>
        ${calls.length ? calls.slice(0, 4).map(c => `<div class="ovh">${fmtDateTime(c.startedAt)} · ${esc(nameOf(c.user))} · <b>${esc(resLabel[c.result] || c.result)}</b></div>`).join("") : `<div class="ovh">Noch nie angerufen – Erstkontakt!</div>`}
        ${(l.mailLog || []).slice(-2).reverse().map(m => `<div class="ovh">✉️ ${fmtDateTime(m.at)} · ${esc(m.subject)}</div>`).join("")}
        ${lastNotes.length ? `<span class="ovt" style="margin-top:8px">Notizen</span>${lastNotes.map(n => `<div class="ovh">${esc(n)}</div>`).join("")}` : ""}
      </div>
    </div>
    ${extra.length ? `<details class="ovextra"><summary>Weitere Infos aus der Lead-Tabelle (${extra.length})</summary><div class="ovgrid" style="padding:10px 0 0">${extra.map(([k, v]) => fact(esc(k), esc(v))).join("")}</div></details>` : ""}
  </section>`;
}


// ---------- Kalender ----------
function calCheckbox(id) {
  const ok = G.calendarConnected();
  return `<label data-show="calafter" class="calrow"><input type="checkbox" id="${id}" ${ok ? "checked" : "disabled"} style="width:18px;height:18px;accent-color:#1D4ED8">
    📅 Termine in Google Kalender eintragen <span class="meta">(Folgetermin + Entwurf-Frist, mit Erinnerung)</span>
    ${ok ? "" : `<button type="button" class="mini pri calhint" data-cm="cal-connect">Google verbinden</button>`}</label>`;
}

const fmtTime = ts => new Date(ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
function evFor(l, kind) {
  const pkg = PACKAGES.find(p => p.id === l.package)?.name;
  const desc = [
    `Telefon: ${cleanPhone(l.phone)}`, l.contactPerson && `Ansprechpartner: ${l.contactPerson}`, l.email && `E-Mail: ${l.email}`,
    pkg && `Paket: ${pkg}`, l.hotReason && `Heiß: ${l.hotReason}`, "", "Colben Media CRM: https://w4j6gpnb8j-eng.github.io/colben-crm/"
  ].filter(x => x !== undefined && x !== false && x !== null).join("\n");
  if (kind === "draft") return { summary: `✏️ Entwurf schicken: ${l.name}`, description: desc, start: l.draftDue, allDay: true, location: l.address || l.city || "" };
  const label = l.status === "rueckruf" || l.status === "nicht_erreicht" ? "📞 Rückruf" : "📞 Folgetermin";
  return { summary: `${label}: ${l.name}`, description: desc, start: l.followUp, minutes: 15, location: l.address || l.city || "" };
}

// Folgetermin + Entwurf-Frist eines Leads in den Google Kalender schreiben (anlegen oder verschieben)
async function syncCalendar(l) {
  const upd = {}; const done = [];
  if (l.followUp && !l.callbackDone && l.status !== "gewonnen" && l.calEventAt !== l.followUp) {
    upd.calEventId = await G.upsertEvent(l.calEventId, evFor(l, "follow")); upd.calEventAt = l.followUp; done.push("Termin");
  }
  if (l.draftDue && l.status === "interesse" && l.draftEventAt !== l.draftDue) {
    upd.draftEventId = await G.upsertEvent(l.draftEventId, evFor(l, "draft")); upd.draftEventAt = l.draftDue; done.push("Entwurf-Frist");
  }
  if (Object.keys(upd).length) { await updateDoc(doc(db, "leads", l.id), upd); toast(`📅 ${done.join(" + ")} im Google Kalender`); }
  return done.length;
}

async function calAdd(id, kind) {
  const l = leadById(id); if (!l) return;
  if (G.calendarConnected()) { try { await syncCalendar(l); } catch (e) { toast("Kalender: " + e.message); } return; }
  window.open(G.calendarLink(evFor(l, kind)), "_blank", "noopener");
}

// Alle Termine im Zeitraum [from, to)
function calItems(from, to) {
  const out = [];
  for (const l of S.leads) {
    if (l.followUp && !l.callbackDone && l.status !== "gewonnen" && l.followUp >= from && l.followUp < to)
      out.push({ l, at: l.followUp, kind: "follow", synced: l.calEventAt === l.followUp });
    if (l.draftDue && l.status === "interesse" && l.draftDue >= from && l.draftDue < to)
      out.push({ l, at: startOfDay(l.draftDue), kind: "draft", allDay: true, synced: l.draftEventAt === l.draftDue });
  }
  return out.sort((a, b) => (a.allDay ? 0 : 1) - (b.allDay ? 0 : 1) || a.at - b.at);
}

function calCard(it) {
  const l = it.l, live = S.active?.leadId === l.id;
  const kindLbl = it.kind === "draft" ? "✏️ Entwurf schicken" : (l.status === "rueckruf" || l.status === "nicht_erreicht" ? "📞 Rückruf" : "📞 Folgetermin");
  return `
  <div class="calcard k-${it.kind} ${it.at < now() && it.kind === "follow" ? "late" : ""}">
    <div class="calt">${it.allDay ? "Ganztägig" : fmtTime(it.at)} · <span>${kindLbl}</span></div>
    <button class="nm" style="font-size:14px" data-action="detail" data-id="${l.id}">${isHot(l) ? "🔥 " : ""}${esc(l.name)}</button>
    <span class="meta">${esc([l.contactPerson, l.city].filter(Boolean).join(" · "))}</span>
    <div class="acts">
      ${it.kind === "follow" ? (live ? `<button class="mini" data-action="hangup">Auflegen</button>` : telHref(l.phone) ? `<button class="mini pri" data-action="call" data-id="${l.id}" ${S.active ? "disabled" : ""}>📞 Anrufen</button>` : "") : (l.email && G.gmailConfigured() ? `<button class="mini pri" data-action="compose" data-id="${l.id}">✉️ Entwurf mailen</button>` : "")}
      ${it.kind === "follow" ? `<button class="mini" data-action="cal-done" data-id="${l.id}" title="Erledigt">✓</button>` : ""}
      ${it.synced ? `<span class="synced" title="Steht im Google Kalender">✓ Google</span>` : `<button class="mini" data-action="cal-add" data-id="${l.id}" data-kind="${it.kind}" title="In Google Kalender eintragen">📅 Google</button>`}
    </div>
  </div>`;
}

function viewCalendar() {
  const t = now();
  const today0 = startOfDay(t);
  const dow = (new Date(today0).getDay() + 6) % 7; // Mo = 0
  const week0 = today0 - dow * DAY + S.calWeek * 7 * DAY;
  const overdue = S.calWeek === 0 ? calItems(0, today0).filter(i => i.kind === "follow") : [];
  const days = Array.from({ length: 7 }, (_, i) => week0 + i * DAY);
  const kw = (() => { const d = new Date(week0 + 3 * DAY); const y0 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y0) / DAY - 3 + ((y0.getDay() + 6) % 7)) / 7); })();
  const range = `${new Date(week0).toLocaleDateString("de-DE", { day: "numeric", month: "short" })} – ${new Date(week0 + 6 * DAY).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" })}`;
  const total = calItems(week0, week0 + 7 * DAY).length;
  return `
  <div class="headline">
    <div><h1>📅 Kalender</h1><p class="sub">KW ${kw} · ${range} · ${total} Termin${total === 1 ? "" : "e"}${G.calendarConnected() ? " · ✓ mit Google Kalender verbunden" : ""}</p></div>
    <div class="chips">
      <button class="chip" data-action="cal-week" data-w="-1">← Woche</button>
      <button class="chip ${S.calWeek === 0 ? "on" : ""}" data-action="cal-week" data-w="0">Heute</button>
      <button class="chip" data-action="cal-week" data-w="1">Woche →</button>
    </div>
  </div>
  ${!G.calendarConnected() && G.gmailConfigured() ? `<div class="empty" style="display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>💡 Verbinde Google, dann landen neue Folgetermine automatisch in eurem Google Kalender (mit Erinnerung aufs Handy).</span><button class="btn pri" data-action="gmail-connect">🔗 Google verbinden</button></div>` : ""}
  ${overdue.length ? `<section class="calover"><h2>⚠️ Überfällig · ${overdue.length}</h2><div class="calrowx">${overdue.map(calCard).join("")}</div></section>` : ""}
  <section class="calweek">
    ${days.map(d => { const items = calItems(d, d + DAY); const isToday = d === today0; return `
      <div class="calday ${isToday ? "today" : ""} ${d < today0 ? "past" : ""}">
        <div class="calhead"><span>${new Date(d).toLocaleDateString("de-DE", { weekday: "short" })}</span><strong>${new Date(d).getDate()}.${new Date(d).getMonth() + 1}.</strong>${items.length ? `<em>${items.length}</em>` : ""}</div>
        ${items.map(calCard).join("") || `<div class="calempty">–</div>`}
      </div>`; }).join("")}
  </section>`;
}

// ---------- Gmail ----------
function mailHeaderButton() {
  if (!G.gmailConfigured()) return "";
  if (!G.gmailConnected()) return `<button class="chip" data-action="gmail-connect" title="Gmail &amp; Kalender verbinden">🔗 Google verbinden</button>`;
  const n = S.mail.unread;
  return `${G.calendarConnected() ? "" : `<button class="chip warn" data-action="gmail-connect" title="Kalender-Zugriff erlauben">📅 Kalender freigeben</button>`}<button class="chip ${n ? "warn on" : ""}" data-action="inbox" title="Posteingang">✉️ ${n ? `${n} neu` : "Postfach"}</button>`;
}

async function gmailConnect() {
  try { await G.connect(); toast(G.calendarConnected() ? "Gmail + Kalender verbunden ✅" : "Gmail verbunden ✅"); render(); pollMail(); }
  catch (e) { toast("Gmail: " + e.message); }
}

async function pollMail() {
  if (!G.gmailConnected() || !S.user) return;
  try {
    const r = await G.unread();
    S.mail = { unread: r.count, msgs: r.msgs, err: "" };
    // Antworten von Leads erkennen → Lead nach oben + heiß
    const byEmail = new Map(S.leads.filter(l => l.email).map(l => [String(l.email).trim().toLowerCase(), l]));
    for (const m of r.msgs) {
      const l = byEmail.get(m.email);
      if (l && (!l.lastReplyAt || m.date > l.lastReplyAt)) {
        await updateDoc(doc(db, "leads", l.id), {
          lastReplyAt: m.date, lastReplySubject: m.subject || "", lastReplyThread: m.threadId,
          ...(l.hot ? {} : { hot: true, hotReason: "Hat per Mail geantwortet" })
        }).catch(() => {});
      }
    }
  } catch (e) { S.mail.err = e.message; }
  if (!$modal.innerHTML && document.activeElement?.id !== "search") render();
}
setInterval(pollMail, 120000);

function openInbox() {
  const byEmail = new Map(S.leads.filter(l => l.email).map(l => [String(l.email).trim().toLowerCase(), l]));
  const msgs = S.mail.msgs;
  $modal.innerHTML = `
  <div class="overlay"><section class="dialog" role="dialog" aria-modal="true" aria-label="Posteingang">
    <div class="dhead"><div><span class="over">Gmail · ungelesen</span><h2>✉️ ${S.mail.unread} neue Mail${S.mail.unread === 1 ? "" : "s"}</h2></div>
      <button class="hotbtn" data-cm="open-inbox">In Gmail öffnen ↗</button></div>
    <div class="dbody" style="gap:10px">
      ${S.mail.err ? `<div class="err">${esc(S.mail.err)}</div>` : ""}
      ${msgs.length ? msgs.map(m => { const l = byEmail.get(m.email); return `
        <div class="pcard ${l ? "hotb" : ""}" style="flex-direction:row;gap:12px;align-items:center">
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px">
            <strong>${l ? `📩 ${esc(l.name)}` : esc(m.from)}</strong>
            <span style="font-weight:600;font-size:14px">${esc(m.subject || "(ohne Betreff)")}</span>
            <span class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.snippet)}</span>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            ${l ? `<button class="mini" data-cm="lead-from-mail" data-id="${l.id}">Lead</button>` : ""}
            <button class="mini pri" data-cm="open-thread" data-t="${esc(m.threadId)}">Öffnen ↗</button>
          </div>
        </div>`; }).join("") : `<span class="meta">Alles gelesen 🎉</span>`}
    </div>
    <div class="dfoot"><span class="meta">Aktualisiert sich alle 2 Minuten</span><button class="btn" data-cm="close">Schließen</button></div>
  </section></div>`;
}

function openCompose(id, emailOverride, tplId) {
  const l = leadById(id); if (!l) return;
  if (!G.gmailConfigured()) return toast("Gmail ist noch nicht eingerichtet (config.js).");
  const to = emailOverride || l.email || "";
  const pkgName = PACKAGES.find(p => p.id === l.package)?.name || "";
  const defTpl = tplId || (l.status === "angebot" ? "nachfassen" : "angebot");
  const tpl = EMAIL_TEMPLATES.find(t => t.id === defTpl) || EMAIL_TEMPLATES[0];
  const filled = G.fillTemplate(tpl, l, SENDER_NAME || nameOf(me()), pkgName);
  $modal.innerHTML = `
  <div class="overlay"><section class="dialog" role="dialog" aria-modal="true" aria-label="Mail schreiben">
    <div class="dhead"><div style="display:flex;flex-direction:column;gap:4px"><span class="over">Mail über Gmail · an genau einen Empfänger</span><h2>✉️ ${esc(l.name)}</h2></div></div>
    <div class="dbody">
      <div class="grid2">
        <label class="lbl">An<input class="in" id="m_to" type="email" value="${esc(to)}"></label>
        <label class="lbl">Vorlage<select class="in" id="m_tpl">${EMAIL_TEMPLATES.map(t => `<option value="${t.id}" ${t.id === tpl.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>
      </div>
      <label class="lbl">Betreff<input class="in" id="m_subject" value="${esc(filled.subject)}"></label>
      <label class="lbl">Nachricht<textarea class="in" id="m_body" rows="12" style="resize:vertical;line-height:1.5">${esc(filled.body)}</textarea></label>
      <label class="lbl">Anhänge (Angebot-PDF, Entwürfe)<input class="in" id="m_files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg"></label>
      <label style="display:flex;gap:8px;align-items:center;font-size:14px;font-weight:600"><input type="checkbox" id="m_offer" ${tpl.markOffer ? "checked" : ""} style="width:18px;height:18px;accent-color:#1D4ED8"> Lead auf „Angebot verschickt“ setzen</label>
      <div id="m_err" class="err"></div>
    </div>
    <div class="dfoot">
      <span class="meta">Absender: colben.media@gmail.com ${G.gmailConnected() ? "· ✅ verbunden" : "· wird beim Senden verbunden"}</span>
      <div style="display:flex;gap:10px;align-items:center"><button class="linkbtn" data-cm="close">Abbrechen</button><button class="btn pri big" data-cm="send-mail" data-id="${id}">✉️ Jetzt senden</button></div>
    </div>
  </section></div>`;
  document.getElementById("m_tpl").addEventListener("change", e => {
    const t = EMAIL_TEMPLATES.find(x => x.id === e.target.value); if (!t) return;
    const f = G.fillTemplate(t, l, SENDER_NAME || nameOf(me()), pkgName);
    document.getElementById("m_subject").value = f.subject;
    document.getElementById("m_body").value = f.body;
    document.getElementById("m_offer").checked = !!t.markOffer;
  });
}

async function sendMail(id) {
  const l = leadById(id); if (!l) return;
  const v = k => document.getElementById(k).value;
  const err = document.getElementById("m_err"); err.textContent = "";
  const to = v("m_to").trim(), subject = v("m_subject").trim(), body = v("m_body");
  if (!G.isSingleEmail(to)) { err.textContent = "Bitte genau eine gültige E-Mail-Adresse."; return; }
  if (!subject) { err.textContent = "Betreff fehlt."; return; }
  const files = [...document.getElementById("m_files").files];
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > 20 * 1024 * 1024) { err.textContent = "Anhänge zu groß (max. 20 MB)."; return; }
  const markOffer = document.getElementById("m_offer").checked;
  const btn = $modal.querySelector("[data-cm=send-mail]"); btn.disabled = true; btn.textContent = "Sendet …";
  try {
    if (!G.gmailConnected()) await G.connect();
    const attachments = await Promise.all(files.map(async f => ({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
    await G.send({ to, fromName: "ColbenMedia", subject, body, attachments });
  } catch (e) { btn.disabled = false; btn.textContent = "✉️ Jetzt senden"; err.textContent = e.message; return; }
  const t = now();
  const log = [...(l.mailLog || []), { at: t, by: me(), to, subject, files: files.map(f => f.name).join(", ") }].slice(-30);
  const data = { email: to, mailLog: log, lastEmailAt: t };
  if (markOffer && l.status !== "gewonnen") Object.assign(data, { status: "angebot", offerSentAt: l.offerSentAt || t, offerBy: l.offerBy || me(), followUp: l.followUp && !l.callbackDone ? l.followUp : startOfDay(t) + 3 * DAY + 10 * 3600000, callbackDone: false });
  closeModal();
  await setLead(id, data, markOffer ? "Angebot raus 🔥 Rückruf in 3 Tagen eingeplant" : "Mail gesendet ✉️");
  render();
}

// ---------- Events ----------
document.addEventListener("click", e => {
  const a = e.target.closest("[data-action]");
  const c = e.target.closest("[data-cm]");
  if (c && $modal.contains(c)) return onModal(c);
  if (e.target.classList?.contains("overlay") && !S.active) return closeModal();
  if (!a) return;
  const id = a.dataset.id;
  switch (a.dataset.action) {
    case "view": S.view = a.dataset.view; S.limit = 150; window.scrollTo(0, 0); render(); break;
    case "scope": S.scope = a.dataset.scope; render(); break;
    case "filter": S.filter = a.dataset.filter; S.limit = 150; render(); break;
    case "more": S.limit += 150; render(); break;
    case "call": startCall(id); break;
    case "hangup": hangup(); break;
    case "detail": openDetail(id); break;
    case "offer": setLead(id, { status: "angebot", offerSentAt: now(), offerBy: me() }, "Angebot raus 🔥"); break;
    case "win": setLead(id, { status: "gewonnen", wonAt: now(), followUp: null, callbackDone: true }, "GEWONNEN 🎉🎉🎉"); break;
    case "lose": openLoseModal(id); break;
    case "compose": openCompose(id); break;
    case "gmail-connect": gmailConnect(); break;
    case "cal-done": setLead(id, { callbackDone: true }, "Termin erledigt ✅"); break;
    case "inbox": openInbox(); break;
    case "cal-week": S.calWeek = a.dataset.w === "0" ? 0 : S.calWeek + (+a.dataset.w); render(); break;
    case "cal-add": calAdd(id, a.dataset.kind); break;
    case "do-import": doImport(); break;
    case "cancel-import": S.importData = null; render(); break;
    case "logout": if (S.active) return toast("Erst den Anruf auswerten."); signOut(auth); break;
  }
});

document.addEventListener("change", e => {
  const a = e.target.closest("[data-action=check]");
  if (a) setLead(a.dataset.id, { callbackDone: a.checked }, a.checked ? "Rückruf abgehakt ✅" : "");
});

document.addEventListener("input", e => {
  if (e.target.dataset?.action === "search") { S.search = e.target.value; S.limit = 150; render(); }
});

function onModal(c) {
  switch (c.dataset.cm) {
    case "reached": CM.reached = c.dataset.v; updateCM(); break;
    case "tile": setTile(c.dataset.v); break;
    case "quick": applyQuick(c); break;
    case "outcome": {
      const wasNeg = CM.outcome === "kein_interesse"; CM.outcome = c.dataset.v;
      if (wasNeg !== (CM.outcome === "kein_interesse")) CM.reasons = new Set();
      if (CM.outcome === "kein_interesse") CM.hot = false;
      updateCM(); break;
    }
    case "reason": { const v = c.dataset.v; CM.reasons.has(v) ? CM.reasons.delete(v) : CM.reasons.add(v); updateCM(); break; }
    case "hot": CM.hot = !CM.hot; updateCM(); break;
    case "pkg": CM.pkg = CM.pkg === c.dataset.v ? "" : c.dataset.v; updateCM(); break;
    case "save": saveCall(false); break;
    case "save-next": saveCall(true); break;
    case "discard": if (confirmDiscard()) discardCall(); break;
    case "close": closeModal(); break;
    case "lose-save": saveLose(c.dataset.id); break;
    case "detail-save": saveDetail(c.dataset.id); break;
    case "compose": openCompose(c.dataset.id); break;
    case "send-mail": sendMail(c.dataset.id); break;
    case "gmail-connect": gmailConnect(); break;
    case "cal-connect": G.connect().then(() => { toast("Kalender verbunden ✅"); const cb = $modal.querySelector("[data-show=calafter] input"); if (cb) { cb.disabled = false; cb.checked = true; } const hint = $modal.querySelector(".calhint"); if (hint) hint.remove(); render(); }).catch(e => toast(e.message)); break;
    case "open-thread": window.open(G.threadUrl(c.dataset.t), "_blank", "noopener"); break;
    case "open-inbox": window.open(G.inboxUrl(), "_blank", "noopener"); break;
    case "lead-from-mail": closeModal(); openDetail(c.dataset.id); break;
  }
}
function confirmDiscard() {
  const b = $modal.querySelector("[data-cm=discard]");
  if (b.dataset.sure) return true;
  b.dataset.sure = "1"; b.textContent = "Nochmal klicken = Anruf wird nicht gezählt"; b.classList.add("sure");
  return false;
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && $modal.innerHTML && !S.active) closeModal();
  const inCall = $modal.querySelector("[data-cm=save-next]");
  if (!inCall) return;
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); saveCall(true); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
  if (!typing && /^[1-6]$/.test(e.key)) setTile(TILES[+e.key - 1].id);
});

// Timer
function tick() {
  if (!S.active || S.active.endedAt) return;
  document.querySelectorAll("[data-timer]").forEach(el => { el.textContent = fmtDur((now() - S.active.startedAt) / 1000); });
}
setInterval(tick, 1000);
// Minütlich neu zeichnen (Fälligkeiten, "heute")
setInterval(() => { if (!$modal.innerHTML && document.activeElement?.id !== "search") render(); }, 60000);

