const path = require('path');
const express = require('express');
const fs = require('fs/promises');
const multer = require('multer');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { buildTree, flattenTree, toIndentedOptions } = require('../lib/categoryTree');

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, '..', 'uploads')),
  filename: (req, file, cb) => {
    const safeBase = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const ext = path.extname(file.originalname || '').slice(0, 10);
    cb(null, `${safeBase}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype);
    cb(ok ? null : new Error('Nur Bilder (jpg/png/webp/gif) sind erlaubt.'), ok);
  }
});

router.get('/articles', requireAuth, async (req, res) => {
  const q = (req.query.q || '').toString().trim();
  const categoryId = req.query.category_id ? Number(req.query.category_id) : null;

  const [catRows] = await pool.query('SELECT id, name, parent_id, sort_order FROM categories');
  const categories = toIndentedOptions(flattenTree(buildTree(catRows)));

  const params = [];
  let where = '1=1';
  if (q) {
    where += ' AND (a.name LIKE ? OR a.description LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }
  if (categoryId) {
    where += ' AND a.category_id = ?';
    params.push(categoryId);
  }

  const [articles] = await pool.query(
    `
    SELECT a.id, a.name, a.description, a.price, a.purchase_price, a.image_path, a.active, a.category_id,
           c.name AS category_name
    FROM articles a
    LEFT JOIN categories c ON c.id = a.category_id
    WHERE ${where}
    ORDER BY a.name ASC, a.id ASC
    `,
    params
  );

  res.render('articles/list', { title: 'Artikel', articles, categories, q, categoryId });
});

router.get('/articles/new', requireAuth, async (req, res) => {
  const [catRows] = await pool.query('SELECT id, name, parent_id, sort_order FROM categories');
  const categories = toIndentedOptions(flattenTree(buildTree(catRows)));
  res.render('articles/form', {
    title: 'Artikel erstellen',
    mode: 'create',
    article: { name: '', description: '', price: '0.00', purchase_price: '0.00', category_id: null, active: 1, image_path: null },
    categories
  });
});

router.post('/articles', requireAuth, upload.single('image'), async (req, res) => {
  const { name, description, price, purchase_price, category_id, active } = req.body;
  if (!name || !name.trim()) {
    req.flash('error', 'Bitte einen Artikelnamen eingeben.');
    return res.redirect('/articles/new');
  }

  const cid = category_id ? Number(category_id) : null;
  const pr = Number(price || 0);
  const pp = Number(purchase_price || 0);
  const isActive = active ? 1 : 0;
  const imagePath = req.file ? `/uploads/${req.file.filename}` : null;

  await pool.query(
    'INSERT INTO articles (name, description, price, purchase_price, image_path, category_id, active) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name.trim(), description || null, pr, pp, imagePath, cid || null, isActive]
  );
  req.flash('success', 'Artikel wurde erstellt.');
  return res.redirect('/articles');
});

router.get('/articles/:id/edit', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [[article]] = await pool.query(
    'SELECT id, name, description, price, purchase_price, image_path, category_id, active FROM articles WHERE id = ?',
    [id]
  );
  if (!article) return res.status(404).send('Not found');
  const [catRows] = await pool.query('SELECT id, name, parent_id, sort_order FROM categories');
  const categories = toIndentedOptions(flattenTree(buildTree(catRows)));
  res.render('articles/form', { title: 'Artikel bearbeiten', mode: 'edit', article, categories });
});

router.post('/articles/:id', requireAuth, upload.single('image'), async (req, res) => {
  const id = Number(req.params.id);
  const { name, description, price, purchase_price, category_id, active, keep_image } = req.body;

  if (!name || !name.trim()) {
    req.flash('error', 'Bitte einen Artikelnamen eingeben.');
    return res.redirect(`/articles/${id}/edit`);
  }

  const cid = category_id ? Number(category_id) : null;
  const pr = Number(price || 0);
  const pp = Number(purchase_price || 0);
  const isActive = active ? 1 : 0;

  let imagePath = null;
  if (req.file) {
    // Neues Bild: altes lokales Upload-Bild löschen (falls vorhanden)
    const [[existing]] = await pool.query('SELECT image_path FROM articles WHERE id = ?', [id]);
    const oldPath = existing && existing.image_path ? String(existing.image_path) : '';
    if (oldPath.startsWith('/uploads/')) {
      const oldFile = path.basename(oldPath);
      const oldFsPath = path.join(__dirname, '..', 'uploads', oldFile);
      await fs.unlink(oldFsPath).catch(() => {});
    }
    imagePath = `/uploads/${req.file.filename}`;
  } else if (keep_image) {
    // keep existing image
    const [[existing]] = await pool.query('SELECT image_path FROM articles WHERE id = ?', [id]);
    imagePath = existing ? existing.image_path : null;
  }

  await pool.query(
    'UPDATE articles SET name = ?, description = ?, price = ?, purchase_price = ?, image_path = ?, category_id = ?, active = ? WHERE id = ?',
    [name.trim(), description || null, pr, pp, imagePath, cid || null, isActive, id]
  );
  req.flash('success', 'Artikel wurde gespeichert.');
  return res.redirect('/articles');
});

router.post('/articles/:id/delete', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  await pool.query('DELETE FROM articles WHERE id = ?', [id]);
  req.flash('success', 'Artikel wurde gelöscht.');
  return res.redirect('/articles');
});

module.exports = router;

