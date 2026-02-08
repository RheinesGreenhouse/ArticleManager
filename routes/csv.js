const express = require('express');
const path = require('path');
const ejs = require('ejs');
const multer = require('multer');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { Parser } = require('json2csv');
const Papa = require('papaparse');

const router = express.Router();

const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = (file.mimetype || '').includes('csv') || (file.originalname || '').toLowerCase().endsWith('.csv');
    cb(ok ? null : new Error('Bitte eine CSV-Datei auswählen.'), ok);
  }
});

router.get('/csv/import', requireAuth, (req, res) => {
  res.render('csv/import', { title: 'CSV Import' });
});

router.get('/csv/export', requireAuth, async (req, res) => {
  const [rows] = await pool.query(`
    SELECT a.id, a.name, a.description, a.price, a.purchase_price, a.image_path, a.active,
           c.name AS category
    FROM articles a
    LEFT JOIN categories c ON c.id = a.category_id
    ORDER BY a.id ASC
  `);

  const fields = ['id', 'name', 'description', 'price', 'purchase_price', 'category', 'image_path', 'active'];
  const parser = new Parser({ fields, withBOM: true });
  const csv = parser.parse(rows);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="articles-export.csv"');
  return res.send(csv);
});

function normalizeHeader(s) {
  const v = (s ?? '').toString().trim().replace(/^\uFEFF/, '');
  return v;
}

