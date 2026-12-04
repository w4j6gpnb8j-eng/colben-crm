// Reine Logik ohne Firebase/DOM – testbar mit Node.

export const STATUS = {
  neu:            { label: "Neu" },
  nicht_erreicht: { label: "Nicht erreicht" },
  rueckruf:       { label: "Rückruf" },
  interesse:      { label: "Interesse · Entwurf" },
  angebot:        { label: "Angebot verschickt" },
  gewonnen:       { label: "Gewonnen" },
  kein_interesse: { label: "Kein Interesse" },
  verloren:       { label: "Verloren" }
};

// Status, die man (noch) anrufen sollte
export const OPEN_STATUSES = ["neu", "nicht_erreicht", "rueckruf", "interesse", "angebot"];

export const DAY = 86400000;
export const MISSES_FOR_CALLBACK = 3; // erst beim 3. Mal "nicht erreicht" in die Rückruf-Liste

export function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function endOfDay(ts) { return startOfDay(ts) + DAY - 1; }

export function normPhone(p) {
  let s = String(p ?? "").trim().replace(/[^\d+]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (s.startsWith("+49")) s = "0" + s.slice(3);
  return s;
}

// Anzeige: Hochkomma aus Excel/Sheets und Hinweise in Klammern entfernen
export function cleanPhone(p) {
  return String(p ?? "").replace(/\([^)]*\)/g, "").replace(/^['’`\s]+/, "").trim();
}

export function telHref(p) {
  const s = String(p ?? "").replace(/[^\d+]/g, "");
  return s ? "tel:" + s : "";
}

export function parseNum(v) {
  if (typeof v === "number") return isFinite(v) ? v : null;
  const s = String(v ?? "").trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}

// Automatischer "heiß"-Vorschlag (nur wenn keiner manuell gesetzt wurde)
export function autoHotReason(l) {
  if (!l || l.website) return "";
  if (l.score != null && l.score >= 9) {
    const mail = l.email ? " + E-Mail bekannt" : "";
    return `Top Lead-Score ${String(l.score).replace(".", ",")}${mail}.`;
  }
  const r = l.rating, n = l.reviews;
  if (r != null && n != null && r >= 4.5 && n >= 50) {
    return `Keine Website, ${String(r).replace(".", ",")}★ bei ${n} Google-Bewertungen.`;
  }
  if (n != null && n >= 150) return `Keine Website, aber ${n} Google-Bewertungen – viel Laufkundschaft.`;
  return "";
}

export function isHot(l) {
  if (!OPEN_STATUSES.includes(l.status)) return false;
  return !!l.hot || (!!autoHotReason(l) && l.hot !== false);
}

// Lead hat per Mail geantwortet und wurde danach noch nicht angerufen
export function isReplied(l) {
  return !!l.lastReplyAt && l.lastReplyAt > (l.lastCallAt || 0);
}

export function isCallbackDue(l, now) {
  if (!l.followUp || l.callbackDone || l.status === "gewonnen") return false;
  return l.followUp <= endOfDay(now);
}

export function isOverdue(l, now) {
  return isCallbackDue(l, now) && l.followUp < now;
}

export function fmtDate(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
}
export function fmtDateTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }) + " " +
    d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}
export function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
}

export function nextStep(l, now) {
  if (l.followUp && !l.callbackDone && l.status !== "gewonnen") {
    const label = isOverdue(l, now) ? "überfällig · " : "";
    return { text: `${label}Rückruf ${fmtDateTime(l.followUp)}`, overdue: isOverdue(l, now) };
  }
  if (l.status === "interesse" && l.draftDue) {
    return { text: `Entwurf bis ${fmtDate(l.draftDue)}`, overdue: l.draftDue < startOfDay(now) };
  }
  if (l.status === "angebot" && l.offerSentAt) {
    const d = Math.floor((now - l.offerSentAt) / DAY);
    return { text: d === 0 ? "Angebot heute raus" : `Angebot seit ${d} Tag${d === 1 ? "" : "en"}`, overdue: d >= 5 };
  }
  if (l.status === "nicht_erreicht" && l.missCount) {
    return { text: `${l.missCount}× nicht erreicht – nochmal probieren`, overdue: false };
  }
  if (l.status === "verloren" || l.status === "kein_interesse") return { text: l.lossReason || "–", overdue: false };
  return { text: "–", overdue: false };
}

