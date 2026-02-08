# Greenhouse Artikelverwaltung

Admin-Panel (Node.js/Express + MySQL) zum **Importieren, Erstellen und Verwalten** von Artikeln und verschachtelten Kategorien, inkl. **CSV Import/Export** und **Bildupload**.

## Voraussetzungen

- Node.js (>= 18 empfohlen)
- Zugriff auf MySQL (Datenbank bereits vorhanden)

## Setup

1. `.env` anlegen:
   - Kopiere `.env.example` nach `.env`
   - Trage `DB_PASSWORD` und `SESSION_SECRET` ein

2. Abhängigkeiten installieren:

```bash
npm install
```

3. Datenbanktabellen + Admin-User anlegen:

```bash
npm run setup
```

4. Server starten:

```bash
npm run dev
```

## Login

- Standard (falls nicht überschrieben): `admin / admin`
- Ändere das Passwort nach dem ersten Login.

## Routen (Überblick)

- Admin:
  - `GET /login`
  - `GET /` Dashboard (geschützt)
  - `GET /categories` Kategorien verwalten
  - `GET /articles` Artikel verwalten
  - `GET /csv/import` CSV Import
  - `GET /csv/export` CSV Export
- Public API (für späteres Verkaufs-Frontend):
  - `GET /api/categories`
  - `GET /api/articles`
  - `GET /api/articles/:id`

