
import express from 'express';
import session from 'express-session';
import SQLiteStoreFactory from 'connect-sqlite3';
import bcrypt from 'bcryptjs';
import sqlite3 from 'sqlite3';
import path from 'path';
import methodOverride from 'method-override';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SQLiteStore = SQLiteStoreFactory(session);
const app = express();
const PORT = process.env.PORT || 3000;

// Views & static
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use('/public', express.static(path.join(__dirname, 'public')));

// Body parsers
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride('_method'));

// Sessions
app.use(session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: __dirname }),
  secret: process.env.SESSION_SECRET || 'dev_secret_change_me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

// DB init
const db = new sqlite3.Database(path.join(__dirname, 'data.sqlite'));
db.serialize(()=>{
  db.run(`CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    bio TEXT,
    theme_color TEXT DEFAULT '#6d7cff',
    avatar_url TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS links(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);
});

// Helpers
function requireAuth(req, res, next){
  if(!req.session.user) return res.redirect('/login');
  next();
}

function normalizeUsername(u){
  return (u||'').trim().toLowerCase();
}

// Routes
app.get('/', (req,res)=>{
  if(req.session.user) return res.redirect('/dashboard');
  res.render('auth/landing', { user: req.session.user });
});

app.get('/register', (req,res)=>{
  if(req.session.user) return res.redirect('/dashboard');
  res.render('auth/register', { error: null });
});

app.post('/register', (req,res)=>{
  const { username, email, password } = req.body;
  const u = normalizeUsername(username);
  if(!/^[a-z0-9_.-]{3,24}$/.test(u)) {
    return res.render('auth/register', { error: 'Kullanıcı adı 3-24 karakter, a-z 0-9 . _ - olmalı.' });
  }
  const hash = bcrypt.hashSync(password, 10);
  db.run(`INSERT INTO users(username,email,password_hash,display_name,bio) VALUES(?,?,?,?,?)`,
    [u, email, hash, u, 'Bağlantılarım 👇'],
    function(err){
      if(err){
        let msg = 'Kayıt hatası.';
        if((err.message||'').includes('UNIQUE constraint failed: users.username')) msg = 'Kullanıcı adı alınmış.';
        if((err.message||'').includes('UNIQUE constraint failed: users.email')) msg = 'E-posta zaten kayıtlı.';
        return res.render('auth/register', { error: msg });
      }
      req.session.user = { id: this.lastID, username: u };
      res.redirect('/dashboard');
    });
});

app.get('/login', (req,res)=>{
  if(req.session.user) return res.redirect('/dashboard');
  res.render('auth/login', { error: null });
});

app.post('/login', (req,res)=>{
  const { username, password } = req.body;
  const u = normalizeUsername(username);
  db.get(`SELECT * FROM users WHERE username=?`, [u], (err,row)=>{
    if(err || !row) return res.render('auth/login', { error: 'Kullanıcı bulunamadı.' });
    if(!bcrypt.compareSync(password, row.password_hash)){
      return res.render('auth/login', { error: 'Şifre hatalı.' });
    }
    req.session.user = { id: row.id, username: row.username };
    res.redirect('/dashboard');
  });
});

app.post('/logout', (req,res)=>{
  req.session.destroy(()=> res.redirect('/'));
});

app.get('/dashboard', requireAuth, (req,res)=>{
  const uid = req.session.user.id;
  db.all(`SELECT * FROM links WHERE user_id=? ORDER BY sort_order ASC, id ASC`, [uid], (e,links)=>{
    db.get(`SELECT * FROM users WHERE id=?`, [uid], (e2, user)=>{
      res.render('dashboard', { links: links||[], profile: user });
    });
  });
});

app.post('/profile', requireAuth, (req,res)=>{
  const uid = req.session.user.id;
  const { display_name, bio, theme_color, avatar_url } = req.body;
  db.run(`UPDATE users SET display_name=?, bio=?, theme_color=?, avatar_url=? WHERE id=?`,
    [display_name, bio, theme_color || '#6d7cff', avatar_url, uid],
    ()=> res.redirect('/dashboard'));
});

app.post('/links', requireAuth, (req,res)=>{
  const uid = req.session.user.id;
  const { title, url } = req.body;
  db.get(`SELECT COALESCE(MAX(sort_order), -1) as maxo FROM links WHERE user_id=?`, [uid], (e,row)=>{
    const nextOrder = (row?.maxo ?? -1) + 1;
    db.run(`INSERT INTO links(user_id,title,url,sort_order) VALUES(?,?,?,?)`, [uid,title,url,nextOrder], ()=> res.redirect('/dashboard'));
  });
});

app.post('/links/:id/delete', requireAuth, (req,res)=>{
  const { id } = req.params;
  const uid = req.session.user.id;
  db.run(`DELETE FROM links WHERE id=? AND user_id=?`, [id,uid], ()=> res.redirect('/dashboard'));
});

app.post('/links/:id/up', requireAuth, (req,res)=>{
  const { id } = req.params;
  const uid = req.session.user.id;
  db.get(`SELECT * FROM links WHERE id=? AND user_id=?`, [id,uid], (e,row)=>{
    if(!row) return res.redirect('/dashboard');
    db.get(`SELECT * FROM links WHERE user_id=? AND sort_order < ? ORDER BY sort_order DESC LIMIT 1`, [uid, row.sort_order], (e2,above)=>{
      if(!above) return res.redirect('/dashboard');
      db.run(`UPDATE links SET sort_order=? WHERE id=?`, [above.sort_order, row.id], ()=>{
        db.run(`UPDATE links SET sort_order=? WHERE id=?`, [row.sort_order, above.id], ()=> res.redirect('/dashboard'));
      });
    });
  });
});

app.post('/links/:id/down', requireAuth, (req,res)=>{
  const { id } = req.params;
  const uid = req.session.user.id;
  db.get(`SELECT * FROM links WHERE id=? AND user_id=?`, [id,uid], (e,row)=>{
    if(!row) return res.redirect('/dashboard');
    db.get(`SELECT * FROM links WHERE user_id=? AND sort_order > ? ORDER BY sort_order ASC LIMIT 1`, [uid, row.sort_order], (e2,below)=>{
      if(!below) return res.redirect('/dashboard');
      db.run(`UPDATE links SET sort_order=? WHERE id=?`, [below.sort_order, row.id], ()=>{
        db.run(`UPDATE links SET sort_order=? WHERE id=?`, [row.sort_order, below.id], ()=> res.redirect('/dashboard'));
      });
    });
  });
});

// Redirect route for counting clicks
app.get('/r/:id', (req,res)=>{
  const { id } = req.params;
  db.get(`SELECT * FROM links WHERE id=?`, [id], (e,row)=>{
    if(!row) return res.status(404).send('Link yok');
    db.run(`UPDATE links SET clicks = clicks + 1 WHERE id=?`, [id], ()=>{
      res.redirect(row.url);
    });
  });
});

// Public profile
app.get('/u/:username', (req,res)=>{
  const u = normalizeUsername(req.params.username);
  db.get(`SELECT * FROM users WHERE username=?`, [u], (e,user)=>{
    if(!user) return res.status(404).send('Kullanıcı bulunamadı');
    db.all(`SELECT * FROM links WHERE user_id=? ORDER BY sort_order ASC, id ASC`, [user.id], (e2,links)=>{
      res.render('public', { profile: user, links: links||[] });
    });
  });
});

app.listen(PORT, ()=>{
  console.log(`Server running on http://localhost:${PORT}`);
});