// Sortierung: überfällig → fällig → heiß → offen → Rest
export function leadPriority(l, now) {
  if (isReplied(l) && l.status !== "gewonnen") return -1;
  if (isOverdue(l, now)) return 0;
  if (isCallbackDue(l, now)) return 1;
  if (isHot(l)) return 2;
  if (l.status === "interesse" || l.status === "angebot") return 3;
  // Nicht erreicht bleibt an seiner Stelle zwischen den neuen Leads (nicht nach hinten sortieren)
  if (l.status === "neu" || l.status === "nicht_erreicht") return 4;
  if (l.status === "rueckruf") return 5;
  return 9;
}

export function sortLeads(leads, now) {
  return [...leads].sort((a, b) =>
    leadPriority(a, now) - leadPriority(b, now) ||
    (a.followUp || Infinity) - (b.followUp || Infinity) ||
    String(a.name).localeCompare(String(b.name), "de"));
}

export function filterLeads(leads, filter, search, now) {
  const q = String(search || "").trim().toLowerCase();
  return leads.filter(l => {
    if (q && !(`${l.name} ${l.city} ${l.phone} ${l.category} ${l.contactPerson || ""}`.toLowerCase().includes(q))) return false;
    switch (filter) {
      case "alle": return OPEN_STATUSES.includes(l.status) || isCallbackDue(l, now);
      case "faellig": return isCallbackDue(l, now);
      case "heiss": return isHot(l);
      case "antworten": return isReplied(l);
      case "erledigt": return !OPEN_STATUSES.includes(l.status) && !isCallbackDue(l, now);
      default: return l.status === filter;
    }
  });
}

export function kpis({ leads, calls, packages, scope, email, now }) {
  const mine = scope === "me" ? calls.filter(c => c.user === email) : calls;
  const today0 = startOfDay(now);
  const today = mine.filter(c => c.startedAt >= today0);
  const reached = mine.filter(c => c.reached).length;
  const week0 = today0 - 6 * DAY, prev0 = week0 - 7 * DAY;
  const rate = arr => arr.length ? arr.filter(c => c.reached).length / arr.length : null;
  const thisW = rate(mine.filter(c => c.startedAt >= week0));
  const prevW = rate(mine.filter(c => c.startedAt >= prev0 && c.startedAt < week0));
  const byMe = l => scope !== "me" || l.offerBy === email;
  const offers = leads.filter(l => l.offerSentAt && byMe(l));
  const won = leads.filter(l => l.status === "gewonnen" && byMe(l));
  const price = id => (packages.find(p => p.id === id) || {}).price || 0;
  const due = leads.filter(l => isCallbackDue(l, now));
  return {
    total: mine.length,
    today: today.length,
    todayReached: today.filter(c => c.reached).length,
    rate: mine.length ? Math.round(reached / mine.length * 100) : 0,
    rateDelta: thisW != null && prevW != null ? Math.round((thisW - prevW) * 100) : null,
    offers: offers.length,
    offersWeek: offers.filter(l => l.offerSentAt >= week0).length,
    won: won.length,
    revenue: won.reduce((s, l) => s + price(l.package), 0),
    due: due.length,
    overdue: due.filter(l => isOverdue(l, now)).length
  };
}

export function reasonStats(leads) {
  const pos = {}, neg = {};
  for (const l of leads) {
    for (const r of l.interestReasons || []) pos[r] = (pos[r] || 0) + 1;
    for (const r of l.lossReasons || []) neg[r] = (neg[r] || 0) + 1;
  }
  const toList = o => Object.entries(o).map(([t, n]) => ({ t, n })).sort((a, b) => b.n - a.n);
  return { pos: toList(pos), neg: toList(neg) };
}

