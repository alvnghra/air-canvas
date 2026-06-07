/* ============================================
   AIR CANVAS — APP LOGIC
   Hand tracking drawing app dengan MediaPipe

   Tangan KANAN  -> menggambar / menghapus (gesture jari)
   Tangan KIRI   -> pinch untuk atur ukuran brush
   ============================================ */

// ===== ELEMEN DOM =====
const video          = document.getElementById('video');
const cameraCanvas   = document.getElementById('cameraCanvas');
const drawCanvas     = document.getElementById('drawCanvas');
const cursor         = document.getElementById('cursor');
const startScreen    = document.getElementById('startScreen');
const loadingScreen  = document.getElementById('loadingScreen');
const toolbarWrapper = document.getElementById('toolbarWrapper');
const statusBar      = document.getElementById('statusBar');
const actionBar      = document.getElementById('actionBar');
const gestureHint    = document.getElementById('gestureHint');
const statusDot      = document.getElementById('statusDot');
const statusText     = document.getElementById('statusText');
const sizeSlider     = document.getElementById('sizeSlider');
const sizeLabel      = document.getElementById('sizeLabel');

const camCtx  = cameraCanvas.getContext('2d');
const drawCtx = drawCanvas.getContext('2d');

// ===== STATE =====
const state = {
  color: '#ff00ff',
  size: 6,
  isEraser: false,
  prevX: null,
  prevY: null,
  smoothX: null,
  smoothY: null,
  mode: 'pause',            // 'draw' | 'erase' | 'pause'
  pinching: false,          // apakah tangan kiri sedang pinch
  pinchSmoothSize: 6,       // ukuran brush hasil pinch (di-smooth)
};

// ===== KONSTANTA =====
const BRUSH_MIN = 2;
const BRUSH_MAX = 40;

// Pinch: jarak jempol-telunjuk (dinormalisasi panjang telapak).
// Jarak ini dipetakan LANGSUNG ke ukuran brush — tanpa delta, tanpa toggle.
const PINCH_DIST_MIN = 0.10;   // jari rapat  -> brush minimum
const PINCH_DIST_MAX = 0.85;   // jari terbuka lebar -> brush maksimum
// Pinch dianggap "aktif mengatur" jika jempol & telunjuk cukup dekat/relevan.
// Karena mapping langsung, kita anggap tangan kiri SELALU mengatur brush.

// ===== STABILIZER GESTURE =====
const gestureBuffer = [];
const BUFFER_SIZE = 3;

function stabilizeMode(rawMode) {
  gestureBuffer.push(rawMode);
  if (gestureBuffer.length > BUFFER_SIZE) gestureBuffer.shift();
  if (gestureBuffer.length === BUFFER_SIZE &&
      gestureBuffer.every(m => m === rawMode)) {
    return rawMode;
  }
  return state.mode;
}

// ===== UNDO HISTORY =====
const history = [];
const MAX_HISTORY = 20;

// ===== RESIZE CANVAS =====
function resizeCanvases() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  let saved = null;
  if (drawCanvas.width > 0) {
    saved = drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  }
  [cameraCanvas, drawCanvas].forEach(c => { c.width = w; c.height = h; });
  if (saved) drawCtx.putImageData(saved, 0, 0);
}
resizeCanvases();
window.addEventListener('resize', resizeCanvases);

// ===== CONTROL: WARNA =====
document.querySelectorAll('.color-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.color = btn.dataset.color;
    setTool(false);
    cursor.style.borderColor = state.color;
  });
});

// ===== CONTROL: TOOL =====
function setTool(eraser) {
  state.isEraser = eraser;
  document.getElementById('brushBtn').classList.toggle('active', !eraser);
  document.getElementById('eraserBtn').classList.toggle('active', eraser);
}
document.getElementById('brushBtn').addEventListener('click', () => setTool(false));
document.getElementById('eraserBtn').addEventListener('click', () => setTool(true));

// ===== CONTROL: UKURAN BRUSH (slider manual) =====
sizeSlider.addEventListener('input', e => {
  setBrushSize(parseInt(e.target.value));
  state.pinchSmoothSize = state.size;   // sinkronkan dengan pinch
});

// Satu-satunya tempat mengubah ukuran brush + UI-nya
function setBrushSize(size) {
  const s = Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(size)));
  state.size = s;
  sizeSlider.value = s;
  sizeLabel.textContent = s;
  updateCursorSize();
}

