
# Linktree Pro (Express + SQLite Demo)

## Çalıştırma (lokal)
```bash
npm install
npm start
# http://localhost:3000
```

## Özellikler
- Kayıt / Giriş (bcrypt)
- Profil: isim, bio, tema rengi, avatar url
- Link ekle / sil / sırala (yukarı-aşağı)
- Genel profil: `/u/<kullanici>`
- Tıklama sayacı (linkler `/r/:id` ile yönlenir)

## Render.com'a deploy
- Yeni Web Service → GitHub repo bağla
- Build command: `npm install`
- Start command: `node server.js`
- Port: 3000 (Render otomatik algılar)
- Çevre değişkeni: `SESSION_SECRET` (güçlü bir değer)
