// ============================================================
//  HIER ANPASSEN – das ist die einzige Datei, die du ändern musst
// ============================================================

// 1) Firebase-Konfiguration: Firebase Console → Projekteinstellungen → "Deine Apps" → Web-App → Config
export const firebaseConfig = {
  apiKey: "AIzaSyDgXn51_BP34H-vRvEIHmgm8l5V_duKqzc",
  authDomain: "colben-media.firebaseapp.com",
  projectId: "colben-media",
  storageBucket: "colben-media.firebasestorage.app",
  messagingSenderId: "665393429707",
  appId: "1:665393429707:web:5d862a7e6a405a2f8d6f4e"
};

// 2) Team: Zugriff haben colben.media@gmail.com und alle Plus-Varianten (colben.media+name@gmail.com).
//    Hier nur Anzeigenamen; ohne Eintrag wird der Teil nach dem + als Name genommen.
export const TEAM = {
  "colben.media@gmail.com": "Moritz"
};

// 3) Pakete + Preise (in Euro)
export const PACKAGES = [
  { id: "inspektion",    name: "Inspektion",    price: 1500 },
  { id: "tuning",        name: "Tuning",        price: 3800 },
  { id: "meisterklasse", name: "Meisterklasse", price: 5500 }
];

// 4) Tagesziel Anrufe pro Person
export const DAILY_GOAL = 60;

// 5) Gründe (beliebig erweiterbar)
export const INTEREST_REASONS = [
  "Keine Website", "Website veraltet", "Mehr Kunden gewünscht", "Nicht mobil",
  "Konkurrenz ist online", "Preis passt", "Google-Sichtbarkeit"
];
export const NO_INTEREST_REASONS = [
  "Zu teuer", "Kein Bedarf", "Hat schon Agentur", "Keine Zeit gerade",
  "Kein Budget gerade", "Macht es selbst", "Social Media reicht"
];

// 6) Gmail-Anbindung: OAuth-Client-ID aus der Google Cloud Console (Google Auth Platform → Clients)
export const GOOGLE_CLIENT_ID = "665393429707-5hau8se3u8poief31mod0g2kcbk7f3jb.apps.googleusercontent.com";
export const GMAIL_ACCOUNT = "colben.media@gmail.com";
export const SENDER_NAME = "Moritz";

// 7) E-Mail-Vorlagen. Platzhalter: {gruss} {firma} {ansprechpartner} {absender} {paket}
export const EMAIL_TEMPLATES = [
  {
    id: "angebot", name: "Angebot nach Telefonat", markOffer: true,
    subject: "Ihr Website-Angebot – {firma}",
    body: `{gruss},

vielen Dank für das nette Telefonat! Wie besprochen sende ich Ihnen anbei unser Angebot für die neue Website von {firma}.

Im Anhang finden Sie auch die ersten Entwürfe. Sagen Sie mir einfach, welche Stufe Ihnen am besten gefällt und was wir noch anpassen sollen – per Antwort auf diese Mail oder telefonisch.

Unser Weihnachtsspecial gilt bis zum 24.12.

Viele Grüße
{absender}
ColbenMedia
0176 47864665 · colben.media@gmail.com`
  },
  {
    id: "entwurf", name: "Entwurf schicken", markOffer: false,
    subject: "Ihr Website-Entwurf – {firma}",
    body: `{gruss},

wie am Telefon besprochen hier der erste Entwurf für die Website von {firma}. Schauen Sie gern in Ruhe rein – ich melde mich in den nächsten Tagen kurz bei Ihnen.

Viele Grüße
{absender}
ColbenMedia
0176 47864665 · colben.media@gmail.com`
  },
  {
    id: "nachfassen", name: "Nachfassen", markOffer: false,
    subject: "Kurze Nachfrage – Website für {firma}",
    body: `{gruss},

ich wollte kurz nachhören, ob Sie schon in unser Angebot schauen konnten. Gibt es noch Fragen oder Wünsche, die wir einbauen sollen?

Viele Grüße
{absender}
ColbenMedia
0176 47864665 · colben.media@gmail.com`
  }
];
