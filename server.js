require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const morgan = require('morgan');
const methodOverride = require('method-override');
const expressLayouts = require('express-ejs-layouts');

const authRoutes = require('./routes/auth');
const categoryRoutes = require('./routes/categories');
const articleRoutes = require('./routes/articles');
const csvRoutes = require('./routes/csv');
const apiRoutes = require('./routes/api');
const { requireAuth } = require('./middleware/auth');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('layout', 'layout');
app.use(expressLayouts);

app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(morgan('dev'));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(methodOverride('_method'));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax' }
}));

// Minimaler Flash-Mechanismus (ersetzt connect-flash)
app.use((req, res, next) => {
  if (!req.session) return next();
  if (!req.session._flash) req.session._flash = {};

  req.flash = (type, message) => {
    if (!type) return [];
    if (typeof message === 'undefined') {
      const msgs = req.session._flash[type] || [];
      delete req.session._flash[type];
      return msgs;
    }
    if (!req.session._flash[type]) req.session._flash[type] = [];
    req.session._flash[type].push(String(message));
    return req.session._flash[type];
  };
  next();
});

app.use((req, res, next) => {
  res.locals.currentUser = req.session && req.session.userId ? { id: req.session.userId, username: req.session.username } : null;
  res.locals.flashError = req.flash('error');
  res.locals.flashSuccess = req.flash('success');
  next();
});

app.use('/css', express.static(path.join(__dirname, 'public', 'css')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(authRoutes);
app.use(categoryRoutes);
app.use(articleRoutes);
app.use(csvRoutes);
app.use(apiRoutes);

app.get('/', requireAuth, (req, res) => {
  res.render('dashboard', { title: 'Dashboard' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Internal Server Error');
});

const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

server.on('error', (err) => {
  console.error('Server konnte nicht gestartet werden:', err && err.message ? err.message : err);
  process.exit(1);
});

