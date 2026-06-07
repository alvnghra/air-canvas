# 🎨 Air Canvas — Web Edition

Aplikasi menggambar di udara menggunakan **gerakan tangan** lewat webcam, dengan
landing page elegan sebagai pintu masuk. Dibangun dengan MediaPipe Hands + HTML5 Canvas.

## 🚪 Alur Aplikasi

1. **index.html** — Landing page ("Lukis di Udara"). Klik **Let's Explore**.
2. **canvas.html** — Aplikasi Air Canvas. Klik **Mulai Kamera** untuk menggambar.

## 📁 Struktur File

```
air-canvas/
├── index.html        # Landing page (pintu masuk)
├── canvas.html       # Aplikasi Air Canvas
├── css/
│   └── style.css     # Styling aplikasi
├── js/
│   └── app.js        # Logika hand tracking & drawing
└── README.md
```

## 🚀 Cara Menjalankan

Butuh akses kamera, jadi **tidak bisa** dibuka langsung lewat `file://`.
Harus lewat server lokal + koneksi internet (MediaPipe & font dari CDN).

### Opsi 1 — Python
```bash
cd air-canvas
python -m http.server 8000
```
Buka **http://localhost:8000** (otomatis membuka landing page).

### Opsi 2 — VS Code Live Server
Klik kanan `index.html` → **Open with Live Server**.

### Opsi 3 — Node.js
```bash
npx serve air-canvas
```

## ✨ Fitur

- Landing page interaktif dengan jejak "tinta di udara" mengikuti kursor
- Hand tracking real-time (21 landmark)
- Gestur: ☝️ gambar · ✌️ hapus · ✊ jeda · 🤏 ukuran brush
- 6 warna + eraser, slider ukuran (2–40px), undo (20 langkah), simpan PNG
- Shortcut keyboard: `C` clear, `Z` undo, `S` save, `E` eraser, `T` toolbar

## 🌐 Deploy Online

100% statis — bisa di-deploy gratis (otomatis HTTPS) ke Vercel, Netlify, atau GitHub Pages.

## 🛠️ Teknologi

- MediaPipe Hands — deteksi landmark tangan
- HTML5 Canvas API — rendering
- Vanilla JavaScript — tanpa framework