function ensureUniqueHeaders(headers) {
  const seen = new Map();
  return headers.map((h) => {
    const base = normalizeHeader(h) || 'Spalte';
    const key = base.toLowerCase();
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

function parsePriceToNumber(input) {
  if (input === null || typeof input === 'undefined') return 0;
  let s = String(input).trim();
  if (!s) return 0;
  s = s.replace(/[€\s]/g, '');

  // 1.234,56 -> 1234.56
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',') && !s.includes('.')) {
    // 12,990 -> 12.990
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function parseActive(input) {
  const s = (input ?? '').toString().trim().toLowerCase();
  if (!s) return 1;
  if (['0', 'false', 'nein', 'no', 'inactive', 'inaktiv'].includes(s)) return 0;
  return 1;
}

function normalizeImagePath(v) {
  const s = (v ?? '').toString().trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('/uploads/')) return s;
  return null;
}

function guessCsvFormat(data) {
  // data: array of arrays
  if (!Array.isArray(data) || data.length === 0) return { format: 'table' };

  const rowCount = data.length;
  const colCount = Math.max(...data.map((r) => (Array.isArray(r) ? r.length : 0)));

  // Heuristik: "transposed" hat typischerweise wenig Zeilen (Felder) und viele Spalten (Artikel)
  // und die erste Spalte ist mit Feldnamen gefüllt.
  const firstColNonEmpty = data.filter((r) => r && r[0] && String(r[0]).trim()).length;
  const isLikelyTransposed = rowCount <= 60 && colCount >= 6 && firstColNonEmpty / rowCount > 0.8;

  return { format: isLikelyTransposed ? 'transposed' : 'table' };
}

function tableToRecords(data) {
  const headerRow = ensureUniqueHeaders(data[0] || []);
  const records = [];
  for (let i = 1; i < data.length; i += 1) {
    const row = data[i] || [];
    if (!row.length) continue;
    const rec = {};
    for (let c = 0; c < headerRow.length; c += 1) {
      rec[headerRow[c]] = (row[c] ?? '').toString();
    }
    records.push(rec);
  }
  return { headers: headerRow, records };
}

function transposedToRecords(data) {
  const keys = ensureUniqueHeaders(data.map((r) => (r && r[0] ? r[0] : '')));
  const maxCols = Math.max(...data.map((r) => (Array.isArray(r) ? r.length : 0)));
  const itemCount = Math.max(0, maxCols - 1);
  const records = Array.from({ length: itemCount }, () => ({}));

  for (let r = 0; r < data.length; r += 1) {
    const row = data[r] || [];
    const key = keys[r];
    for (let c = 1; c < maxCols; c += 1) {
      records[c - 1][key] = (row[c] ?? '').toString();
    }
  }
  return { headers: keys, records };
}

function getCell(record, col) {
  if (!col) return '';
  return (record && Object.prototype.hasOwnProperty.call(record, col)) ? record[col] : '';
}

function renderStandaloneEjs(res, viewRelativePath, locals) {
  const filePath = path.join(__dirname, '..', 'views', ...viewRelativePath.split('/')) + '.ejs';
  return ejs.renderFile(filePath, locals, {}, (err, html) => {
    if (err) {
      // eslint-disable-next-line no-console
      console.error(err);
      res.status(500).send('Template render error');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });
}

// Import flow: upload CSV -> mapping UI -> apply (create/update)
router.post('/csv/import/analyze', requireAuth, (req, res) => {
  uploadCsv.single('file')(req, res, (err) => {
    if (err) {
      req.flash('error', err.message || 'CSV Upload fehlgeschlagen.');
      return res.redirect('/csv/import');
    }
    if (!req.file || !req.file.buffer) {
      req.flash('error', 'Bitte eine CSV-Datei hochladen.');
      return res.redirect('/csv/import');
    }

    const text = req.file.buffer.toString('utf8');
    const parsed = Papa.parse(text, {
      delimiter: '',
      skipEmptyLines: 'greedy',
      quoteChar: '"'
    });

    if (parsed.errors && parsed.errors.length) {
      // Oft sind das Folgefehler, wenn Delimiter/Quotes kaputt sind.
      req.flash('error', `CSV konnte nicht gelesen werden: ${parsed.errors[0].message || 'Formatfehler'}`);
      return res.redirect('/csv/import');
    }

    const data = (parsed.data || []).filter((r) => Array.isArray(r) && r.some((x) => String(x ?? '').trim() !== ''));
    if (!data.length) {
      req.flash('error', 'CSV enthält keine Daten.');
      return res.redirect('/csv/import');
    }

    const forced = (req.body && req.body.format ? String(req.body.format) : 'auto').toLowerCase();
    const guessed = guessCsvFormat(data).format;
    const format =
      forced === 'table' ? 'table' :
      forced === 'transposed' ? 'transposed' :
      guessed;
    const converted = format === 'transposed' ? transposedToRecords(data) : tableToRecords(data);

    // In Session halten, damit wir kein riesiges Hidden-JSON brauchen.
    req.session.csvImport = {
      createdAt: Date.now(),
      fileName: req.file.originalname || 'upload.csv',
      delimiter: parsed.meta && parsed.meta.delimiter ? parsed.meta.delimiter : '',
      format,
      headers: converted.headers,
      records: converted.records.slice(0, 5000) // Safety cap
    };

    // Default-Mapping-Vorschläge (für deine Datei passt das direkt)
    const headers = converted.headers;
    const findHeader = (candidates) => headers.find((h) => candidates.some((x) => h.toLowerCase() === x.toLowerCase())) || '';
    const defaultMapping = {
      nameCol: findHeader(['Name*', 'Name', 'Artikelname', 'Artikel']),
      categoryCol: findHeader(['Kategorie', 'Category']),
      descriptionCol: findHeader(['Beschreibung', 'Description']),
      priceCol: findHeader(['Verkaufspreis Brutto*', 'Verkaufspreis Brutto', 'Preis', 'price']),
      purchasePriceCol: findHeader(['Einkaufspreis', 'purchase_price', 'Einkaufspreis Netto', 'EK', 'EK-Preis']),
      activeCol: findHeader(['active', 'aktiv', 'Lagerbestandstatus']),
      imageCol: findHeader(['image_url', 'image_path', 'Bild', 'BildUrl'])
    };

    const viewLocals = {
      title: 'CSV Feldzuordnung',
      format,
      delimiter: req.session.csvImport.delimiter || '(auto)',
      headers,
      sample: converted.records.slice(0, 8),
      counts: { rows: converted.records.length, cols: headers.length },
      defaultMapping
    };

    // Wir rendern hier bewusst "standalone" (ohne Layout), um Layout-Engines/Overrides auszuschließen.
    return renderStandaloneEjs(res, 'csv/map', viewLocals);
  });
});

// Backwards compatibility: older form action
router.post('/csv/import/preview', requireAuth, (req, res, next) => {
  req.url = '/csv/import/analyze';
  next();
});

router.post('/csv/import/apply', requireAuth, express.urlencoded({ extended: false, limit: '2mb' }), async (req, res) => {
  const imp = req.session.csvImport;
  if (!imp || !imp.records || !imp.headers) {
    req.flash('error', 'Keine CSV-Analyse gefunden. Bitte erneut importieren.');
    return res.redirect('/csv/import');
  }

  const {
    nameCol, descriptionCol, priceCol, purchasePriceCol, categoryCol, activeCol, imageCol,
    activeConst
  } = req.body;

  if (!nameCol || !priceCol) {
    req.flash('error', 'Bitte mindestens Artikelname und Preis zuordnen.');
    return res.redirect('/csv/import');
  }

  // Preload categories map
  const [cats] = await pool.query('SELECT id, name, parent_id FROM categories');
  const catByKey = new Map(cats.map((c) => [`${c.parent_id ?? 0}:${c.name.toLowerCase()}`, c.id]));

  const getOrCreateCategory = async (name, parentId = null) => {
    if (!name) return null;
    const key = `${parentId ?? 0}:${name.toLowerCase()}`;
    if (catByKey.has(key)) return catByKey.get(key);
    const [result] = await pool.query('INSERT INTO categories (name, parent_id) VALUES (?, ?)', [name, parentId]);
    const id = result.insertId;
    catByKey.set(key, id);
    return id;
  };

  const ensureCategoryPath = async (pathStr) => {
    const raw = (pathStr || '').toString().trim();
    if (!raw) return null;
    const parts = raw.split('>').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return null;
    let parentId = null;
    for (const p of parts) {
      // eslint-disable-next-line no-await-in-loop
      parentId = await getOrCreateCategory(p, parentId);
    }
    return parentId;
  };

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const rec of imp.records) {
    const name = getCell(rec, nameCol).toString().trim();
    if (!name) {
      skipped += 1;
      continue;
    }

    const description = descriptionCol ? (getCell(rec, descriptionCol).toString() || null) : null;
    const price = parsePriceToNumber(getCell(rec, priceCol));
    const purchasePrice = purchasePriceCol ? parsePriceToNumber(getCell(rec, purchasePriceCol)) : 0;

    const categoryRaw = categoryCol ? getCell(rec, categoryCol).toString().trim() : '';
    const categoryId = await ensureCategoryPath(categoryRaw);

    const active =
      activeConst ? parseActive(activeConst) :
      activeCol ? parseActive(getCell(rec, activeCol)) :
      1;

    const imagePath = imageCol ? normalizeImagePath(getCell(rec, imageCol)) : null;

    const [existing] = await pool.query(
      'SELECT id FROM articles WHERE name = ? AND ((category_id IS NULL AND ? IS NULL) OR category_id = ?) LIMIT 1',
      [name, categoryId, categoryId]
    );

    if (existing.length) {
      await pool.query(
        'UPDATE articles SET description = ?, price = ?, purchase_price = ?, active = ?, category_id = ?, image_path = COALESCE(?, image_path) WHERE id = ?',
        [description, price, purchasePrice, active, categoryId, imagePath, existing[0].id]
      );
      updated += 1;
    } else {
      await pool.query(
        'INSERT INTO articles (name, description, price, purchase_price, category_id, active, image_path) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [name, description, price, purchasePrice, categoryId, active, imagePath]
      );
      created += 1;
    }
  }

  req.session.csvImport = null;
  req.flash('success', `CSV importiert. Neu: ${created}, aktualisiert: ${updated}, übersprungen: ${skipped}.`);
  return res.redirect('/articles');
});

module.exports = router;