// Ergebnis des Anruf-Formulars → Änderungen am Lead + Anruf-Protokoll
export function applyCallResult(lead, f, { user, startedAt, endedAt }) {
  const now = endedAt;
  const reached = f.reached === "erreicht";
  const call = {
    leadId: lead.id, leadName: lead.name || "", user, startedAt, endedAt,
    durationSec: Math.round((endedAt - startedAt) / 1000),
    reached, result: reached ? f.outcome : f.reached
  };
  const u = {
    attempts: (lead.attempts || 0) + 1,
    lastCallAt: now, lastCallBy: user,
    lockedBy: null, lockedAt: null,
    updatedAt: now
  };
  if (f.notes && f.notes.trim()) {
    u.notes = [`${new Date(now).toLocaleDateString("de-DE")} ${user.split("@")[0]}: ${f.notes.trim()}`, lead.notes || ""].filter(Boolean).join("\n");
  }
  if (f.contactPerson !== undefined) u.contactPerson = f.contactPerson.trim();
  if (f.email !== undefined) u.email = f.email.trim();
  u.hot = !!f.hot;
  u.hotReason = f.hot ? (f.hotReason || "").trim() : "";

  if (reached) u.missCount = 0;
  if (!reached) {
    if (f.reached === "falsche_nummer") {
      u.status = "verloren"; u.lossReasons = ["Falsche Nummer"]; u.lossReason = "Falsche Nummer";
      u.followUp = null; u.callbackDone = true;
    } else {
      const misses = (lead.missCount || 0) + 1;
      u.missCount = misses;
      u.status = lead.status === "neu" || !lead.status ? "nicht_erreicht" : lead.status;
      if (misses >= MISSES_FOR_CALLBACK) {
        u.followUp = f.followUp || (startOfDay(now) + DAY + 10 * 3600000);
        u.callbackDone = false;
      } else {
        // 1. + 2. Versuch: bleibt in der normalen Liste, Rückruf nur wenn bewusst eingetragen
        u.followUp = f.followUp || null;
        u.callbackDone = !f.followUp;
      }
    }
    return { call, update: u };
  }
  if (f.outcome === "interesse") {
    u.status = "interesse";
    u.interestReasons = f.reasons || [];
    u.draftDue = f.draftDue || null;
    u.followUp = f.followUp || null; u.callbackDone = !f.followUp;
    if (f.package) u.package = f.package;
  } else if (f.outcome === "rueckruf") {
    u.status = "rueckruf";
    u.interestReasons = f.reasons || [];
    u.followUp = f.followUp || (startOfDay(now) + DAY + 10 * 3600000);
    u.callbackDone = false;
    if (f.package) u.package = f.package;
  } else if (f.outcome === "kein_interesse") {
    u.status = "kein_interesse";
    u.lossReasons = f.reasons || [];
    u.lossReason = (f.reasons || []).join(", ");
    u.followUp = f.followUp || null; u.callbackDone = !f.followUp;
    u.hot = false; u.hotReason = "";
  }
  return { call, update: u };
}

// ---------- Import ----------
export const IMPORT_FIELDS = [
  { key: "name",     label: "Firma *",         re: /^(name|firma|firmenname|betrieb|unternehmen|geschäft|geschaeft|business|company|title|titel)$/i, fuzzy: /firma|betrieb|name|unternehmen|geschäft/i },
  { key: "phone",    label: "Telefon *",       re: /^(telefon|tel|phone|telefonnummer|nummer|phone_number|rufnummer)$/i, fuzzy: /tel|phone|nummer|rufn/i },
  { key: "city",     label: "Ort",             re: /^(ort|stadt|city|stadtteil|plz\/ort)$/i, fuzzy: /ort|stadt|city/i },
  { key: "address",  label: "Adresse",         re: /^(adresse|address|anschrift|straße|strasse)$/i, fuzzy: /adress|anschrift|stra/i },
  { key: "category", label: "Branche",         re: /^(branche|kategorie|category|typ|art)$/i, fuzzy: /branch|kateg|categ/i },
  { key: "score",    label: "Lead-Score",      re: /^(lead-?score|score|punkte)$/i, fuzzy: /score/i },
  { key: "rating",   label: "Bewertung (★)",   re: /^(bewertung|rating|sterne|stars)$/i, fuzzy: /bewertung(?!en)|rating|stern/i },
  { key: "reviews",  label: "Anz. Bewertungen", re: /^(bewertungen|reviews|anzahl bewertungen|rezensionen|review count)$/i, fuzzy: /bewertungen|reviews|rezens|anzahl/i },
  { key: "contactPerson", label: "Ansprechpartner", re: /^(ansprechpartner|inhaber|kontakt|contact)$/i, fuzzy: /ansprech|inhaber|kontakt/i },
  { key: "email",    label: "E-Mail",          re: /^(e-?mail|mail)$/i, fuzzy: /mail/i },
  { key: "website",  label: "Website",         re: /^(website|webseite|url|homepage)$/i, fuzzy: /web|url|homepage/i },
  { key: "hotReason", label: "Heiß, weil …",  re: /^(heiß.*|heiss.*|hot|top-?lead.*)$/i, fuzzy: /heiß|heiss|top-?lead/i },
  { key: "notes",    label: "Notiz",           re: /^(notiz|notizen|notes|bemerkung|kommentar|hinweis)$/i, fuzzy: /notiz|note|bemerk|komment|hinweis/i }
];

