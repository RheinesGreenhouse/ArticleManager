const express = require('express');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { buildTree, flattenTree, toIndentedOptions } = require('../lib/categoryTree');

const router = express.Router();

router.get('/categories', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, name, description, parent_id, created_at, updated_at FROM categories'
  );
  const tree = buildTree(rows);
  res.render('categories/list', { title: 'Kategorien', tree });
});

router.get('/categories/new', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, parent_id FROM categories');
  const categories = toIndentedOptions(flattenTree(buildTree(rows)));
  res.render('categories/form', {
    title: 'Kategorie erstellen',
    mode: 'create',
    category: { name: '', description: '', parent_id: null },
    categories
  });
});

router.post('/categories', requireAuth, async (req, res) => {
  const { name, description, parent_id } = req.body;
  if (!name || !name.trim()) {
    req.flash('error', 'Bitte einen Kategorienamen eingeben.');
    return res.redirect('/categories/new');
  }

  const pid = parent_id ? Number(parent_id) : null;

  await pool.query(
    'INSERT INTO categories (name, description, parent_id) VALUES (?, ?, ?)',
    [name.trim(), description || null, pid || null]
  );
  req.flash('success', 'Kategorie wurde erstellt.');
  return res.redirect('/categories');
});

router.get('/categories/:id/edit', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [[category]] = await pool.query(
    'SELECT id, name, description, parent_id FROM categories WHERE id = ?',
    [id]
  );
  if (!category) return res.status(404).send('Not found');

  const [rows] = await pool.query('SELECT id, name, parent_id FROM categories WHERE id <> ?', [id]);
  const categories = toIndentedOptions(flattenTree(buildTree(rows)));
  res.render('categories/form', { title: 'Kategorie bearbeiten', mode: 'edit', category, categories });
});

router.post('/categories/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { name, description, parent_id } = req.body;

  if (!name || !name.trim()) {
    req.flash('error', 'Bitte einen Kategorienamen eingeben.');
    return res.redirect(`/categories/${id}/edit`);
  }

  const pid = parent_id ? Number(parent_id) : null;

  if (pid === id) {
    req.flash('error', 'Eine Kategorie kann nicht sich selbst als Elternkategorie haben.');
    return res.redirect(`/categories/${id}/edit`);
  }

  await pool.query(
    'UPDATE categories SET name = ?, description = ?, parent_id = ? WHERE id = ?',
    [name.trim(), description || null, pid || null, id]
  );
  req.flash('success', 'Kategorie wurde gespeichert.');
  return res.redirect('/categories');
});

router.post('/categories/:id/delete', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  // Articles in this category become NULL category (FK ON DELETE SET NULL)
  // Child categories become root (FK ON DELETE SET NULL on parent_id)
  await pool.query('DELETE FROM categories WHERE id = ?', [id]);
  req.flash('success', 'Kategorie wurde gelöscht.');
  return res.redirect('/categories');
});

module.exports = router;

