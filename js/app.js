/* ============ PixelSnap — 100% client-side image toolkit ============ */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /* ---------- helpers ---------- */
  function fmtBytes(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1024 / 1024).toFixed(2).replace(/\.?0+$/, '') + ' MB';
  }
  function deltaPct(orig, out) {
    if (!orig) return 0;
    return Math.round((out - orig) / orig * 100);
  }
  function pctLabel(p) {
    if (p === 0) return '0%';
    return (p > 0 ? '+' : '') + p + '%';
  }
  function pctClass(p) {
    if (p <= -1) return 'down';
    if (p >= 1) return 'up';
    return 'same';
  }
  const MIME_EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
  const baseName = (name) => String(name || 'image').replace(/\.[^.]+$/, '') || 'image';

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((b) => resolve(b), type, type === 'image/png' ? undefined : quality);
    });
  }

  function drawToCanvas(img, w, h, type) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지를 불러올 수 없습니다')); };
      img.src = url;
    });
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  let toastTimer = 0;
  const toastEl = $('#toast');
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), 2400);
  }

  function wireDrop(zone, onFiles) {
    ['dragenter', 'dragover'].forEach((ev) =>
      zone.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.add('is-drag'); })
    );
    ['dragleave', 'dragend'].forEach((ev) =>
      zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('is-drag'); })
    );
    zone.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      zone.classList.remove('is-drag');
      const files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
      if (files.length) onFiles(files);
    });
  }
  // prevent browser from navigating when an image is dropped outside a dropzone
  ['dragover', 'drop'].forEach((ev) =>
    window.addEventListener(ev, (e) => { if (!e.target.closest || !e.target.closest('.dropzone')) e.preventDefault(); })
  );

  function wireSeg(root, onChange) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.classList.contains('is-active')) return;
      $$('.seg-btn', root).forEach((b) => b.classList.toggle('is-active', b === btn));
      onChange(btn.dataset.value);
    });
  }
  const segValue = (root) => { const b = $('.seg-btn.is-active', root); return b ? b.dataset.value : ''; };

  /* ================================================================
     TABS
  ================================================================ */
  const tabs = $$('.tab');
  const panels = { compress: $('#panel-compress'), crop: $('#panel-crop'), exif: $('#panel-exif') };
  function activateTab(name) {
    if (!panels[name]) name = 'compress';
    tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Object.keys(panels).forEach((k) => {
      const on = k === name;
      panels[k].classList.toggle('is-active', on);
      panels[k].hidden = !on;
    });
    if (name === 'crop' && cropState.img) renderCrop();
    if (name === 'crop' || name === 'compress') {
      try { history.replaceState(null, '', name === 'compress' ? location.pathname + location.search : '#' + name); } catch (_) {}
    } else if (name === 'exif') {
      try { history.replaceState(null, '', '#exif'); } catch (_) {}
    }
  }
  tabs.forEach((t) => t.addEventListener('click', () => activateTab(t.dataset.tab)));
  if (location.hash === '#crop' || location.hash === '#exif') activateTab(location.hash.slice(1));

  /* ================================================================
     1. COMPRESS & CONVERT
  ================================================================ */
  let uid = 0;
  const C = {
    items: [],
    gen: 0,
    debounce: 0,
    format: 'image/webp',
    quality: 82,
    maxW: 0,
    maxH: 0,
    lock: true,
  };

  const compDrop = $('#compressDrop');
  const compInput = $('#compressInput');
  const compItemsEl = $('#compItems');
  const compSummary = $('#compSummary');
  const compSummaryText = $('#compSummaryText');
  const compQuality = $('#compQuality');
  const compQualityVal = $('#compQualityVal');
  const compQualityHint = $('#compQualityHint');
  const compMaxW = $('#compMaxW');
  const compMaxH = $('#compMaxH');
  const compLock = $('#compLock');
  const compFormat = $('#compFormat');

  wireDrop(compDrop, (files) => addCompressFiles(files));
  compInput.addEventListener('change', () => {
    if (compInput.files && compInput.files.length) addCompressFiles(Array.from(compInput.files));
    compInput.value = '';
  });

  wireSeg(compFormat, (v) => {
    C.format = v;
    compQuality.disabled = v === 'image/png';
    compQualityHint.hidden = v !== 'image/png';
    scheduleCompress();
  });

  compQuality.addEventListener('input', () => {
    C.quality = Number(compQuality.value);
    compQualityVal.textContent = C.quality + '%';
    scheduleCompress();
  });
  function readResize() {
    C.maxW = Math.max(0, Math.min(20000, parseInt(compMaxW.value, 10) || 0));
    C.maxH = Math.max(0, Math.min(20000, parseInt(compMaxH.value, 10) || 0));
    C.lock = compLock.checked;
  }
  [compMaxW, compMaxH].forEach((inp) => inp.addEventListener('input', () => { readResize(); scheduleCompress(); }));
  compLock.addEventListener('change', () => { readResize(); scheduleCompress(); });

  function addCompressFiles(fileList) {
    const files = fileList.filter((f) => (f.type && f.type.startsWith('image/')) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));
    if (!files.length) { toast('이미지 파일만 추가할 수 있어요'); return; }
    files.forEach((f) => {
      const item = {
        id: ++uid, file: f, name: f.name, origSize: f.size,
        status: 'loading', img: null, srcUrl: '', outBlob: null, outUrl: '', outW: 0, outH: 0, error: '',
      };
      C.items.push(item);
      loadImageFile(f).then(({ img, url }) => {
        item.img = img; item.srcUrl = url; item.w = img.naturalWidth; item.h = img.naturalHeight;
        item.status = 'pending';
        renderCompress();
        scheduleCompress(0);
      }).catch((err) => {
        item.status = 'error'; item.error = err.message; renderCompress();
      });
    });
    renderCompress();
  }

  function scheduleCompress(delay = 180) {
    clearTimeout(C.debounce);
    C.debounce = setTimeout(processCompress, delay);
  }

  function targetDims(w, h) {
    let tw = w, th = h;
    if (C.lock) {
      const sw = C.maxW > 0 ? C.maxW / w : Infinity;
      const sh = C.maxH > 0 ? C.maxH / h : Infinity;
      const s = Math.min(1, sw, sh);
      tw = Math.max(1, Math.round(w * s));
      th = Math.max(1, Math.round(h * s));
    } else {
      if (C.maxW > 0) tw = Math.max(1, Math.min(w, C.maxW));
      if (C.maxH > 0) th = Math.max(1, Math.min(h, C.maxH));
    }
    return [tw, th];
  }

  async function processCompress() {
    const gen = ++C.gen;
    const type = C.format;
    const q = C.quality / 100;
    const pending = C.items.filter((it) => it.img && it.status !== 'error');
    pending.forEach((it) => { if (it.status !== 'processing') it.status = 'processing'; });
    renderCompress();
    for (const it of pending) {
      if (gen !== C.gen) return;
      const [tw, th] = targetDims(it.w, it.h);
      try {
        const cvs = drawToCanvas(it.img, tw, th, type);
        const blob = await canvasToBlob(cvs, type, q);
        if (gen !== C.gen) return;
        if (!blob) throw new Error('변환 실패');
        if (it.outUrl) URL.revokeObjectURL(it.outUrl);
        it.outBlob = blob;
        it.outUrl = URL.createObjectURL(blob);
        it.outW = tw; it.outH = th;
        it.outType = blob.type || type;
        it.status = 'done';
      } catch (err) {
        it.status = 'error';
        it.error = (err && err.message) || '변환 실패';
      }
      renderCompress();
    }
    renderCompress();
  }

  function renderCompress() {
    const items = C.items;
    compItemsEl.innerHTML = '';
    if (!items.length) { compSummary.hidden = true; return; }

    let totalOrig = 0, totalOut = 0, doneCount = 0, busy = false;
    items.forEach((it) => {
      totalOrig += it.origSize || 0;
      if (it.status === 'done' && it.outBlob) { totalOut += it.outBlob.size; doneCount++; }
      if (it.status === 'loading' || it.status === 'processing' || it.status === 'pending') busy = true;

      const li = document.createElement('li');
      li.className = 'item';
      li.dataset.id = it.id;

      const img = document.createElement('img');
      img.className = 'thumb';
      img.alt = '';
      img.decoding = 'async';
      if (it.outUrl || it.srcUrl) img.src = it.outUrl || it.srcUrl;

      const info = document.createElement('div');
      info.className = 'item-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'item-name';
      nameEl.textContent = it.name;
      nameEl.title = it.name;
      info.appendChild(nameEl);

      const dimsEl = document.createElement('div');
      dimsEl.className = 'item-dims';
      if (it.img) {
        dimsEl.textContent = (it.status === 'done' ? `${it.w}×${it.h} → ${it.outW}×${it.outH} px` : `${it.w}×${it.h} px`);
      } else {
        dimsEl.textContent = it.status === 'error' ? '불러오기 실패' : '불러오는 중…';
      }
      info.appendChild(dimsEl);

      if (it.status === 'error') {
        const msg = document.createElement('div');
        msg.className = 'status-msg err';
        msg.textContent = it.error || '오류';
        info.appendChild(msg);
      } else {
        const line = document.createElement('div');
        line.className = 'size-line';
        const orig = document.createElement('span');
        orig.className = 'size-orig';
        orig.textContent = '원본 ' + fmtBytes(it.origSize);
        const arrow = document.createElement('span');
        arrow.className = 'size-arrow'; arrow.textContent = '→';
        const out = document.createElement('span');
        out.className = 'size-out' + (it.status === 'done' ? '' : ' stale');
        out.textContent = it.status === 'done' && it.outBlob ? '변환 ' + fmtBytes(it.outBlob.size) : '변환 중…';
        line.append(orig, arrow, out);
        if (it.status === 'done' && it.outBlob) {
          const p = deltaPct(it.origSize, it.outBlob.size);
          const d = document.createElement('span');
          d.className = 'delta ' + pctClass(p);
          d.textContent = pctLabel(p);
          line.appendChild(d);
        }
        info.appendChild(line);
      }

      const actions = document.createElement('div');
      actions.className = 'item-actions';
      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'btn btn-primary btn-sm item-save';
      dl.textContent = '저장';
      dl.disabled = it.status !== 'done' || !it.outBlob;
      dl.addEventListener('click', () => {
        if (!it.outBlob) return;
        const ext = MIME_EXT[it.outType || C.format] || 'img';
        saveBlob(it.outBlob, `${baseName(it.name)}-pixelsnap.${ext}`);
      });
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'icon-btn item-remove';
      rm.setAttribute('aria-label', it.name + ' 제거');
      rm.title = '제거';
      rm.textContent = '×';
      rm.addEventListener('click', () => removeCompressItem(it.id));
      actions.append(dl, rm);

      li.append(img, info, actions);
      compItemsEl.appendChild(li);
    });

    compSummary.hidden = false;
    const allDone = doneCount === items.length && items.length > 0;
    const p = allDone ? deltaPct(totalOrig, totalOut) : 0;
    let html = '';
    if (allDone) {
      html = `<b>${items.length}장</b> 준비됨 · 원본 ${fmtBytes(totalOrig)} → 결과 ${fmtBytes(totalOut)} <span class="${pctClass(p)}">${pctLabel(p)}</span>`;
    } else {
      html = `<b>${items.length}장</b> · ${busy ? '변환 중…' : doneCount + '장 완료'}`;
    }
    compSummaryText.innerHTML = html;
    $('#compSaveAll').disabled = doneCount === 0 || busy;
  }

  function removeCompressItem(id) {
    const idx = C.items.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const it = C.items[idx];
    if (it.outUrl) URL.revokeObjectURL(it.outUrl);
    if (it.srcUrl) URL.revokeObjectURL(it.srcUrl);
    C.items.splice(idx, 1);
    renderCompress();
  }

  $('#compClear').addEventListener('click', () => {
    C.gen++;
    C.items.forEach((it) => {
      if (it.outUrl) URL.revokeObjectURL(it.outUrl);
      if (it.srcUrl) URL.revokeObjectURL(it.srcUrl);
    });
    C.items = [];
    renderCompress();
  });

  $('#compSaveAll').addEventListener('click', async () => {
    const ready = C.items.filter((it) => it.status === 'done' && it.outBlob);
    if (!ready.length) return;
    for (const it of ready) {
      const ext = MIME_EXT[it.outType || C.format] || 'img';
      saveBlob(it.outBlob, `${baseName(it.name)}-pixelsnap.${ext}`);
      await new Promise((r) => setTimeout(r, 260));
    }
    toast(ready.length + '장 저장을 시작했어요');
  });

  // initial state
  compQuality.disabled = false;

  /* ================================================================
     2. SOCIAL CROP
  ================================================================ */
  const PRESETS = [
    { key: '1:1', w: 1, h: 1, label: '인스타 피드' },
    { key: '4:5', w: 4, h: 5, label: '인스타 세로' },
    { key: '9:16', w: 9, h: 16, label: '릴스·쇼츠·스토리' },
    { key: '16:9', w: 16, h: 9, label: '유튜브 썸네일' },
    { key: '3:4', w: 3, h: 4, label: '네컷·룩북' },
  ];
  const cropState = { img: null, url: '', name: '', ratioKey: '1:1', zoom: 1, cx: 0.5, cy: 0.5, drag: null, dispScale: 1 };
  const cropPresetsEl = $('#cropPresets');
  const cropCanvas = $('#cropCanvas');
  const cropCtx = cropCanvas.getContext('2d');
  const cropX = $('#cropX'), cropY = $('#cropY'), cropZoom = $('#cropZoom');
  const cropXVal = $('#cropXVal'), cropYVal = $('#cropYVal'), cropZoomVal = $('#cropZoomVal');
  const cropInfo = $('#cropInfo');
  const cropOutSize = $('#cropOutSize');
  const cropFormat = $('#cropFormat');
  const cropLast = $('#cropLast');

  cropPresetsEl.innerHTML = PRESETS.map((p) =>
    `<button type="button" class="preset${p.key === '1:1' ? ' is-active' : ''}" data-key="${p.key}"><strong>${p.key}</strong><span>${p.label}</span></button>`
  ).join('');
  cropPresetsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.preset');
    if (!b) return;
    cropState.ratioKey = b.dataset.key;
    $$('.preset', cropPresetsEl).forEach((x) => x.classList.toggle('is-active', x === b));
    renderCrop();
  });

  const cropDrop = $('#cropDrop');
  const cropInput = $('#cropInput');
  wireDrop(cropDrop, (files) => loadCropFile(files[0]));
  cropInput.addEventListener('change', () => {
    if (cropInput.files && cropInput.files[0]) loadCropFile(cropInput.files[0]);
    cropInput.value = '';
  });

  function loadCropFile(file) {
    if (!file) return;
    if (!(file.type && file.type.startsWith('image/'))) { toast('이미지 파일만 열 수 있어요'); return; }
    loadImageFile(file).then(({ img, url }) => {
      if (cropState.url) URL.revokeObjectURL(cropState.url);
      cropState.img = img; cropState.url = url; cropState.name = file.name;
      cropState.zoom = 1; cropState.cx = 0.5; cropState.cy = 0.5;
      cropState.ratioKey = cropState.ratioKey || '1:1';
      $('#cropPickCard').hidden = true;
      $('#cropWorkspace').hidden = false;
      cropLast.hidden = true;
      cropZoom.value = '100';
      syncPresetUi();
      renderCrop();
    }).catch(() => toast('이미지를 불러올 수 없어요'));
  }
  function syncPresetUi() {
    $$('.preset', cropPresetsEl).forEach((x) => x.classList.toggle('is-active', x.dataset.key === cropState.ratioKey));
  }
  $('#cropChange').addEventListener('click', () => {
    $('#cropWorkspace').hidden = true;
    $('#cropPickCard').hidden = false;
  });

  function cropPreset() { return PRESETS.find((p) => p.key === cropState.ratioKey) || PRESETS[0]; }
  function cropGeom() {
    const c = cropState, p = cropPreset(), r = p.w / p.h;
    const W = c.img.naturalWidth, H = c.img.naturalHeight;
    let baseW, baseH;
    if (W / H > r) { baseH = H; baseW = H * r; } else { baseW = W; baseH = W / r; }
    const cw = baseW / c.zoom, ch = baseH / c.zoom;
    const minCx = cw / 2 / W, maxCx = 1 - cw / 2 / W;
    const minCy = ch / 2 / H, maxCy = 1 - ch / 2 / H;
    return { W, H, cw, ch, minCx, maxCx, minCy, maxCy };
  }
  function clampCrop() {
    const c = cropState, g = cropGeom();
    c.cx = g.maxCx <= g.minCx ? 0.5 : clamp(c.cx, g.minCx, g.maxCx);
    c.cy = g.maxCy <= g.minCy ? 0.5 : clamp(c.cy, g.minCy, g.maxCy);
    return g;
  }
  function getCropRect() {
    const g = clampCrop(), c = cropState;
    return { x: c.cx * g.W - g.cw / 2, y: c.cy * g.H - g.ch / 2, w: g.cw, h: g.ch };
  }

  function renderCrop() {
    const c = cropState;
    if (!c.img) return;
    const g = clampCrop(), rect = getCropRect();
    const W = g.W, H = g.H;
    const s = Math.min(1, 1200 / Math.max(W, H));
    c.dispScale = s;
    const dw = Math.max(1, Math.round(W * s)), dh = Math.max(1, Math.round(H * s));
    if (cropCanvas.width !== dw) cropCanvas.width = dw;
    if (cropCanvas.height !== dh) cropCanvas.height = dh;

    cropCtx.clearRect(0, 0, dw, dh);
    cropCtx.imageSmoothingEnabled = true;
    cropCtx.imageSmoothingQuality = 'high';
    cropCtx.drawImage(c.img, 0, 0, dw, dh);

    // crop rect in canvas pixels
    const rx = rect.x * s, ry = rect.y * s, rw = rect.w * s, rh = rect.h * s;

    // dim outside
    cropCtx.fillStyle = 'rgba(5, 5, 12, 0.64)';
    cropCtx.fillRect(0, 0, dw, Math.max(0, ry));
    cropCtx.fillRect(0, Math.min(dh, ry + rh), dw, Math.max(0, dh - (ry + rh)));
    cropCtx.fillRect(0, Math.max(0, ry), Math.max(0, rx), Math.min(rh, dh - Math.max(0, ry)));
    cropCtx.fillRect(Math.min(dw, rx + rw), Math.max(0, ry), Math.max(0, dw - (rx + rw)), Math.min(rh, dh - Math.max(0, ry)));

    // rule of thirds
    cropCtx.strokeStyle = 'rgba(255,255,255,0.18)';
    cropCtx.lineWidth = Math.max(1, dw / 700);
    cropCtx.beginPath();
    for (let i = 1; i <= 2; i++) {
      cropCtx.moveTo(rx + rw * i / 3, ry); cropCtx.lineTo(rx + rw * i / 3, ry + rh);
      cropCtx.moveTo(rx, ry + rh * i / 3); cropCtx.lineTo(rx + rw, ry + rh * i / 3);
    }
    cropCtx.stroke();

    // border
    cropCtx.strokeStyle = 'rgba(255,255,255,0.92)';
    cropCtx.lineWidth = Math.max(1.5, dw / 500);
    cropCtx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);

    // corner handles
    const cl = Math.min(rw, rh) * 0.14;
    cropCtx.strokeStyle = '#1f5eff';
    cropCtx.lineWidth = Math.max(3, dw / 240);
    cropCtx.lineCap = 'round';
    cropCtx.beginPath();
    cropCtx.moveTo(rx, ry + cl); cropCtx.lineTo(rx, ry); cropCtx.lineTo(rx + cl, ry);
    cropCtx.moveTo(rx + rw - cl, ry); cropCtx.lineTo(rx + rw, ry); cropCtx.lineTo(rx + rw, ry + cl);
    cropCtx.moveTo(rx, ry + rh - cl); cropCtx.lineTo(rx, ry + rh); cropCtx.lineTo(rx + cl, ry + rh);
    cropCtx.moveTo(rx + rw - cl, ry + rh); cropCtx.lineTo(rx + rw, ry + rh); cropCtx.lineTo(rx + rw, ry + rh - cl);
    cropCtx.stroke();

    // sliders sync
    const posX = g.maxCx > g.minCx ? (c.cx - g.minCx) / (g.maxCx - g.minCx) : 0.5;
    const posY = g.maxCy > g.minCy ? (c.cy - g.minCy) / (g.maxCy - g.minCy) : 0.5;
    cropX.value = String(Math.round(posX * 1000) / 10);
    cropY.value = String(Math.round(posY * 1000) / 10);
    cropXVal.textContent = Math.round(posX * 100);
    cropYVal.textContent = Math.round(posY * 100);
    cropX.disabled = !(g.maxCx > g.minCx + 1e-6);
    cropY.disabled = !(g.maxCy > g.minCy + 1e-6);
    cropZoom.value = String(Math.round(c.zoom * 100));
    cropZoomVal.textContent = Math.round(c.zoom * 100) + '%';

    const p = cropPreset();
    const outDims = cropOutputDims(rect, p);
    cropInfo.textContent = `${outDims.w} × ${outDims.h} px · ${p.key}`;
  }

  function cropOutputDims(rect, p) {
    const W = cropState.img.naturalWidth, H = cropState.img.naturalHeight;
    const sx = Math.max(0, Math.round(rect.x)), sy = Math.max(0, Math.round(rect.y));
    const sw = Math.max(1, Math.min(W - sx, Math.round(rect.w)));
    let outW = sw, outH = Math.round(sw * p.h / p.w);
    if (outH > H - sy) { outH = Math.max(1, H - sy); outW = Math.max(1, Math.round(outH * p.w / p.h)); }
    const mode = cropOutSize.value;
    if (mode !== 'native') {
      const L = Number(mode);
      if (p.h >= p.w) { outH = L; outW = Math.round(L * p.w / p.h); }
      else { outW = L; outH = Math.round(L * p.h / p.w); }
    }
    return { w: outW, h: outH };
  }

  cropX.addEventListener('input', () => {
    const g = cropGeom();
    const k = Number(cropX.value) / 100;
    cropState.cx = g.minCx + (g.maxCx - g.minCx) * k;
    renderCrop();
  });
  cropY.addEventListener('input', () => {
    const g = cropGeom();
    const k = Number(cropY.value) / 100;
    cropState.cy = g.minCy + (g.maxCy - g.minCy) * k;
    renderCrop();
  });
  cropZoom.addEventListener('input', () => {
    cropState.zoom = clamp(Number(cropZoom.value) / 100, 1, 3);
    cropZoomVal.textContent = Math.round(cropState.zoom * 100) + '%';
    renderCrop();
  });
  cropOutSize.addEventListener('change', renderCrop);

  // drag to pan on canvas
  cropCanvas.addEventListener('pointerdown', (e) => {
    if (!cropState.img) return;
    e.preventDefault();
    cropState.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { cropCanvas.setPointerCapture(e.pointerId); } catch (_) {}
  });
  cropCanvas.addEventListener('pointermove', (e) => {
    const d = cropState.drag;
    if (!d || d.id !== e.pointerId) return;
    const r = cropCanvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    d.x = e.clientX; d.y = e.clientY;
    cropState.cx -= dx;
    cropState.cy -= dy;
    renderCrop();
  });
  const endDrag = (e) => { if (cropState.drag && cropState.drag.id === e.pointerId) cropState.drag = null; };
  cropCanvas.addEventListener('pointerup', endDrag);
  cropCanvas.addEventListener('pointercancel', endDrag);

  $('#cropSave').addEventListener('click', async () => {
    const c = cropState;
    if (!c.img) return;
    const p = cropPreset();
    const rect = getCropRect();
    const W = c.img.naturalWidth, H = c.img.naturalHeight;
    const sx = clamp(Math.round(rect.x), 0, W - 1);
    const sy = clamp(Math.round(rect.y), 0, H - 1);
    const sw = clamp(Math.round(rect.w), 1, W - sx);
    let sh = Math.round(rect.h);
    if (sy + sh > H) sh = H - sy;
    sh = Math.max(1, sh);
    const { w: outW, h: outH } = cropOutputDims(rect, p);
    const type = cropFormat.value;
    const cvs = document.createElement('canvas');
    cvs.width = outW; cvs.height = outH;
    const ctx = cvs.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, outW, outH); }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c.img, sx, sy, sw, sh, 0, 0, outW, outH);
    const blob = await canvasToBlob(cvs, type, 0.92);
    if (!blob) { toast('저장에 실패했어요'); return; }
    const ext = MIME_EXT[type] || 'png';
    const fname = `${baseName(c.name)}-pixelsnap_${p.w}x${p.h}_${outW}x${outH}.${ext}`;
    saveBlob(blob, fname);
    cropLast.hidden = false;
    cropLast.innerHTML = `<strong>저장됨</strong> · ${fname} · ${outW}×${outH} px · ${fmtBytes(blob.size)}`;
    window.__pixelsnapLastCrop = { name: fname, w: outW, h: outH, size: blob.size, ratio: p.key };
    toast('크롭 이미지를 저장했어요');
  });

  /* ================================================================
     3. EXIF STRIP
  ================================================================ */
  const E = { file: null, img: null, url: '', meta: null, outBlob: null, outUrl: '', outMeta: null, outType: 'image/jpeg', quality: 92, gen: 0, debounce: 0 };

  function scanMeta(buf) {
    const u8 = new Uint8Array(buf);
    const res = { exif: false, xmp: false, comment: false, other: [] };
    const str = (o, n) => {
      let s = '';
      const end = Math.min(u8.length, o + n);
      for (let i = o; i < end; i++) s += String.fromCharCode(u8[i]);
      return s;
    };
    if (u8.length > 4 && u8[0] === 0xFF && u8[1] === 0xD8) {
      let o = 2;
      while (o + 4 <= u8.length) {
        if (u8[o] !== 0xFF) { o++; continue; }
        const m = u8[o + 1];
        if (m === 0xFF) { o++; continue; }
        if (m === 0xD9 || m === 0xDA) break; // EOI / SOS
        if (m >= 0xD0 && m <= 0xD7) { o += 2; continue; }
        const len = (u8[o + 2] << 8) | u8[o + 3];
        if (len < 2) break;
        if (m === 0xE1) {
          const head = str(o + 4, 6);
          if (head === 'Exif\0\0') res.exif = true;
          else if (str(o + 4, Math.min(len - 2, 40)).indexOf('http://ns.adobe.com/xap') !== -1) res.xmp = true;
        } else if (m === 0xFE) {
          res.comment = true;
        } else if (m === 0xED) {
          res.other.push('APP13(IPTC)');
        }
        o += 2 + len;
      }
    } else if (u8.length > 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) {
      let o = 8;
      while (o + 12 <= u8.length) {
        const len = ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
        const type = str(o + 4, 4);
        if (type === 'eXIf') res.exif = true;
        else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') res.comment = true;
        else if (type === 'tIME') res.other.push('tIME');
        if (type === 'IEND') break;
        o += 12 + len;
      }
    } else if (u8.length > 12 && str(0, 4) === 'RIFF' && str(8, 4) === 'WEBP') {
      let o = 12;
      while (o + 8 <= u8.length) {
        const type = str(o, 4);
        const len = (u8[o + 4] | (u8[o + 5] << 8) | (u8[o + 6] << 16) | (u8[o + 7] << 24)) >>> 0;
        if (type === 'EXIF') res.exif = true;
        else if (type === 'XMP ') res.xmp = true;
        o += 8 + len + (len % 2);
      }
    }
    return res;
  }
  function metaSummary(m) {
    const found = [];
    if (m.exif) found.push('EXIF(촬영·GPS)');
    if (m.xmp) found.push('XMP');
    if (m.comment) found.push('텍스트/코멘트');
    m.other.forEach((x) => found.push(x));
    return found;
  }

  const exifDrop = $('#exifDrop');
  const exifInput = $('#exifInput');
  const exifFormat = $('#exifFormat');
  const exifQuality = $('#exifQuality');
  const exifQualityVal = $('#exifQualityVal');
  const exifQualityHint = $('#exifQualityHint');
  const exifSaveBtn = $('#exifSave');

  wireDrop(exifDrop, (files) => loadExifFile(files[0]));
  exifInput.addEventListener('change', () => {
    if (exifInput.files && exifInput.files[0]) loadExifFile(exifInput.files[0]);
    exifInput.value = '';
  });
  wireSeg(exifFormat, (v) => {
    E.outType = v;
    exifQuality.disabled = v === 'image/png';
    exifQualityHint.hidden = v !== 'image/png';
    scheduleExif();
  });
  exifQuality.addEventListener('input', () => {
    E.quality = Number(exifQuality.value);
    exifQualityVal.textContent = E.quality + '%';
    scheduleExif();
  });
  $('#exifChange').addEventListener('click', () => {
    $('#exifWorkspace').hidden = true;
    $('#exifPickCard').hidden = false;
  });

  function loadExifFile(file) {
    if (!file) return;
    if (!(file.type && file.type.startsWith('image/'))) { toast('이미지 파일만 열 수 있어요'); return; }
    file.arrayBuffer().then((buf) => {
      const meta = scanMeta(buf);
      return loadImageFile(file).then(({ img, url }) => {
        if (E.url) URL.revokeObjectURL(E.url);
        if (E.outUrl) URL.revokeObjectURL(E.outUrl);
        E.file = file; E.img = img; E.url = url; E.meta = meta;
        E.outBlob = null; E.outUrl = ''; E.outMeta = null;
        $('#exifPickCard').hidden = true;
        $('#exifWorkspace').hidden = false;
        $('#exifThumb').src = url;
        $('#exifName').textContent = file.name;
        $('#exifSub').textContent = `${img.naturalWidth}×${img.naturalHeight} px · ${file.type || 'image'} · ${fmtBytes(file.size)}`;
        const chips = $('#exifOrigChips');
        chips.innerHTML = '';
        const found = metaSummary(meta);
        if (found.length) {
          found.forEach((f) => {
            const s = document.createElement('span');
            s.className = 'chip found'; s.textContent = f + ' 발견';
            chips.appendChild(s);
          });
        } else {
          const s = document.createElement('span');
          s.className = 'chip none'; s.textContent = '메타데이터 블록 없음';
          chips.appendChild(s);
        }
        $('#exifOrigLine').textContent = `${fmtBytes(file.size)} · ${found.length ? found.join(', ') + ' 블록 감지' : '메타데이터 블록 없음'}`;
        $('#exifOutLine').textContent = '처리 중…';
        $('#exifCheckLine').textContent = '—';
        exifSaveBtn.disabled = true;
        processExif();
      });
    }).catch(() => toast('파일을 읽을 수 없어요'));
  }

  function scheduleExif(delay = 140) {
    clearTimeout(E.debounce);
    E.debounce = setTimeout(processExif, delay);
  }

  async function processExif() {
    if (!E.img) return;
    const gen = ++E.gen;
    const type = E.outType;
    const q = E.quality / 100;
    const cvs = drawToCanvas(E.img, E.img.naturalWidth, E.img.naturalHeight, type);
    const blob = await canvasToBlob(cvs, type, q);
    if (gen !== E.gen) return;
    if (!blob) { toast('변환에 실패했어요'); return; }
    const buf = await blob.arrayBuffer();
    if (gen !== E.gen) return;
    const meta = scanMeta(buf);
    if (E.outUrl) URL.revokeObjectURL(E.outUrl);
    E.outBlob = blob; E.outUrl = URL.createObjectURL(blob); E.outMeta = meta;
    const found = metaSummary(meta);
    const p = deltaPct(E.file.size, blob.size);
    $('#exifOutLine').innerHTML = `${fmtBytes(blob.size)} <span class="${pctClass(p)} delta" style="display:inline-block">${pctLabel(p)}</span> · ${cvs.width}×${cvs.height} px`;
    $('#exifCheckLine').innerHTML = found.length
      ? `<span class="bad">남아 있음: ${found.join(', ')}</span>`
      : `<span class="ok">✓ EXIF·XMP·코멘트 블록 없음</span>`;
    exifSaveBtn.disabled = false;
    window.__pixelsnapLastExif = { size: blob.size, type: blob.type, quality: E.quality, exif: meta.exif, xmp: meta.xmp, comment: meta.comment, origExif: E.meta.exif };
  }

  exifSaveBtn.addEventListener('click', () => {
    if (!E.outBlob) return;
    const ext = MIME_EXT[E.outType] || 'jpg';
    const fname = `${baseName(E.file ? E.file.name : 'photo')}-clean.${ext}`;
    saveBlob(E.outBlob, fname);
    toast('메타데이터를 제거한 파일을 저장했어요');
  });

})();
