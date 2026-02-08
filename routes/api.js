const express = require('express');
const { pool } = require('../db');
const { buildTree } = require('../lib/categoryTree');

const router = express.Router();

router.get('/api/categories', async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, description, parent_id, sort_order FROM categories');
  res.json(buildTree(rows));
});

router.get('/api/articles', async (req, res) => {
  const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
  const q = (req.query.q || '').toString().trim();

  const params = [];
  let where = 'a.active = 1';
  if (categoryId) {
    where += ' AND a.category_id = ?';
    params.push(categoryId);
  }
  if (q) {
    where += ' AND (a.name LIKE ? OR a.description LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }

  const [rows] = await pool.query(
    `
    SELECT a.id, a.name, a.description, a.price, a.image_path, a.category_id,
           c.name AS category_name
    FROM articles a
    LEFT JOIN categories c ON c.id = a.category_id
    WHERE ${where}
    ORDER BY a.name ASC, a.id ASC
    `,
    params
  );
  res.json(rows);
});

router.get('/api/articles/:id', async (req, res) => {
  const id = Number(req.params.id);
  const [[row]] = await pool.query(
    `
    SELECT a.id, a.name, a.description, a.price, a.image_path, a.active, a.category_id,
           c.name AS category_name
    FROM articles a
    LEFT JOIN categories c ON c.id = a.category_id
    WHERE a.id = ?
    LIMIT 1
    `,
    [id]
  );
  if (!row) return res.status(404).json({ error: 'Not found' });
  if (!row.active) return res.status(404).json({ error: 'Not found' });
  return res.json(row);
});

module.exports = router;

