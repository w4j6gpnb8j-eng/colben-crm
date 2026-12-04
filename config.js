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