export function mapColumns(headers) {
  const used = new Set(), map = {};
  for (const pass of ["re", "fuzzy"]) {
    for (const f of IMPORT_FIELDS) {
      if (map[f.key]) continue;
      const h = headers.find(h => !used.has(h) && f[pass].test(String(h).trim()));
      if (h !== undefined) { map[f.key] = h; used.add(h); }
    }
  }
  return map;
}

// Alle Spalten, die keinem Feld zugeordnet sind, bleiben als "extra" erhalten (nichts geht verloren)
export function extraFields(row, map) {
  const used = new Set(Object.values(map).filter(Boolean));
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    const key = String(k).trim(), val = String(v ?? "").trim();
    if (!key || used.has(k) || !val || /^__EMPTY/.test(key)) continue;
    out[key.replace(/[.\/#$\[\]]/g, " ").slice(0, 60)] = val.slice(0, 500);
    if (Object.keys(out).length >= 25) break;
  }
  return out;
}

export function rowsToLeads(rows, map, existing = [], now = Date.now()) {
  const seen = new Set(existing.flatMap(l => [normPhone(l.phone), l.email ? "mail:" + String(l.email).toLowerCase() : ""]).filter(k => k && k !== "mail:"));
  const leads = []; let dupes = 0, invalid = 0;
  for (const r of rows) {
    const get = k => map[k] ? String(r[map[k]] ?? "").trim() : "";
    const name = get("name");
    const rawPhone = get("phone"), rawEmail = get("email");
    const phone = cleanPhone(rawPhone);
    const emailLooksOk = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(rawEmail);
    const email = emailLooksOk ? rawEmail : "";
    const notes = [get("notes")];
    const phoneNote = /\(([^)]*)\)/.exec(rawPhone); if (phoneNote) notes.push("Telefon: " + phoneNote[1].trim());
    if (rawEmail && !emailLooksOk) notes.push(rawEmail.replace(/^\(|\)$/g, "").trim());
    for (const [k, v] of Object.entries(r)) if (/^__EMPTY/.test(k) && String(v).trim()) notes.push(String(v).trim());
    const np = normPhone(phone);
    const phoneOk = np.replace("+", "").length >= 5;
    const emailOk = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email);
    if (!name || (!phoneOk && !emailOk)) { invalid++; continue; }
    const key = phoneOk ? np : "mail:" + email.toLowerCase();
    if (seen.has(key)) { dupes++; continue; }
    seen.add(key);
    leads.push({
      name, phone, phoneNorm: np,
      city: get("city"), address: get("address"), category: get("category"),
      rating: parseNum(get("rating")), reviews: parseNum(get("reviews")), score: parseNum(get("score")),
      contactPerson: get("contactPerson"), email, website: get("website"),
      notes: notes.filter(Boolean).join(" · "),
      extra: extraFields(r, map),
      status: "neu", attempts: 0, hot: get("hotReason") ? true : null, hotReason: get("hotReason"),
      createdAt: now, updatedAt: now
    });
  }
  return { leads, dupes, invalid };
}
