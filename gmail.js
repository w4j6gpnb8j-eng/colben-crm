// Gmail-Anbindung über Google Identity Services (OAuth im Browser, kein Server nötig).
// Rechte: nur Mails SENDEN und Posteingang LESEN. Kein Löschen, kein Ändern.
import { GOOGLE_CLIENT_ID, GMAIL_ACCOUNT } from "./config.js?v=20261204180906";

const SCOPES = "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly";
const API = "https://gmail.googleapis.com/gmail/v1/users/me/";
let token = null, exp = 0, client = null, pending = null;

try {
  const s = JSON.parse(sessionStorage.getItem("cm_gtoken") || "null");
  if (s && s.exp > Date.now()) { token = s.t; exp = s.exp; }
} catch {}

export const gmailConfigured = () => !!GOOGLE_CLIENT_ID;
export const gmailConnected = () => !!token && Date.now() < exp - 60000;

function ensureClient() {
  if (client) return client;
  if (!window.google?.accounts?.oauth2) throw new Error("Google-Login lädt noch – kurz warten.");
  client = window.google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: SCOPES,
    hint: GMAIL_ACCOUNT,
    callback: r => {
      if (r.error) pending?.rej(new Error(r.error_description || r.error));
      else {
        token = r.access_token; exp = Date.now() + (r.expires_in || 3600) * 1000;
        try { sessionStorage.setItem("cm_gtoken", JSON.stringify({ t: token, exp })); } catch {}
        pending?.res(token);
      }
      pending = null;
    },
    error_callback: e => { pending?.rej(new Error(e?.type === "popup_closed" ? "Google-Fenster geschlossen" : (e?.message || "Abgebrochen"))); pending = null; }
  });
  return client;
}

// Muss aus einem Klick heraus aufgerufen werden (Popup)
export function connect() {
  return new Promise((res, rej) => {
    try { pending = { res, rej }; ensureClient().requestAccessToken({ prompt: "" }); }
    catch (e) { rej(e); }
  });
}

export function disconnect() {
  try { if (token) window.google?.accounts?.oauth2?.revoke(token, () => {}); } catch {}
  token = null; exp = 0;
  try { sessionStorage.removeItem("cm_gtoken"); } catch {}
}

async function api(path, opts = {}) {
  if (!gmailConnected()) throw new Error("Gmail nicht verbunden");
  const r = await fetch(API + path, { ...opts, headers: { Authorization: "Bearer " + token, ...(opts.headers || {}) } });
  if (r.status === 401) { token = null; exp = 0; throw new Error("Gmail-Verbindung abgelaufen – bitte neu verbinden"); }
  if (!r.ok) throw new Error("Gmail " + r.status + ": " + (await r.text()).slice(0, 200));
  return r.json();
}

// ---------- MIME ----------
const enc = new TextEncoder();
export function bytesToB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64str = s => bytesToB64(enc.encode(s));
const wrap = s => s.replace(/.{1,76}/g, "$&\r\n");
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64str(s)}?=`;

export function isSingleEmail(s) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(String(s || "").trim());
}

export function buildMime({ to, fromName, subject, body, attachments = [] }) {
  if (!isSingleEmail(to)) throw new Error("Genau eine gültige Empfänger-Adresse nötig.");
  const head = [
    `To: ${to.trim()}`,
    fromName ? `From: ${encWord(fromName)} <${GMAIL_ACCOUNT}>` : null,
    `Subject: ${encWord(subject)}`,
    "MIME-Version: 1.0"
  ].filter(Boolean);
  const text = ['Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap(b64str(body))];
  if (!attachments.length) return [...head, ...text].join("\r\n");
  const boundary = "cm_" + Math.random().toString(36).slice(2);
  const parts = [`--${boundary}`, ...text];
  for (const a of attachments) {
    const n = encWord(a.name);
    parts.push(`--${boundary}`,
      `Content-Type: ${a.type || "application/octet-stream"}; name="${n}"`,
      `Content-Disposition: attachment; filename="${n}"`,
      "Content-Transfer-Encoding: base64", "", wrap(bytesToB64(a.bytes)));
  }
  parts.push(`--${boundary}--`, "");
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts].join("\r\n");
}

export const toRaw = mime => bytesToB64(enc.encode(mime)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function send(msg) {
  return api("messages/send", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw: toRaw(buildMime(msg)) })
  });
}

export function parseFrom(from) {
  const m = /<([^>]+)>/.exec(from || "");
  return (m ? m[1] : String(from || "")).trim().toLowerCase();
}

export async function unread() {
  const l = await api("messages?maxResults=30&q=" + encodeURIComponent("is:unread in:inbox"));
  const ids = (l.messages || []).map(m => m.id);
  const msgs = await Promise.all(ids.map(id =>
    api(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`).catch(() => null)));
  return {
    count: l.resultSizeEstimate ?? ids.length,
    msgs: msgs.filter(Boolean).map(m => {
      const h = n => (m.payload?.headers || []).find(x => x.name.toLowerCase() === n.toLowerCase())?.value || "";
      return { id: m.id, threadId: m.threadId, from: h("From"), email: parseFrom(h("From")), subject: h("Subject"), date: +m.internalDate, snippet: m.snippet || "" };
    })
  };
}

export const threadUrl = threadId => `https://mail.google.com/mail/?authuser=${encodeURIComponent(GMAIL_ACCOUNT)}#inbox/${threadId}`;
export const inboxUrl = () => `https://mail.google.com/mail/?authuser=${encodeURIComponent(GMAIL_ACCOUNT)}#inbox`;

export function fillTemplate(tpl, lead, sender, pkgName) {
  const cp = (lead.contactPerson || "").trim();
  const vars = {
    gruss: cp ? `Hallo ${cp}` : "Guten Tag",
    firma: lead.name || "", ansprechpartner: cp, absender: sender || "", paket: pkgName || ""
  };
  const f = s => s.replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
  return { subject: f(tpl.subject), body: f(tpl.body) };
}
