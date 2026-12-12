/* ============================================================
   Quỷ bí chi chủ – trình đọc truyện lật trang
   ============================================================ */
(() => {
  'use strict';

  const GAP = 48;
  const STORAGE_KEY = 'qbcq.reader.v1';
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const $ = (sel) => document.querySelector(sel);
  const els = {
    viewport: $('#viewport'),
    pages: $('#pages'),
    flipSheet: $('#flip-sheet'),
    flipSheetPrev: $('#flip-sheet-prev'),
    flipShadow: $('#flip-shadow'),
    chapterTitle: $('#chapter-title'),
    pageStatus: $('#page-status'),
    chapterStatus: $('#chapter-status'),
    percent: $('#percent'),
    progressFill: $('#progress-fill'),
    prevBtn: $('#prev-btn'),
    nextBtn: $('#next-btn'),
    menuBtn: $('#menu-btn'),
    closeDrawer: $('#close-drawer'),
    drawer: $('#drawer'),
    overlay: $('#overlay'),
    chapterList: $('#chapter-list'),
    search: $('#search'),
    themeBtn: $('#theme-btn'),
    fontInc: $('#font-inc'),
    fontDec: $('#font-dec'),
    fileWarning: $('#file-warning'),
  };

  const state = {
    chapters: [],
    volumes: [],
    chapter: 0,
    page: 0,
    pages: 1,
    width: 0,
    fontSize: 18,
    theme: 'light',
    token: 0,
    loading: false,
  };

  let saveTimer = null;
  let resizeTimer = null;
  let suppressClickUntil = 0;
  let flip = null;

  /* ---------------- lưu trữ ---------------- */

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch { return {}; }
  }

  function saveNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        chapter: state.chapter,
        page: state.page,
        fontSize: state.fontSize,
        theme: state.theme,
      }));
    } catch { /* bỏ qua khi trình duyệt chặn localStorage */ }
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
  }

  /* ---------------- giao diện ---------------- */

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    els.themeBtn.textContent = theme === 'dark' ? '☀' : '☾';
    els.themeBtn.title = theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối';
  }

  function applyFont(px) {
    state.fontSize = clamp(Math.round(px), 13, 28);
    document.documentElement.style.setProperty('--reader-font', state.fontSize + 'px');
  }

  function showFatal(err) {
    els.pages.innerHTML =
      `<div class="load-error">Không tải được dữ liệu truyện.<br><small>${escapeHtml(String(err))}</small></div>`;
    if (location.protocol === 'file:') els.fileWarning.hidden = false;
  }

  /* ---------------- mục lục ---------------- */

  function volumeName(n) {
    const vol = state.volumes.find((v) => v.n === n);
    return vol ? vol.title : `Quyển ${n}`;
  }

  function chapterLabel(ch) {
    if (!ch) return '';
    if (ch.kind === 'cover') return ch.title;
    const q = ch.volume ? `Q${ch.volume}` : '';
    if (ch.kind === 'chapter') return `${q} · Chương ${ch.number}: ${ch.title}`;
    return `${q} · ${ch.title}`;
  }

  function buildChapterItem(chapter, i) {
    const li = document.createElement('li');
    li.dataset.index = String(i);
    const btn = document.createElement('button');
    btn.type = 'button';
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = chapter.kind === 'cover' ? '★' : chapter.kind === 'note' ? '✎' : String(chapter.number);
    const title = document.createElement('span');
    title.className = 't';
    title.textContent = chapter.title;
    btn.append(num, title);
    btn.addEventListener('click', () => {
      closeDrawer();
      loadChapter(i, 0);
    });
    li.appendChild(btn);
    return li;
  }

  function renderChapterList() {
    const frag = document.createDocumentFragment();

    // Trang bìa đứng riêng, không thuộc quyển nào
    const cover = state.chapters.findIndex((c) => c.kind === 'cover');
    if (cover !== -1) frag.appendChild(buildChapterItem(state.chapters[cover], cover));

    // Gom chương theo quyển
    const groups = new Map();
    state.chapters.forEach((ch, i) => {
      if (ch.kind === 'cover') return;
      const v = ch.volume || 1;
      if (!groups.has(v)) groups.set(v, []);
      groups.get(v).push({ ch, i });
    });

    for (const [v, items] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const li = document.createElement('li');
      li.className = 'vol collapsed';
      li.dataset.volume = String(v);

      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'vol-head';
      const badge = document.createElement('span');
      badge.className = 'vol-badge';
      badge.textContent = 'Q' + v;
      const name = document.createElement('span');
      name.className = 'vol-name';
      name.textContent = volumeName(v);
      const count = document.createElement('span');
      count.className = 'vol-count';
      count.textContent = `${items.length} chương`;
      const chev = document.createElement('span');
      chev.className = 'chev';
      chev.textContent = '▾';
      head.append(badge, name, count, chev);
      head.addEventListener('click', () => li.classList.toggle('collapsed'));

      const ul = document.createElement('ul');
      ul.className = 'vol-chapters';
      for (const { ch, i } of items) ul.appendChild(buildChapterItem(ch, i));

      li.append(head, ul);
      frag.appendChild(li);
    }

    els.chapterList.replaceChildren(frag);
  }

  function markCurrentChapter() {
    const current = state.chapter;
    for (const li of els.chapterList.querySelectorAll('li[data-index]')) {
      li.classList.toggle('current', Number(li.dataset.index) === current);
    }
    for (const vol of els.chapterList.querySelectorAll('li.vol')) {
      const isCurrent = [...vol.querySelectorAll('li[data-index]')]
        .some((li) => Number(li.dataset.index) === current);
      vol.classList.toggle('current', isCurrent);
      if (isCurrent) vol.classList.remove('collapsed');
    }
  }

  function openDrawer() {
    els.drawer.classList.add('open');
    els.drawer.setAttribute('aria-hidden', 'false');
    els.overlay.hidden = false;
    requestAnimationFrame(() => {
      const current = els.chapterList.querySelector('li.current');
      if (current) current.scrollIntoView({ block: 'center' });
    });
  }

  function closeDrawer() {
    els.drawer.classList.remove('open');
    els.drawer.setAttribute('aria-hidden', 'true');
    els.overlay.hidden = true;
  }

  function toggleDrawer() {
    els.drawer.classList.contains('open') ? closeDrawer() : openDrawer();
  }

  /* ---------------- phân trang ---------------- */

  function layout() {
    const rect = els.pages.getBoundingClientRect();
    state.width = Math.max(1, Math.floor(rect.width));
    els.pages.style.columnWidth = state.width + 'px';
    els.pages.style.columnGap = GAP + 'px';
    const scrollWidth = els.pages.scrollWidth;
    state.pages = Math.max(1, Math.round((scrollWidth + GAP) / (state.width + GAP)));
    state.page = clamp(state.page, 0, state.pages - 1);
    applyTransform();
  }

  function applyTransform() {
    els.pages.style.transform = `translateX(${-state.page * (state.width + GAP)}px)`;
  }

  function setPage(n, opts = {}) {
    state.page = clamp(n, 0, state.pages - 1);
    if (opts.instant) {
      els.pages.classList.add('no-anim');
      applyTransform();
      void els.pages.offsetWidth; // chốt vị trí mới trước khi bật lại transition
      els.pages.classList.remove('no-anim');
    } else {
      applyTransform();
    }
    updateUI();
    if (opts.save !== false) {
      persist();
      writeHash();
    }
  }

  function updateUI() {
    const ch = state.chapters[state.chapter];
    els.pageStatus.textContent = `Trang ${state.page + 1}/${state.pages}`;
    els.chapterStatus.textContent = !ch || ch.kind === 'cover'
      ? 'Giới thiệu'
      : ch.kind === 'note'
        ? `Q${ch.volume} · Ghi chú`
        : `Q${ch.volume} · Chương ${ch.number}`;

    const overall = (state.chapter + (state.pages > 1 ? state.page / state.pages : 0))
      / Math.max(1, state.chapters.length);
    const pct = clamp(overall, 0, 1);
    els.progressFill.style.width = (pct * 100).toFixed(2) + '%';
    els.percent.textContent = Math.round(pct * 100) + '%';

    els.prevBtn.disabled = state.chapter === 0 && state.page === 0;
    els.nextBtn.disabled =
      state.chapter === state.chapters.length - 1 && state.page === state.pages - 1;
  }

  /* ---------------- tải chương ---------------- */

  const coverHero = () => `
    <div class="cover-hero">
      <img class="cover-art" src="assets/cover.png" alt="Bìa sách Quỷ bí chi chủ">
      <h1 class="cover-title">Quỷ bí chi chủ</h1>
      <p class="cover-sub">Cuttlefish That Loves Diving</p>
      <div class="cover-actions">
        <button class="cover-btn primary" data-start type="button">Bắt đầu đọc</button>
        <button class="cover-btn" data-intro type="button">Đọc giới thiệu</button>
      </div>
    </div>`;

  async function loadChapter(index, page = 0, opts = {}) {
    if (!state.chapters.length) return;
    index = clamp(index, 0, state.chapters.length - 1);
    const token = ++state.token;
    state.loading = true;
    state.chapter = index;
    els.chapterTitle.textContent = chapterLabel(state.chapters[index]);
    markCurrentChapter();

    els.pages.classList.add('fading', 'no-anim');
    let html;
    try {
      const res = await fetch(state.chapters[index].file);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
    } catch (err) {
      if (token !== state.token) return;
      state.loading = false;
      els.pages.classList.remove('fading', 'no-anim');
      els.pages.innerHTML =
        `<div class="load-error">Không tải được chương này.<br><small>${escapeHtml(String(err))}</small></div>`;
      return;
    }
    if (token !== state.token) return;

    if (index === 0) html = coverHero() + html;
    els.pages.innerHTML = html;
    els.pages.style.transform = 'translateX(0)';
    els.pages.scrollTop = 0;

    await waitForContent();
    if (token !== state.token) return;

    layout();
    setPage(page === 'last' ? state.pages - 1 : page, { save: false });
    updateUI();
    persist();
    writeHash();

    requestAnimationFrame(() => {
      if (token !== state.token) return;
      els.pages.classList.remove('fading', 'no-anim');
    });
    state.loading = false;
    schedulePrebuildSoon();
    if (opts.focus !== false) els.viewport.focus?.({ preventScroll: true });
  }

  async function waitForContent() {
    const imgs = [...els.pages.querySelectorAll('img')];
    await Promise.all(imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch { /* không quan trọng */ }
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  /* ---------------- điều hướng & lật trang ---------------- */

  const reduceMotion = () =>
    Boolean(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  const canFlip = (dir) =>
    dir === 'next'
      ? state.page < state.pages - 1 || state.chapter < state.chapters.length - 1
      : state.page > 0 || state.chapter > 0;

  // Tờ giấy đang lật được dựng từ nhiều dải dọc: mỗi dải xoay một góc
  // khác nhau nên cả mặt giấy cong thành cung thay vì chỉ mép cong.
  const FLIP_BEND = 0.92; // độ cong giữa tờ giấy khi lật (0 = phẳng)
  // Nhiều dải hơn thì mặt cong mượt hơn, không lộ từng mảnh.
  // stripCap tự hạ xuống nếu máy xử lý không kịp (mỗi dải là một bản sao nội dung).
  let stripCap = 40;
  const stripCount = () =>
    Math.min(clamp(Math.round(state.width / 32), 20, 40), stripCap);

  // Nhân bản một trang rồi cắt ra một lát nội dung cho dải thứ i
  function buildSlice(pageIndex, offsetX, mirror) {
    const slice = document.createElement('div');
    slice.className = 'flip-slice';
    slice.style.width = state.width + 'px';
    slice.style.transform =
      `translateX(${offsetX.toFixed(2)}px)${mirror ? ' scaleX(-1)' : ''}`;

    const clone = els.pages.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    clone.classList.remove('fading', 'no-anim');
    clone.style.columnWidth = state.width + 'px';
    clone.style.columnGap = GAP + 'px';
    clone.style.transform = `translateX(${-pageIndex * (state.width + GAP)}px)`;
    clone.style.transition = 'none';
    clone.style.pointerEvents = 'none';
    // .pages có will-change: transform; bỏ đi ở bản sao để không tạo hàng chục
    // lớp đồ họa khổng lồ, tránh giật khi lật
    clone.style.willChange = 'auto';
    slice.appendChild(clone);
    return slice;
  }

  function makeStripBuilder(dir, from, to, host) {
    const n = stripCount();
    const sw = state.width / n;
    const frontPage = dir === 'next' ? from : to;
    const backPage = dir === 'next' ? to : from;
    const strips = [];

    return {
      n, sw, strips,
      get done() { return strips.length >= n; },
      // dựng thêm một dải, gắn ngay vào tờ giấy để trình duyệt bố cục luôn
      step() {
        const i = strips.length;
        if (i >= n) return;
        const strip = document.createElement('div');
        strip.className = 'flip-strip';
        // chồng mép 1px để không hở khe giữa hai dải
        strip.style.width = (sw + 1).toFixed(2) + 'px';

        const front = document.createElement('div');
        front.className = 'flip-face front';
        const glossFront = document.createElement('div');
        glossFront.className = 'flip-gloss';
        front.append(buildSlice(frontPage, -i * sw, false), glossFront);

        const back = document.createElement('div');
        back.className = 'flip-face back';
        const glossBack = document.createElement('div');
        glossBack.className = 'flip-gloss';
        back.append(buildSlice(backPage, state.width - i * sw, true), glossBack);

        strip.append(front, back);
        host.appendChild(strip);
        strips.push({ el: strip, gloss: [glossFront, glossBack], g: '' });
      },
      finish() {
        while (!this.done) this.step();
        return this;
      },
    };
  }

  /* ---- dựng sẵn tờ giấy lúc rảnh để lật là chạy ngay ---- */

  const flipKey = (dir) =>
    [state.chapter, state.page, dir, state.pages, Math.round(state.width), state.fontSize].join(':');

  const sheetFor = (dir) =>
    (dir === 'next' || !els.flipSheetPrev ? els.flipSheet : els.flipSheetPrev);

  let prebuilt = { next: null, prev: null }; // { key, builder } dựng sẵn cho mỗi chiều
  const prebuildIds = { next: 0, prev: 0 };
  const prebuildIsIdle = { next: false, prev: false };
  let prebuildTimer = 0;

  function cancelPrebuild(dir) {
    const id = prebuildIds[dir];
    if (!id) return;
    if (prebuildIsIdle[dir] && 'cancelIdleCallback' in window) cancelIdleCallback(id);
    else clearTimeout(id);
    prebuildIds[dir] = 0;
  }

  function dropPrebuilt(dir) {
    cancelPrebuild(dir);
    prebuilt[dir] = null;
    const host = sheetFor(dir);
    if (host) host.replaceChildren();
  }

  // Dựng từng đợt nhỏ trong lúc rảnh, không chặn thao tác của người đọc
  function pumpPrebuild(dir, key, builder) {
    const run = (deadline) => {
      prebuildIds[dir] = 0;
      const pb = prebuilt[dir];
      if (!pb || pb.key !== key) return;
      let budget = 3;
      while (!builder.done && budget-- > 0 && (!deadline || deadline.timeRemaining() > 3)) {
        builder.step();
      }
      if (!builder.done) pumpPrebuild(dir, key, builder);
    };
    if ('requestIdleCallback' in window) {
      prebuildIsIdle[dir] = true;
      prebuildIds[dir] = requestIdleCallback(run, { timeout: 1500 });
    } else {
      prebuildIsIdle[dir] = false;
      prebuildIds[dir] = setTimeout(run, 120);
    }
  }

  function schedulePrebuild() {
    if (!els.flipSheet || flip || state.loading || reduceMotion()) return;
    // dựng sẵn cả chiều tới lẫn chiều lùi, mỗi chiều một tờ riêng
    for (const dir of ['next', 'prev']) {
      if (!canFlip(dir)) {
        if (prebuilt[dir]) dropPrebuilt(dir);
        continue;
      }
      const key = flipKey(dir);
      if (prebuilt[dir] && prebuilt[dir].key === key) continue; // đã dựng sẵn (hoặc đang dựng)
      dropPrebuilt(dir);
      const from = state.page;
      const to = from + (dir === 'next' ? 1 : -1);
      prebuilt[dir] = { key, builder: makeStripBuilder(dir, from, to, sheetFor(dir)) };
      pumpPrebuild(dir, key, prebuilt[dir].builder);
    }
  }

  function schedulePrebuildSoon() {
    clearTimeout(prebuildTimer);
    prebuildTimer = setTimeout(schedulePrebuild, 120);
  }

  // Góc lật theo tiến trình 0..1, vuốt mượt hai đầu như tờ giấy thật
  const easePaper = (p) => p * p * (3 - 2 * p);

  function updateFlipVisual() {
    if (!flip) return;
    const p = clamp(flip.progress, 0, 1);
    const eased = easePaper(p);
    const bend = FLIP_BEND * Math.sin(Math.PI * p); // cong nhất khi tờ giấy dựng đứng
    const isNext = flip.dir === 'next';
    // Góc trung bình của tờ giấy và độ chênh giữa gáy với mép tự do
    const base = isNext ? -180 * eased : -180 + 180 * eased;
    const spread = (isNext ? -180 : 180) * bend;

    const { strips, sw, n } = flip;
    // Bóng đổ liên tục dọc tờ giấy: tính ở hai mép mỗi dải để gradient
    // nối liền sang dải bên cạnh, không lộ ranh giới
    const shadeAt = (u) => {
      const a = clamp(base + spread * (u - 0.5), -180, 0) * Math.PI / 180;
      return (1 - Math.abs(Math.cos(a))) * 0.5;
    };

    let x = 0;
    let z = 0;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      // Giấy không thể gập ngược qua mặt phẳng: kẹp trong [0, -180]
      const angle = clamp(base + spread * (u - 0.5), -180, 0);
      const rad = angle * Math.PI / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);

      const strip = strips[i];
      strip.el.style.transform =
        `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${angle.toFixed(2)}deg)`;
      // Bóng đổ ghi thẳng lên lớp phủ (phần tử lá) thay vì biến CSS trên cả dải:
      // tránh trình duyệt phải tính lại style cho toàn bộ nội dung bên trong
      const a0 = shadeAt(i / n).toFixed(3);
      const a1 = shadeAt((i + 1) / n).toFixed(3);
      const grad = `linear-gradient(to right, rgba(38, 22, 2, ${a0}), rgba(38, 22, 2, ${a1}))`;
      if (strip.g !== grad) {
        strip.g = grad;
        strip.gloss[0].style.background = grad;
        strip.gloss[1].style.background = grad;
      }

      // Nối tiếp dải sau vào đúng đầu dải trước
      x += sw * c;
      z -= sw * s;
    }

    const lift = Math.sin(Math.PI * p);
    if (els.flipShadow) els.flipShadow.style.opacity = (0.45 * lift).toFixed(3);
  }

  function tickFlip() {
    if (!flip) return;
    const diff = flip.target - flip.progress;
    // đang kéo thì bám tay, thả ra thì trôi chậm dần
    flip.progress += diff * (flip.dragging ? 0.4 : 0.16);
    if (Math.abs(diff) < 0.0015) flip.progress = flip.target;
    updateFlipVisual();
    if (flip.progress !== flip.target) {
      flip.raf = requestAnimationFrame(tickFlip);
    } else {
      flip.raf = 0;
      if (!flip.dragging) finishFlip();
    }
  }

  function ensureFlipLoop() {
    if (!flip || flip.raf) return;
    flip.raf = requestAnimationFrame(tickFlip);
  }

  function updateFlip(progress) {
    if (!flip) return;
    flip.target = clamp(progress, 0, 1);
    // đang kéo thì tờ giấy bám tay tuyệt đối, không đuổi theo sau gây trễ
    if (flip.dragging) flip.progress = flip.target;
    ensureFlipLoop();
  }

  function startFlip(dir) {
    if (flip || state.loading || !canFlip(dir)) return false;
    if (!els.flipSheet || reduceMotion()) return false;

    const from = state.page;
    const to = from + (dir === 'next' ? 1 : -1);
    // Ở mép chương thì tờ giấy vẫn lật như bình thường; chương kế được tải
    // ngay khi thả tay để kịp hiện ra lúc tờ giấy lật xong.
    const cross = dir === 'next' ? from === state.pages - 1 : from === 0;
    flip = {
      dir, from, to, cross, fromChapter: state.chapter,
      front: dir === 'next' ? from : to,
      back: dir === 'next' ? to : from,
      progress: 0, target: 0, dragging: true, commit: false, raf: 0,
      strips: [], sw: 0, n: 0,
    };

    els.pages.classList.add('no-anim');
    if (dir === 'next') {
      // trang kế tiếp lộ dần ra bên dưới tờ giấy đang lật
      els.pages.style.transform = `translateX(${-to * (state.width + GAP)}px)`;
    }

    // Dùng tờ giấy đã dựng sẵn nếu đúng trang, không thì dựng ngay
    const key = flipKey(dir);
    const sheet = sheetFor(dir);
    const pb = prebuilt[dir];
    const ready = Boolean(
      pb && pb.key === key
      && pb.builder.strips.every((s) => s.el.isConnected),
    );
    let builder;
    if (ready) {
      builder = pb.builder;
    } else {
      sheet.replaceChildren();
      builder = makeStripBuilder(dir, from, to, sheet);
    }
    prebuilt[dir] = null;
    cancelPrebuild(dir);
    // tờ dựng sẵn của chiều ngược lại không còn khớp trang hiện tại
    dropPrebuilt(dir === 'next' ? 'prev' : 'next');
    builder.finish();
    flip.strips = builder.strips;
    flip.sw = builder.sw;
    flip.n = builder.n;

    sheet.className = 'flip-sheet running';
    const t0 = performance.now();
    updateFlipVisual();
    void sheet.offsetWidth; // ép trình duyệt bố cục ngay để đo chi phí
    const cost = performance.now() - t0;
    // chỉ chỉnh số dải khi phải dựng từ đầu; dùng bản dựng sẵn thì chi phí vô nghĩa
    if (!ready) {
      if (cost > 40) stripCap = Math.max(20, stripCap - 4);
      else if (cost < 12) stripCap = Math.min(40, stripCap + 1);
    }
    return true;
  }

  function endFlip(commit) {
    if (!flip) return;
    flip.dragging = false;
    flip.commit = commit;
    flip.target = commit ? 1 : 0;
    // Lật qua mép chương: tải chương kế ngay, ẩn sau tờ giấy đang lật
    if (commit && flip.cross && !flip.chapterQueued) {
      flip.chapterQueued = true;
      const dir = flip.dir; // flip.cross chỉ là cờ boolean, hướng nằm ở flip.dir
      const target = dir === 'next' ? flip.fromChapter + 1 : flip.fromChapter - 1;
      if (target >= 0 && target < state.chapters.length) {
        loadChapter(target, dir === 'next' ? 0 : 'last');
      }
    }
    ensureFlipLoop();
  }

  function finishFlip() {
    const f = flip;
    flip = null;
    if (f.commit) {
      // lật qua chương thì loadChapter đã tự đặt trang mới
      if (!f.cross) setPage(f.to, { instant: true });
    } else {
      els.pages.classList.add('no-anim');
      applyTransform();
      void els.pages.offsetWidth; // chốt vị trí cũ trước khi bật lại transition
      els.pages.classList.remove('no-anim');
    }
    const sheet = sheetFor(f.dir);
    sheet.className = 'flip-sheet';
    sheet.replaceChildren();
    if (els.flipShadow) els.flipShadow.style.opacity = '0';
    schedulePrebuildSoon();
  }

  function flipTo(target, dir) {
    target = clamp(target, 0, state.pages - 1);
    if (target === state.page) return;
    if (reduceMotion() || !els.flipSheet) {
      setPage(target);
      return;
    }
    if (startFlip(dir)) endFlip(true);
  }

  function goNext() {
    if (state.loading || flip) return;
    if (state.page < state.pages - 1) flipTo(state.page + 1, 'next');
    else if (state.chapter < state.chapters.length - 1) {
      if (reduceMotion() || !els.flipSheet || !startFlip('next')) loadChapter(state.chapter + 1, 0);
      else endFlip(true);
    }
  }

  function goPrev() {
    if (state.loading || flip) return;
    if (state.page > 0) flipTo(state.page - 1, 'prev');
    else if (state.chapter > 0) {
      if (reduceMotion() || !els.flipSheet || !startFlip('prev')) loadChapter(state.chapter - 1, 'last');
      else endFlip(true);
    }
  }

  /* ---------------- hash / khôi phục vị trí ---------------- */

  function parseHash() {
    if (!location.hash) return null;
    const params = new URLSearchParams(location.hash.slice(1));
    const c = parseInt(params.get('c'), 10);
    const p = parseInt(params.get('p'), 10);
    if (Number.isNaN(c)) return null;
    return { chapter: c, page: Number.isNaN(p) ? 0 : p };
  }

  function writeHash() {
    const hash = `#c=${state.chapter}&p=${state.page}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  /* ---------------- tìm chương ---------------- */

  const norm = (s) => s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

  function filterChapters() {
    const q = norm(els.search.value.trim());

    for (const li of els.chapterList.querySelectorAll('li[data-index]')) {
      const ch = state.chapters[Number(li.dataset.index)];
      const hay = norm([
        ch.kind === 'cover' ? 'bia gioi thieu' : '',
        ch.volume ? 'q' + ch.volume + ' quyen ' + ch.volume + ' ' + volumeName(ch.volume) : '',
        ch.number == null ? '' : 'chuong ' + ch.number,
        ch.title,
      ].join(' '));
      const match = !q || hay.includes(q);
      li.classList.toggle('hidden', !match);
      const vol = li.closest('li.vol');
      if (vol && match) vol.dataset.hasMatch = '1';
    }

    for (const vol of els.chapterList.querySelectorAll('li.vol')) {
      if (!q) {
        vol.classList.remove('hidden');
      } else {
        const has = vol.dataset.hasMatch === '1';
        vol.classList.toggle('hidden', !has);
        vol.classList.toggle('collapsed', !has);
      }
      delete vol.dataset.hasMatch;
    }
  }

  /* ---------------- co giãn / đổi cỡ chữ ---------------- */

  function reflow() {
    if (!state.chapters.length || state.loading) return;
    const ratio = state.pages > 1 ? state.page / (state.pages - 1) : 0;
    layout();
    setPage(Math.round(ratio * (state.pages - 1)));
    schedulePrebuildSoon();
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(reflow, 150);
  }

  function changeFont(delta) {
    applyFont(state.fontSize + delta);
    reflow();
    persist();
  }

  /* ---------------- sự kiện ---------------- */

  function wireEvents() {
    els.menuBtn.addEventListener('click', toggleDrawer);
    els.closeDrawer.addEventListener('click', closeDrawer);
    els.overlay.addEventListener('click', closeDrawer);
    els.search.addEventListener('input', filterChapters);
    els.prevBtn.addEventListener('click', goPrev);
    els.nextBtn.addEventListener('click', goNext);
    els.themeBtn.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      persist();
    });
    els.fontInc.addEventListener('click', () => changeFont(1));
    els.fontDec.addEventListener('click', () => changeFont(-1));

    els.viewport.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) return;
      if (e.target.closest('a, button, input, textarea, select')) return;
      const selection = window.getSelection && window.getSelection().toString();
      if (selection) return;
      const rect = els.viewport.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x < rect.width * 0.35) goPrev();
      else goNext();
    });

    els.pages.addEventListener('click', (e) => {
      if (e.target.closest('[data-start]')) { loadChapter(1, 0); return; }
      if (e.target.closest('[data-intro]')) goNext();
    });

    document.addEventListener('keydown', (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) {
        if (e.key === 'Escape') { e.target.blur(); closeDrawer(); }
        return;
      }
      switch (e.key) {
        case 'ArrowRight':
        case 'PageDown':
        case ' ':
          e.preventDefault(); goNext(); break;
        case 'ArrowLeft':
        case 'PageUp':
          e.preventDefault(); goPrev(); break;
        case 'Home':
          e.preventDefault(); setPage(0); break;
        case 'End':
          e.preventDefault(); setPage(state.pages - 1); break;
        case 'm': case 'M':
          e.preventDefault(); toggleDrawer(); break;
        case 'Escape':
          closeDrawer(); break;
        case '+': case '=':
          changeFont(1); break;
        case '-': case '_':
          changeFont(-1); break;
        default:
          break;
      }
    });

    let touch = null;

    els.viewport.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || state.loading || flip) return;
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, dragging: false, blocked: false };
    }, { passive: true });

    els.viewport.addEventListener('touchmove', (e) => {
      if (!touch || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;

      if (!touch.dragging) {
        if (touch.blocked) return;
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        const dir = dx < 0 ? 'next' : 'prev';
        if (!canFlip(dir) || !startFlip(dir)) { touch.blocked = true; return; }
        touch.dragging = true;
        touch.dir = dir;
        suppressClickUntil = Date.now() + 800;
      }
      if (e.cancelable) e.preventDefault();
      const p = touch.dir === 'next' ? -dx : dx;
      updateFlip(p / Math.max(1, state.width));
    }, { passive: false });

    function endTouch(e, cancelled) {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      const wasDragging = touch.dragging;
      const wasBlocked = touch.blocked;
      touch = null;

      if (wasDragging) {
        suppressClickUntil = Date.now() + 800;
        const commit = !cancelled && flip
          && (flip.progress > 0.28 || Math.abs(dx) > state.width * 0.3);
        endFlip(commit);
      } else if (!cancelled && !wasBlocked && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        suppressClickUntil = Date.now() + 500;
        if (dx < 0) goNext(); else goPrev();
      }
    }

    els.viewport.addEventListener('touchend', (e) => endTouch(e, false), { passive: true });
    els.viewport.addEventListener('touchcancel', (e) => endTouch(e, true), { passive: true });

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveNow();
    });
  }

  /* ---------------- khởi động ---------------- */

  async function init() {
    if (location.protocol === 'file:') els.fileWarning.hidden = false;

    const saved = readSaved();
    applyTheme(saved.theme
      || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
    if (saved.fontSize) applyFont(saved.fontSize);

    try {
      const res = await fetch('data/toc.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.chapters = data.chapters;
      state.volumes = data.volumes || [];
      renderChapterList();

      const hash = parseHash();
      const chapter = clamp(hash ? hash.chapter : (saved.chapter || 0), 0, state.chapters.length - 1);
      const page = hash ? hash.page : (saved.page || 0);

      wireEvents();
      await loadChapter(chapter, page, { focus: false });
    } catch (err) {
      showFatal(err);
    }
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  init();
})();
