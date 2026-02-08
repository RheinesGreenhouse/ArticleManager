const express = require('express');
const bcrypt = require('bcrypt');
const { pool } = require('../db');
const { requireAuth, requireGuest } = require('../middleware/auth');

const router = express.Router();

router.get('/login', requireGuest, (req, res) => {
  const msg = (req.flash('error') || [])[0] || null;
  res.render('login', {
    title: 'Login',
    message: msg
  });
});

router.post('/login', requireGuest, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    req.flash('error', 'Bitte Benutzername und Passwort eingeben.');
    return res.redirect('/login');
  }

  const [rows] = await pool.query('SELECT id, password_hash FROM users WHERE username = ? LIMIT 1', [username]);
  if (rows.length === 0) {
    req.flash('error', 'Ungültige Login-Daten.');
    return res.redirect('/login');
  }

  const ok = await bcrypt.compare(password, rows[0].password_hash);
  if (!ok) {
    req.flash('error', 'Ungültige Login-Daten.');
    return res.redirect('/login');
  }

  req.session.userId = rows[0].id;
  req.session.username = username;
  return res.redirect('/');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

router.get('/account/password', requireAuth, (req, res) => {
  res.render('account/password', { title: 'Passwort ändern' });
});

router.post('/account/password', requireAuth, async (req, res) => {
  const { current_password, new_password, new_password_confirm } = req.body;
  if (!current_password || !new_password || !new_password_confirm) {
    req.flash('error', 'Bitte alle Felder ausfüllen.');
    return res.redirect('/account/password');
  }
  if (new_password !== new_password_confirm) {
    req.flash('error', 'Neues Passwort stimmt nicht überein.');
    return res.redirect('/account/password');
  }
  if (new_password.length < 8) {
    req.flash('error', 'Neues Passwort muss mindestens 8 Zeichen haben.');
    return res.redirect('/account/password');
  }

  const userId = req.session.userId;
  const [[row]] = await pool.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [userId]);
  if (!row) {
    req.flash('error', 'Benutzer nicht gefunden.');
    return res.redirect('/account/password');
  }

  const ok = await bcrypt.compare(current_password, row.password_hash);
  if (!ok) {
    req.flash('error', 'Aktuelles Passwort ist falsch.');
    return res.redirect('/account/password');
  }

  const passwordHash = await bcrypt.hash(new_password, 12);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, userId]);
  req.flash('success', 'Passwort wurde geändert.');
  return res.redirect('/');
});

module.exports = router;

