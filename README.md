# Colben Media CRM 📞

Lead-Liste mit Anruf-Taste, Auswertung nach jedem Anruf, Live-Sync zwischen beiden Macs.
Läuft komplett im Browser: **GitHub Pages** (Hosting) + **Firebase** (Login + Datenbank). Kosten: 0 €.

## Setup in ~15 Minuten

### 1. Firebase-Projekt
1. https://console.firebase.google.com → **Projekt hinzufügen** → z. B. `colben-crm` (Analytics aus).
2. **Authentication** → Los geht's → **E-Mail/Passwort** aktivieren.
3. Authentication → **Users** → *Nutzer hinzufügen*: deine E-Mail + Passwort und die von deinem Partner.
4. **Firestore Database** → Datenbank erstellen → Standort **europe-west3 (Frankfurt)** → Produktionsmodus.
5. Firestore → **Regeln** → Inhalt von `firestore.rules` reinkopieren, **eure zwei E-Mails** eintragen → Veröffentlichen.
6. Projekteinstellungen (⚙️) → *Deine Apps* → **Web-App `</>`** hinzufügen → den `firebaseConfig`-Block kopieren.

### 2. config.js ausfüllen
- `firebaseConfig` einfügen (der apiKey ist kein Geheimnis – die Regeln schützen die Daten)
- `TEAM`: eure zwei E-Mails + Namen (gleiche E-Mails wie in den Regeln!)
- `PACKAGES`: eure drei Preise
- `DAILY_GOAL`, Gründe-Listen nach Wunsch

### 3. Live auf GitHub Pages
1. Neues Repo auf GitHub, z. B. `colben-crm` → alle Dateien hochladen (*Add file → Upload files*).
2. Repo → **Settings → Pages** → Source: *Deploy from a branch* → `main` / `root` → Save.
3. Nach ~1 Min läuft es unter `https://DEINNAME.github.io/colben-crm/`.
4. **Wichtig:** Firebase → Authentication → Einstellungen → **Autorisierte Domains** → `DEINNAME.github.io` hinzufügen.

**Eigene Domain** (z. B. `crm.colbenmedia.de`): bei Pages unter *Custom domain* eintragen, beim Domain-Anbieter einen CNAME `crm` → `DEINNAME.github.io` anlegen, und die Domain auch in Firebase bei den autorisierten Domains eintragen.

### 4. Auf beiden Macs
- Seite in Chrome öffnen → anmelden → Menü ⋮ → *Streamen, speichern und teilen* → **Als App installieren** (eigenes Fenster + Dock-Icon).
- Telefonieren übers iPhone: Mac und iPhone mit derselben Apple-ID, auf dem iPhone *Einstellungen → Telefon → Anrufe auf anderen Geräten → Mac* einschalten. Beim ersten Klick auf die blaue Taste fragt der Browser, ob FaceTime öffnen darf → **Immer erlauben**.

### 5. Leads importieren
Claude-Sheet → **Download als .xlsx** → im CRM auf **Import** → Datei reinziehen → Spalten prüfen → Importieren. Duplikate (gleiche Nummer) werden übersprungen, du kannst also jederzeit neue Listen nachschieben.

## So funktioniert's
- **Blaue Taste** → Anruf startet übers iPhone, Zeile wird rot, Timer läuft, der Lead ist für den anderen Mac gesperrt.
- **Rote Taste** → Auswertung: erreicht? Ergebnis, Gründe, heiß + Satz, Ansprechpartner, E-Mail, Entwurf-Frist, Folgetermin, Paket, Notiz.
- **Rückrufe** landen automatisch im Filter *Rückruf fällig* und werden per Häkchen abgehakt.
- **Angebote & Gründe**: Entwurf → Angebot verschickt → Gewonnen/Verloren (mit Grund) + Auswertung, warum Leute Interesse haben oder nicht.
- Heiß-Vorschlag automatisch, wenn kein Website-Eintrag und ≥ 4,5★ bei ≥ 50 Bewertungen.

## Dateien
| Datei | Inhalt |
|---|---|
| `config.js` | **deine Einstellungen** |
| `app.js` | Oberfläche, Anruf-Flow, Firebase |
| `logic.js` | Kennzahlen, Status-Logik, Import (getestet) |
| `styles.css` | Look |
| `firestore.rules` | Zugriff nur fürs Team |