function updateCursorSize() {
  const d = state.size * 2 + 4;
  cursor.style.width = d + 'px';
  cursor.style.height = d + 'px';
}

// ===== CONTROL: AKSI =====
document.getElementById('clearBtn').addEventListener('click', () => {
  pushHistory();
  drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
});
document.getElementById('undoBtn').addEventListener('click', undo);
document.getElementById('saveBtn').addEventListener('click', saveImage);

// ===== UNDO SYSTEM =====
function pushHistory() {
  if (history.length >= MAX_HISTORY) history.shift();
  history.push(drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
}
function undo() {
  if (history.length === 0) return;
  drawCtx.putImageData(history.pop(), 0, 0);
}

// ===== SIMPAN GAMBAR =====
function saveImage() {
  const merged = document.createElement('canvas');
  merged.width = drawCanvas.width;
  merged.height = drawCanvas.height;
  const mctx = merged.getContext('2d');
  mctx.drawImage(cameraCanvas, 0, 0);
  mctx.drawImage(drawCanvas, 0, 0);
  const link = document.createElement('a');
  link.download = `air-canvas-${Date.now()}.png`;
  link.href = merged.toDataURL('image/png');
  link.click();
}

// ===== UTIL: JARAK ANTAR LANDMARK =====
function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ===== SMOOTHING (exponential moving average) =====
function smooth(current, prev, factor = 0.65) {
  if (prev === null || prev === undefined) return current;
  return prev + (current - prev) * factor;
}

// ===== DETEKSI JARI =====
// Jari terangkat jika ujungnya jauh lebih jauh dari wrist
// dibanding sendi tengahnya. Akurat walau tangan miring.
function isExtended(tip, pip, wrist, scale) {
  const tipDist = dist(tip, wrist) / scale;
  const pipDist = dist(pip, wrist) / scale;
  return tipDist > pipDist + 0.12;
}

function getFingerStates(lm) {
  const wrist = lm[0];
  const scale = dist(wrist, lm[9]) || 0.0001;
  return {
    index:  isExtended(lm[8],  lm[6],  wrist, scale),
    middle: isExtended(lm[12], lm[10], wrist, scale),
    ring:   isExtended(lm[16], lm[14], wrist, scale),
    pinky:  isExtended(lm[20], lm[18], wrist, scale),
  };
}

// ===== TENTUKAN MODE DARI JARI (tangan kanan) =====
function detectMode(lm) {
  const f = getFingerStates(lm);
  // ERASE: telunjuk + tengah (peace sign)
  if (f.index && f.middle && !f.ring && !f.pinky) return 'erase';
  // DRAW: hanya telunjuk
  if (f.index && !f.middle && !f.ring && !f.pinky) return 'draw';
  // PAUSE: kepalan / telapak terbuka / lainnya
  return 'pause';
}

// ===== PINCH -> UKURAN BRUSH (tangan kiri) =====
// Mapping LANGSUNG: jarak jempol-telunjuk dipetakan ke ukuran brush.
// Tidak ada toggle aktif/nonaktif — selama tangan kiri ada, brush mengikuti.
function getPinchDist(lm) {
  const scale = dist(lm[0], lm[9]) || 0.0001;
  return dist(lm[4], lm[8]) / scale;
}

function handlePinch(lm) {
  const d = getPinchDist(lm);

  // Petakan jarak [MIN..MAX] -> ukuran brush [BRUSH_MIN..BRUSH_MAX]
  let t = (d - PINCH_DIST_MIN) / (PINCH_DIST_MAX - PINCH_DIST_MIN);
  t = Math.min(1, Math.max(0, t));               // clamp 0..1
  const targetSize = BRUSH_MIN + t * (BRUSH_MAX - BRUSH_MIN);

  // Smooth supaya perubahan halus, tidak loncat
  state.pinchSmoothSize = smooth(targetSize, state.pinchSmoothSize, 0.4);
  setBrushSize(state.pinchSmoothSize);

  state.pinching = true;
  statusDot.classList.add('pinch');
}

function stopPinch() {
  state.pinching = false;
  statusDot.classList.remove('pinch');
}

// ===== VISUAL FEEDBACK PINCH =====
function drawPinchIndicator(lm) {
  const w = camCtx.canvas.width;
  const h = camCtx.canvas.height;
  const tx = (1 - lm[4].x) * w;   // ujung jempol
  const ty = lm[4].y * h;
  const ix = (1 - lm[8].x) * w;   // ujung telunjuk
  const iy = lm[8].y * h;

  camCtx.save();

  // Garis penghubung jempol - telunjuk
  camCtx.beginPath();
  camCtx.moveTo(tx, ty);
  camCtx.lineTo(ix, iy);
  camCtx.strokeStyle = 'rgba(251,191,36,0.9)';
  camCtx.lineWidth = 3;
  camCtx.stroke();

  // Titik di kedua ujung jari
  [[tx, ty], [ix, iy]].forEach(([px, py]) => {
    camCtx.beginPath();
    camCtx.arc(px, py, 9, 0, Math.PI * 2);
    camCtx.fillStyle = 'rgba(251,191,36,0.9)';
    camCtx.fill();
  });

  // Lingkaran preview ukuran brush di titik tengah
  const mx = (tx + ix) / 2;
  const my = (ty + iy) / 2;
  camCtx.beginPath();
  camCtx.arc(mx, my, state.size, 0, Math.PI * 2);
  camCtx.strokeStyle = 'rgba(251,191,36,0.95)';
  camCtx.lineWidth = 2;
  camCtx.stroke();

  // Label angka ukuran brush
  camCtx.font = 'bold 15px sans-serif';
  camCtx.fillStyle = '#fbbf24';
  camCtx.textAlign = 'center';
  camCtx.fillText(state.size + ' px', mx, my - state.size - 10);

  camCtx.restore();
}

// ===== MENGGAMBAR GARIS =====
function drawLine(x, y) {
  if (state.prevX === null || state.prevY === null) return;
  drawCtx.beginPath();
  drawCtx.moveTo(state.prevX, state.prevY);
  drawCtx.lineTo(x, y);
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
  if (state.isEraser) {
    drawCtx.globalCompositeOperation = 'destination-out';
    drawCtx.strokeStyle = 'rgba(0,0,0,1)';
    drawCtx.lineWidth = state.size * 4;
  } else {
    drawCtx.globalCompositeOperation = 'source-over';
    drawCtx.strokeStyle = state.color;
    drawCtx.lineWidth = state.size;
  }
  drawCtx.stroke();
}

// ===== RESET TRACKING =====
function resetTracking(message) {
  statusText.textContent = message;
  statusDot.classList.remove('active', 'pinch');
  cursor.style.display = 'none';
  state.prevX = null;
  state.prevY = null;
  state.smoothX = null;
  state.smoothY = null;
  state.mode = 'pause';
  gestureBuffer.length = 0;
  stopPinch();
}

// ===== CALLBACK HASIL MEDIAPIPE =====
function onResults(results) {
  // Gambar frame kamera (di-mirror seperti cermin)
  camCtx.save();
  camCtx.scale(-1, 1);
  camCtx.drawImage(results.image, -cameraCanvas.width, 0,
                   cameraCanvas.width, cameraCanvas.height);
  camCtx.restore();

  const hands      = results.multiHandLandmarks || [];
  const handedness = results.multiHandedness     || [];

  if (hands.length === 0) {
    resetTracking('Tidak ada tangan terdeteksi');
    return;
  }

  statusDot.classList.add('active');

  // ===== PISAHKAN TANGAN KANAN & KIRI PENGGUNA =====
  // MediaPipe melabel dari perspektif kamera. Frame kita di-mirror,
  // jadi label MediaPipe terbalik dari yang di-harapkan:
  //   label 'Left'  dari MediaPipe = tangan KIRI  pengguna -> MENGGAMBAR
  //   label 'Right' dari MediaPipe = tangan KANAN pengguna -> PINCH brush
  let drawHand  = null;   // tangan kiri  pengguna = menggambar
  let pinchHand = null;   // tangan kanan pengguna = pinch

  for (let i = 0; i < hands.length; i++) {
    const label = handedness[i]?.classification?.[0]?.label;
    if (label === 'Left')      drawHand  = hands[i];   // tangan kiri pengguna = menggambar
    else if (label === 'Right') pinchHand = hands[i];  // tangan kanan pengguna = pinch
  }

  // Fallback kalau label tidak terbaca: tangan pertama untuk menggambar
  if (!drawHand && !pinchHand && hands.length >= 1) {
    drawHand = hands[0];
    if (hands.length >= 2) pinchHand = hands[1];
  }

  // ===== TANGAN KIRI: PINCH ATUR BRUSH =====
  if (pinchHand) {
    handlePinch(pinchHand);
    drawPinchIndicator(pinchHand);
  } else {
    stopPinch();
  }

  // ===== TANGAN KANAN: MENGGAMBAR =====
  if (!drawHand) {
    statusText.textContent = state.pinching
      ? '🤏 Atur brush: ' + state.size + ' px'
      : '✋ Angkat tangan kanan untuk menggambar';
    cursor.style.display = 'none';
    state.prevX = null;
    state.prevY = null;
    return;
  }

  const lm = drawHand;
  const rawX = (1 - lm[8].x) * drawCanvas.width;
  const rawY = lm[8].y * drawCanvas.height;
  state.smoothX = smooth(rawX, state.smoothX);
  state.smoothY = smooth(rawY, state.smoothY);
  const x = state.smoothX;
  const y = state.smoothY;

  cursor.style.display = 'block';
  cursor.style.left = x + 'px';
  cursor.style.top  = y + 'px';

  // Deteksi & stabilkan mode
  const mode = stabilizeMode(detectMode(lm));
  if (mode !== state.mode) {
    state.prevX = null;
    state.prevY = null;
    state.mode = mode;
  }

  const pinchInfo = state.pinching ? ' · 🤏 ' + state.size + ' px' : '';

  if (mode === 'draw') {
    setTool(false);
    statusText.textContent = '☝️ Menggambar' + pinchInfo;
    cursor.style.borderColor = state.color;
    if (state.prevX === null) pushHistory();
    drawLine(x, y);
    state.prevX = x;
    state.prevY = y;

  } else if (mode === 'erase') {
    setTool(true);
    statusText.textContent = '✌️ Menghapus' + pinchInfo;
    cursor.style.borderColor = '#ff5555';
    drawLine(x, y);
    state.prevX = x;
    state.prevY = y;

  } else {
    statusText.textContent = '✊ Jeda' + pinchInfo;
    cursor.style.borderColor = '#888888';
    state.prevX = null;
    state.prevY = null;
  }
}

// ===== INISIALISASI KAMERA + MEDIAPIPE =====
document.getElementById('startBtn').addEventListener('click', initApp);

async function initApp() {
  startScreen.classList.add('hidden');
  loadingScreen.classList.remove('hidden');

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720, facingMode: 'user' }
    });
    video.srcObject = stream;
    video.style.display = 'block';

    const hands = new Hands({
      locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
    });
    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    hands.onResults(onResults);

    const camera = new Camera(video, {
      onFrame: async () => { await hands.send({ image: video }); },
      width: 1280,
      height: 720,
    });
    await camera.start();

    loadingScreen.classList.add('hidden');
    toolbarWrapper.classList.remove('hidden');
    statusBar.classList.remove('hidden');
    actionBar.classList.remove('hidden');
    gestureHint.classList.remove('hidden');

    cursor.style.borderColor = state.color;
    updateCursorSize();
    statusText.textContent = 'Kamera aktif';

    setTimeout(() => { gestureHint.style.opacity = '0'; }, 6000);

  } catch (err) {
    loadingScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    startScreen.querySelector('p').textContent =
      'Gagal mengakses kamera: ' + err.message + '. Pastikan kamera tidak dipakai aplikasi lain.';
  }
}

// ===== TOOLBAR TOGGLE =====
const toolbarToggle = document.getElementById('toolbarToggle');
let toolbarVisible = true;
function toggleToolbar() {
  toolbarVisible = !toolbarVisible;
  toolbarWrapper.classList.toggle('collapsed', !toolbarVisible);
}
toolbarToggle.addEventListener('click', toggleToolbar);

// ===== KEYBOARD SHORTCUT =====
document.addEventListener('keydown', e => {
  if (e.key === 'c') document.getElementById('clearBtn').click();
  if (e.key === 'z') undo();
  if (e.key === 's') saveImage();
  if (e.key === 'e') setTool(!state.isEraser);
  if (e.key === 't') toggleToolbar();
});
