/* ============================================
   КОНФИГУРАЦИЯ
   ============================================ */
const CONFIG = {
  total:            365,
  photoAspect:      2 / 3,   // ячейки сетки (превью кадрируются)
  featuredAspect:   0.77,    // высота под самый узкий портрет архива (920 × 1190)
  centerWidthRatio: 0.28,
  cellGap:          10,
  stepDelay:        36,
  scrollDelay:      22,
  hoverDelay:       1000,
};

/* ============================================
   ФОЛБЭК GSAP — если CDN не загрузился,
   сразу ставим конечные значения без анимации,
   чтобы сайт не остался белым
   ============================================ */
if (!window.gsap) {
  const apply = (targets, vars) => {
    const els = Array.isArray(targets) ? targets : [targets];
    els.forEach(el => {
      if (!el) return;
      if (vars.opacity !== undefined) el.style.opacity = vars.opacity;
      if (vars.y !== undefined) el.style.transform = `translateY(${vars.y}px)`;
    });
    if (vars.onComplete) setTimeout(vars.onComplete, 0);
  };
  window.gsap = {
    to:             apply,
    fromTo:         (targets, _from, to) => apply(targets, to),
    killTweensOf:   () => {},
    globalTimeline: { timeScale: () => {} },
  };
}

async function loadRealData() {
  const response = await fetch('people.json', { cache: 'no-cache', signal: AbortSignal.timeout?.(12000) });
  if (!response.ok) throw new Error('Нет доступа к каталогу');
  const data = await response.json();
  for (const [key, person] of Object.entries(data)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 1 || id > CONFIG.total) continue;
    if (!Array.isArray(person?.series) || !person.series.length ||
        !person.series.every(src => typeof src === 'string' && src.startsWith('photos/'))) continue;
    PEOPLE_DATA[id] = { id, name: person.name || '', series: person.series, thumb: person.thumb };
  }
  if (!Object.keys(PEOPLE_DATA).length) throw new Error('Нет портретов');
}

const statusBox = document.getElementById('status');
function notice(message = '', retry = false) {
  clearTimeout(notice.timer);
  if (message && !retry) notice.timer = setTimeout(() => notice(), 2800);
  statusBox.hidden = !message;
  statusBox.querySelector('span').textContent = message;
  statusBox.querySelector('button').hidden = !retry;
}

function readLink() {
  const match = location.hash.match(/^#(\d{1,3})(?:\/(\d+))?$/);
  const id = Number(match?.[1]);
  const index = Number(match?.[2] ?? 1) - 1;
  if (PEOPLE_DATA[id]?.series[index]) return { id, index };
  if (location.hash) notice('Портрет или кадр не найден. Открыта другая фотография.');
  return null;
}

function syncLink() {
  const hash = '#' + String(currentPersonId).padStart(3, '0') + '/' + (currentSeriesIdx + 1);
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

/* ============================================
   ALT-ТЕКСТ — для скринридеров
   ============================================ */
function personLabel(personId) {
  const p = PEOPLE_DATA[personId];
  return p && p.name ? `${p.name}, день ${personId}` : `День ${personId}`;
}

function photoAlt(personId, idx) {
  const p = PEOPLE_DATA[personId];
  if (!p) return '';
  const n = p.series.length;
  return n > 1
    ? `${personLabel(personId)}, фото ${idx + 1} из ${n}`
    : personLabel(personId);
}

/* ============================================
   ЯЧЕЙКА СЕТКИ — общая для десктопа и мобайла
   Кнопка для клавиатуры и скринридера
   ============================================ */
function createCell(photoNum, w, h) {
  const cell = document.createElement('div');
  cell.className   = 'cell cell-hidden';
  cell.dataset.num = photoNum;
  cell.dataset.src = PEOPLE_DATA[photoNum].thumb || PEOPLE_DATA[photoNum].series[0];
  cell.tabIndex    = 0;
  cell.setAttribute('role', 'button');
  cell.setAttribute('aria-label', personLabel(photoNum));

  const img    = document.createElement('img');
  img.alt      = '';
  img.decoding = 'async';

  img.onerror = () => {
    img.onerror = null;
    img.src = PEOPLE_DATA[photoNum].series[0];
  };
  cell.appendChild(img);
  return cell;
}

/* ============================================
   ЭЛЕМЕНТЫ DOM
   ============================================ */
const colLeft      = document.getElementById('col-left');
const colRight     = document.getElementById('col-right');
const colCenter    = document.getElementById('col-center');
const featuredWrap = document.getElementById('featured-wrap');
const featuredEl   = document.getElementById('featured');
const imgA         = document.getElementById('featured-a');
const imgB         = document.getElementById('featured-b');
const captionName  = document.getElementById('caption-name');
const logoLeft     = document.getElementById('project-logo');
const logoRight    = document.getElementById('project-logo-bottom');

/* ============================================
   СОСТОЯНИЕ
   ============================================ */
let cellsMobile = [];

// Crossfade слои

let layerTop   = imgA;
let layerBot   = imgB;

// Серия фото одного человека
let currentPersonId  = null;
let currentSeries    = [];
let currentSeriesIdx = 0;

// IntersectionObserver для скролл-анимации
let observerLeft  = null;
let observerRight = null;

// Данные
let PEOPLE_DATA = {};

// Флаг первого показа
let isFirstLoad = true;

/* ============================================
   ОПРЕДЕЛЕНИЕ МОБИЛЬНОГО УСТРОЙСТВА
   ============================================ */
function isMobile() {
  return window.innerWidth <= 900;
}

/* ============================================
   РАСЧЁТ LAYOUT
   sideW  — ширина одной боковой колонки
   centerW — ширина центральной колонки
   featW  — чётная ширина фото (для ровного offset)
   ============================================ */
function calcLayout() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const sideW   = Math.floor(vw * (1 - CONFIG.centerWidthRatio) / 2);
  const centerW = vw - sideW * 2;

  const reservedH = 190;
  const maxFeatH  = Math.max(100, vh - reservedH);

  let featW = centerW - 32;
  let featH = Math.ceil(featW / CONFIG.featuredAspect);

  if (featH > maxFeatH) {
    featH = maxFeatH;
    featW = Math.round(featH * CONFIG.featuredAspect);
  }

  // Чётный featW — чтобы offset = (centerW - featW) / 2
  // всегда был целым числом и фото стояло ровно
  if (featW % 2 !== 0) featW -= 1;
  featH = Math.ceil(featW / CONFIG.featuredAspect);

  return { vw, vh, centerW, sideW, featW, featH };
}

/* ============================================
   РАСЧЁТ РАЗМЕРА ЯЧЕЙКИ
   ============================================ */
function calcCellSize(sideW) {
  const cols  = 5;
  const cellW = Math.floor(sideW / cols);
  const cellH = Math.round(cellW / CONFIG.photoAspect);
  return { cols, cellW, cellH };
}

/* ============================================
   ПЕРЕМЕШАТЬ МАССИВ (Fisher-Yates)
   ============================================ */
function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

/* ============================================
   ПОРЯДОК СЕТКИ — сначала каждое реальное фото
   по разу, дальше ячейки без своих фото заполняются
   повторами реальных: перемешанными кругами, чтобы
   все люди встречались поровну. Ячейка-повтор
   ведёт на настоящего человека и его день.
   Перемешивается один раз, при resize сохраняется
   ============================================ */
let shuffledIndices = null;

function getShuffledIndices() {
  if (!shuffledIndices) {
    const ids = Object.keys(PEOPLE_DATA).map(Number);
    shuffledIndices = [];
    while (shuffledIndices.length < CONFIG.total) {
      const round = [...ids];
      shuffleArray(round);
      if (round.length > 1 && round[0] === shuffledIndices.at(-1)) round.push(round.shift());
      shuffledIndices.push(...round.slice(0, CONFIG.total - shuffledIndices.length));
    }
  }
  return shuffledIndices;
}

function randomPersonId() {
  const ids = Object.keys(PEOPLE_DATA);
  return Number(ids[Math.floor(Math.random() * ids.length)]);
}

/* ============================================
   ПОСТРОЕНИЕ СЕТКИ
   halfGap — симметричный отступ от края,
   чтобы зазоры были одинаковы со всех сторон
   ============================================ */
function buildSideGridFromArray(container, indices, cols, cellW, cellH) {
  container.innerHTML = '';
  const cells   = [];
  const rows    = Math.ceil(indices.length / cols);
  const gridH   = rows * cellH;
  const halfGap = Math.floor(CONFIG.cellGap / 2);

  container.style.width  = (cols * cellW) + 'px';
  container.style.height = gridH + 'px';

  indices.forEach((photoNum, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);

    const cell = createCell(photoNum, cellW * 2, cellH * 2);

    // halfGap от края = симметрия с зазором между ячейками
    cell.style.left   = (col * cellW + halfGap) + 'px';
    cell.style.top    = (row * cellH + halfGap) + 'px';
    cell.style.width  = (cellW - CONFIG.cellGap) + 'px';
    cell.style.height = (cellH - CONFIG.cellGap) + 'px';

    container.appendChild(cell);
    cells.push(cell);
  });

  return cells;
}

/* ============================================
   ПРИМЕНИТЬ LAYOUT — расставить все элементы
   ============================================ */
function applyLayout() {
  if (isMobile()) { applyMobileLayout(); return; }

  const { centerW, sideW, featW, featH } = calcLayout();
  const { cols, cellW, cellH } = calcCellSize(sideW);

  // Боковые колонки
  colLeft.style.width  = sideW + 'px';
  colRight.style.width = sideW + 'px';

  // Центральная колонка строго между боковыми
  colCenter.style.left  = sideW + 'px';
  colCenter.style.width = centerW + 'px';

  // Фото центрируется через margin auto
  featuredWrap.style.width  = featW + 'px';
  featuredWrap.style.margin = '0 auto';
  featuredEl.style.height   = featH + 'px';

  // Сбрасываем ширины, проставленные мобильной каруселью
  const footer = document.getElementById('featured-footer');
  footer.style.width  = '';
  footer.style.margin = '';
  document.getElementById('logos-header').style.width = '';

  // Строим сетки — порядок стабилен между resize
  const indices = getShuffledIndices();

  // Через одного: реальные фото оказываются вверху обеих колонок
  const leftIndices  = indices.filter((_, i) => i % 2 === 0);
  const rightIndices = indices.filter((_, i) => i % 2 === 1);

  const gridLeft  = document.getElementById('grid-left');
  const gridRight = document.getElementById('grid-right');

  buildSideGridFromArray(gridLeft,  leftIndices,  cols, cellW, cellH);
  buildSideGridFromArray(gridRight, rightIndices, cols, cellW, cellH);
}

/* ============================================
   МОБИЛЬНЫЙ LAYOUT
   ============================================ */
function applyMobileLayout() {
  colCenter.style.left    = '';
  colCenter.style.width   = '';
  featuredEl.style.height = '';
  // Карусель строится в loadFeaturedPhoto / showPerson — сетка после неё
  if (currentSeries.length > 0) {
    buildCarousel(currentSeries, currentSeriesIdx);
  }
}

/* ============================================
   МОБИЛЬНАЯ СЕТКА — один ряд, горизонтальный скролл
   ============================================ */
function updateStripEdges() {
  const strip = document.getElementById('col-bottom');
  const left = strip.scrollLeft;
  const right = strip.scrollWidth - strip.clientWidth - left;
  // Нарастание за первые 36 пикселей, с учётом упругой прокрутки Safari.
  const alpha = distance => 1 - Math.min(1, Math.max(0, distance / 36));
  strip.style.setProperty('--left-alpha', alpha(left));
  strip.style.setProperty('--right-alpha', alpha(right));
}

function sizeMobileGrid() {
  const bottom = document.getElementById('col-bottom');
  const grid = document.getElementById('grid-mobile');
  if (!bottom.clientHeight) return;
  const css = getComputedStyle(grid);
  const height = bottom.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
  const width = Math.max(1, Math.round(height * CONFIG.photoAspect));
  const oldWidth = parseFloat(grid.style.gridAutoColumns);
  if (width === oldWidth) return;

  // Оставляем на месте видимую миниатюру, когда меняется высота Safari.
  const gap = parseFloat(css.columnGap);
  const position = oldWidth ? bottom.scrollLeft / (oldWidth + gap) : 0;
  grid.style.gridAutoColumns = width + 'px';
  bottom.scrollLeft = position * (width + gap);
}

function buildMobileGrid() {
  const gridEl = document.getElementById('grid-mobile');
  gridEl.innerHTML = '';
  sizeMobileGrid();
  const indices = getShuffledIndices();

  cellsMobile = indices.map(photoNum => {
    const cell = createCell(photoNum);
    gridEl.appendChild(cell);
    return cell;
  });
  updateStripEdges();
}

/* ============================================
   МОБИЛЬНЫЕ СОБЫТИЯ — тап меняет фото
   ============================================ */
function animateSelection(cell, touch) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // scale работает независимо от transform при наведении и выборе.
  cell.animate([
    { scale: '1', easing: 'ease-in-out' },
    { scale: touch ? '0.97' : '0.96', offset: 0.36, easing: 'ease-in-out' },
    { scale: touch ? '1.002' : '1.005', offset: 0.8, easing: 'ease-in-out' },
    { scale: '1' },
  ], { duration: touch ? 290 : 350 });
}

function attachMobileEvents() {
  const colBottom = document.getElementById('col-bottom');
  let activeCell  = null;
  colBottom.addEventListener('scroll', updateStripEdges, { passive: true });

  colBottom.addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell) return;

    if (activeCell) activeCell.classList.remove('is-active');
    activeCell = cell;
    animateSelection(cell, true);
    cell.classList.add('is-active');

    showPerson(parseInt(cell.dataset.num));
  });
}

/* ============================================
   МОБИЛЬНАЯ АНИМАЦИЯ СЕТКИ
   IntersectionObserver по горизонтальному скроллу
   ============================================ */
let observerMobile = null;

function animateMobileGrid() {
  if (observerMobile) observerMobile.disconnect();

  const colBottom = document.getElementById('col-bottom');
  observerMobile  = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      loadAndRevealCell(entry.target);
      observerMobile.unobserve(entry.target);
    });
    // rootMargin по горизонтали — грузим заранее при скролле ленты
  }, { root: colBottom, rootMargin: '0px 400px', threshold: 0.1 });

  cellsMobile.forEach(cell => observerMobile.observe(cell));
}

/* ============================================
   Смена кадра после загрузки
   ============================================ */
const photoState = document.getElementById('photo-state');
function setPhotoState(state) {
  photoState.hidden = state === 'ready';
  photoState.disabled = state !== 'error';
  photoState.setAttribute('aria-label', state === 'error' ? 'Загрузить фото повторно' : 'Загрузка фото');
  captionName.style.visibility = photoState.hidden ? '' : 'hidden';
}

photoState.onclick = () => {
  if (isMobile()) {
    const img = document.querySelectorAll('.carousel-slide img')[currentSeriesIdx];
    img.dataset.state = 'loading';
    setPhotoState('loading');
    img.src = img.dataset.photo;
  } else {
    showPhotoSrc(currentSeries[currentSeriesIdx]);
  }
};

function showPhotoSrc(src) {
  setPhotoState('loading');
  const next = layerBot;
  next.onload = () => {
    next.onload = next.onerror = null;
    next.style.opacity = '0';
    if (!isMobile()) setPhotoState('ready');
    next.style.zIndex = '2';
    layerTop.style.zIndex = '1';
    layerTop.alt = '';
    [layerTop, layerBot] = [next, layerTop];
    gsap.to(next, { opacity: 1, duration: 0.16, ease: 'power2.out' });
  };
  next.onerror = () => {
    next.onload = next.onerror = null;
    layerTop.style.opacity = '0';
    next.style.opacity = '0';
    if (!isMobile()) setPhotoState('error');
  };
  gsap.killTweensOf(next);
  next.style.opacity = '0';
  next.alt = photoAlt(currentPersonId, currentSeriesIdx);
  next.src = src;
}

/* ============================================
   ОБНОВИТЬ ПОДПИСЬ ПОД ФОТО
   ============================================ */
function updateCaption(name, day) {
  const dayNum    = document.getElementById('caption-day-num');
  const dayTotal  = document.getElementById('caption-day-total');
  const captionDay = document.getElementById('caption-day');

  gsap.killTweensOf([captionName, captionDay]);
  for (const label of [captionName, captionDay]) {
    label.style.opacity = '1';
    label.style.transform = '';
  }
  if (captionName.textContent === name &&
      dayNum.textContent === `${day}/`) return;

  const targets = [captionName, captionDay];
  gsap.to(targets, {
    opacity: 0, y: 4, duration: 0.15, ease: 'power2.in',
    onComplete: () => {
      if (day !== currentPersonId) return;
      captionName.textContent = name;
      dayNum.textContent      = `${day}/`;
      dayTotal.textContent    = '365';
      gsap.to(targets, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out' });
    }
  });
}

/* ============================================
   ПОКАЗАТЬ ЧЕЛОВЕКА — главная функция
   Устанавливает серию, показывает первое фото
   ============================================ */
function showPerson(personId, index = 0) {
  const person = PEOPLE_DATA[personId];
  if (!person) return;
  notice();
  currentPersonId = personId;
  currentSeries = person.series;
  currentSeriesIdx = index;
  updateCaption(person.name, personId);
  if (isMobile()) buildCarousel(currentSeries, index);
  else showPhotoSrc(currentSeries[index]);
  updateSeriesIndicator();
}

/* ============================================
   ИНДИКАТОР СЕРИИ — точки под фото
   Показывает сколько фото в серии и какое сейчас
   ============================================ */
function updateSeriesIndicator(updateAddress = true) {
  if (updateAddress) syncLink();
  if (isMobile()) loadNearbySlides();
  const indicator = document.getElementById('series-indicator');
  if (!indicator) return;

  const dots = indicator.querySelectorAll('.series-dot');

  // Если точек столько же — просто переключаем активную
  if (dots.length === currentSeries.length) {
    dots.forEach((dot, i) =>
      dot.classList.toggle('is-active', i === currentSeriesIdx)
    );
    return;
  }

  // Иначе — перестраиваем точки
  gsap.killTweensOf(indicator);
  indicator.style.opacity = '0';
  indicator.innerHTML     = '';

  if (currentSeries.length <= 1) return;

  currentSeries.forEach((_, i) => {
    const dot = document.createElement('span');
    dot.className = 'series-dot' + (i === currentSeriesIdx ? ' is-active' : '');
    indicator.appendChild(dot);
  });

  gsap.to(indicator, {
    opacity: 1,
    duration: 0.2,
    delay: isFirstLoad ? 0.45 : 0.05,
    ease: 'power2.out',
    onComplete: () => { isFirstLoad = false; }
  });
}

/* ============================================
   ШАГ ПО СЕРИИ — общий для клика, тачпада,
   свайпа и стрелок; всегда по кругу
   ============================================ */
function stepSeries(dir) {
  if (currentSeries.length <= 1) return;
  notice();
  const n = currentSeries.length;
  currentSeriesIdx = (currentSeriesIdx + dir + n) % n;

  // Мобильная раскладка: двигаем карусель, а не скрытый crossfade
  if (isMobile()) {
    positionCarousel(currentSeriesIdx, true);
  } else {
    showPhotoSrc(currentSeries[currentSeriesIdx]);
  }
  updateSeriesIndicator();
}

function setupScrubbing() {
  const scrubOverlay = document.getElementById('scrub-overlay');
  if (!scrubOverlay) return;

  // Десктоп: клик по фото — следующее в серии
  scrubOverlay.addEventListener('click', () => stepSeries(1));

  // Десктоп: горизонтальный свайп тачпадом
  let accumX = 0;
  scrubOverlay.addEventListener('wheel', (e) => {
    if (currentSeries.length <= 1) return;
    e.preventDefault();
    accumX += e.deltaX;
    if (Math.abs(accumX) < 40) return;
    const dir = accumX > 0 ? 1 : -1;
    accumX = 0;
    stepSeries(dir);
  }, { passive: false });

  // Планшет в десктопной раскладке: свайп пальцем — переключение при отпускании
  let touchStartX   = null;
  let touchStartY   = null;
  let swipeIsHoriz  = false;

  scrubOverlay.addEventListener('touchstart', (e) => {
    touchStartX  = e.touches[0].clientX;
    touchStartY  = e.touches[0].clientY;
    swipeIsHoriz = false;
  }, { passive: true });

  scrubOverlay.addEventListener('touchmove', (e) => {
    if (touchStartX === null) return;
    const dx = Math.abs(e.touches[0].clientX - touchStartX);
    const dy = Math.abs(e.touches[0].clientY - touchStartY);
    if (dx > dy + 5) {
      swipeIsHoriz = true;
      e.preventDefault(); // не скроллим страницу при горизонтальном свайпе
    }
  }, { passive: false });

  scrubOverlay.addEventListener('touchend', (e) => {
    if (touchStartX === null || !swipeIsHoriz || currentSeries.length <= 1) {
      touchStartX = null;
      return;
    }
    const deltaX = touchStartX - e.changedTouches[0].clientX;
    touchStartX  = null;
    swipeIsHoriz = false;
    if (Math.abs(deltaX) < 50) return; // слишком короткий — игнорируем
    stepSeries(deltaX > 0 ? 1 : -1);
  }, { passive: true });
}

/* ============================================
   КЛАВИАТУРА — стрелки листают серию,
   Enter/пробел на ячейке открывает человека
   ============================================ */
function setupKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (about.open) return;
    const cell = e.target.closest && e.target.closest('.cell');
    if (cell && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      document.querySelectorAll('.cell.is-active')
        .forEach(c => c.classList.remove('is-active'));
      cell.classList.add('is-active');
      showPerson(parseInt(cell.dataset.num));
      return;
    }

    if (e.key === 'ArrowRight') stepSeries(1);
    if (e.key === 'ArrowLeft')  stepSeries(-1);
  });

  // Фокус с клавиатуры на ещё не показанной ячейке — показываем её
  document.addEventListener('focusin', (e) => {
    if (about.open) return;
    const cell = e.target.closest && e.target.closest('.cell');
    if (cell) loadAndRevealCell(cell);
  });
}

/* ============================================
   СОБЫТИЯ НА ЯЧЕЙКАХ
   Hover с задержкой + клик
   ============================================ */
function attachEventsBoth() {
  let hoverTimer = null;
  let lastCell   = null;

  function attachToColumn(col) {

    col.addEventListener('pointermove', (e) => {
      // На таче (iPad в десктопной раскладке) hover-задержка
      // не нужна — работает обычный тап через click
      if (e.pointerType === 'touch') return;

      const cell = e.target.closest('.cell');
      if (cell === lastCell) return;

      if (lastCell) {
        lastCell.classList.remove('is-active');
        clearTimeout(hoverTimer);
      }

      lastCell = cell;
      if (!cell) return;

      cell.classList.add('is-active');


      hoverTimer = setTimeout(() => {
        if (!about.open && lastCell === cell) showPerson(parseInt(cell.dataset.num));
      }, CONFIG.hoverDelay);
    });

    col.addEventListener('pointerleave', () => {
      if (lastCell) {
        lastCell.classList.remove('is-active');
        lastCell = null;
      }
      clearTimeout(hoverTimer);
    });

    col.addEventListener('click', (e) => {
      const cell = e.target.closest('.cell');
      if (!cell) return;
      clearTimeout(hoverTimer);
      animateSelection(cell, e.pointerType === 'touch');
      showPerson(parseInt(cell.dataset.num));
    });
  }

  attachToColumn(colLeft);
  attachToColumn(colRight);
}

/* ============================================
   ПОЯВЛЕНИЕ ЯЧЕЙКИ — анимация scale
   ============================================ */
function revealCell(cell) {
  if (!cell.classList.contains('cell-hidden')) return;
  cell.classList.remove('cell-hidden');
  cell.classList.add('cell-visible');
}

/* ============================================
   ЗАГРУЗКА И ПОЯВЛЕНИЕ ЯЧЕЙКИ
   Сначала грузит картинку, потом показывает
   ============================================ */
function loadAndRevealCell(cell) {
  return new Promise((resolve) => {
    const img = cell.querySelector('img');

    // Уже загружена — сразу показываем
    if (img.src && img.complete && img.naturalWidth > 0) {
      revealCell(cell);
      resolve();
      return;
    }

    img.src = cell.dataset.src;
    img.decode()
      .then(() => { revealCell(cell); resolve(); })
      .catch(() => { revealCell(cell); resolve(); });
  });
}

/* ============================================
   ВОЛНОВОЙ ИНДЕКС ДЛЯ ПРАВОЙ СЕТКИ
   Считает порядок появления справа налево
   ============================================ */
function getWaveIndex(cell) {
  const cols  = 5;
  const cellW = parseFloat(cell.style.width)  + CONFIG.cellGap;
  const cellH = parseFloat(cell.style.height) + CONFIG.cellGap;
  const col   = Math.round(parseFloat(cell.style.left) / cellW);
  const row   = Math.round(parseFloat(cell.style.top)  / cellH);
  return row * cols + (cols - 1 - col);
}

/* ============================================
   АНИМАЦИЯ ПЕРВОГО ЭКРАНА
   Левая — сверху вниз, правая — волной справа
   ============================================ */
function animateGrids() {
  const vh       = window.innerHeight;
  const gridLeft  = document.getElementById('grid-left');
  const gridRight = document.getElementById('grid-right');

  // Только ячейки в зоне видимости
  const visibleLeft = Array.from(gridLeft.querySelectorAll('.cell'))
    .filter(c => parseFloat(c.style.top) < vh);
  const visibleRight = Array.from(gridRight.querySelectorAll('.cell'))
    .filter(c => parseFloat(c.style.top) < vh);

  // Сортировка — сверху вниз, слева направо
  const sortTopDown = cells =>
    [...cells].sort((a, b) => {
      const d = parseFloat(a.style.top) - parseFloat(b.style.top);
      return d !== 0 ? d : parseFloat(a.style.left) - parseFloat(b.style.left);
    });

  // Сортировка — волна справа налево
  const sortByWave = cells =>
    [...cells].sort((a, b) => getWaveIndex(a) - getWaveIndex(b));

  // Запускаем с задержкой между ячейками
  const launch = (cells, startDelay) =>
    cells.forEach((cell, i) =>
      setTimeout(
        () => loadAndRevealCell(cell),
        startDelay + i * CONFIG.stepDelay
      )
    );

  launch(sortTopDown(visibleLeft),  0);
  launch(sortByWave(visibleRight),  CONFIG.stepDelay * 5);
}

/* ============================================
   SCROLL-АНИМАЦИЯ
   Ячейки появляются по строкам при скролле
   ============================================ */
function setupScrollAnimation(scrollEl, cells) {
  const rowMap = new Map();

  // Группируем ячейки по строкам
  cells.forEach(cell => {
    const cellH = parseFloat(cell.style.height) + CONFIG.cellGap;
    const row   = Math.round(parseFloat(cell.style.top) / cellH);
    if (!rowMap.has(row)) rowMap.set(row, []);
    rowMap.get(row).push(cell);
  });

  // Триггер — крайняя правая ячейка каждой строки
  const triggers = new Map();
  rowMap.forEach(rowCells => {
    const sorted = [...rowCells].sort(
      (a, b) => parseFloat(b.style.left) - parseFloat(a.style.left)
    );
    triggers.set(sorted[0], rowCells);
  });

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;

      const rowCells = triggers.get(entry.target);
      if (!rowCells) return;

      // Появление справа налево с задержкой
      [...rowCells]
        .sort((a, b) => parseFloat(b.style.left) - parseFloat(a.style.left))
        .forEach((cell, i) =>
          setTimeout(() => loadAndRevealCell(cell), i * CONFIG.scrollDelay)
        );

      observer.unobserve(entry.target);
    });
    // rootMargin 400px — грузим заранее, до входа в зону видимости
  }, { root: scrollEl, rootMargin: '400px 0px', threshold: 0.1 });

  // Наблюдаем только за ячейками ниже экрана
  triggers.forEach((_, triggerCell) => {
    if (parseFloat(triggerCell.style.top) >= window.innerHeight)
      observer.observe(triggerCell);
  });

  return observer;
}

/* ============================================
   ЗАПУСТИТЬ SCROLL-АНИМАЦИЮ ДЛЯ ОБЕИХ СТОРОН
   ============================================ */
function setupScrollBoth() {
  if (observerLeft)  observerLeft.disconnect();
  if (observerRight) observerRight.disconnect();

  const gridLeft  = document.getElementById('grid-left');
  const gridRight = document.getElementById('grid-right');

  observerLeft = setupScrollAnimation(
    colLeft,  Array.from(gridLeft.querySelectorAll('.cell'))
  );
  observerRight = setupScrollAnimation(
    colRight, Array.from(gridRight.querySelectorAll('.cell'))
  );
}

/* ============================================
   СТАРТОВОЕ ФОТО В ЦЕНТРЕ
   ============================================ */
function loadFeaturedPhoto() {
  return new Promise(resolve => {
    // Прямая ссылка имеет приоритет над случайным выбором
    const { id: num, index } = readLink() || { id: randomPersonId(), index: 0 };

    currentPersonId  = num;
    currentSeries    = PEOPLE_DATA[num].series;
    currentSeriesIdx = index;

    captionName.textContent = PEOPLE_DATA[num].name;
    document.getElementById('caption-day-num').textContent   = `${num}/`;
    document.getElementById('caption-day-total').textContent = '365';

    // Мобайл: строим карусель, crossfade не нужен
    if (isMobile()) {
      buildCarousel(currentSeries, index);
      updateSeriesIndicator(Boolean(location.hash));
      resolve();
      return;
    }

    // Десктоп: crossfade слои
    layerTop.style.opacity = '0';
    layerTop.style.zIndex  = '2';
    layerBot.style.zIndex  = '1';

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setPhotoState('ready');
      layerTop.onload = layerTop.onerror = null;
      layerTop.style.opacity = '1';
      updateSeriesIndicator(Boolean(location.hash));
      resolve();
    };

    setPhotoState('loading');
    layerTop.onload  = finish;
    layerTop.onerror = () => { finish(); layerTop.style.opacity = '0'; setPhotoState('error'); };
    layerTop.src     = currentSeries[index];
    layerTop.alt     = photoAlt(num, index);

    if (layerTop.complete && layerTop.naturalWidth > 0) finish();
  });
}

/* ============================================
   ОТКРЫТИЕ ШТОРОК НА ЦЕНТРАЛЬНОМ ФОТО
   ============================================ */
function animateFeaturedOpen(onComplete) {
  const mobile = isMobile();
  const delay  = mobile ? 0.1 : 0.7;

  if (!mobile) {
    featuredWrap.classList.add('is-revealed');
    setTimeout(() => featuredEl.classList.add('is-open'), 100);
  }

  gsap.fromTo(
    document.getElementById('featured-footer'),
    { opacity: 0, y: 6 },
    { opacity: 1, y: 0, duration: 0.5, delay: mobile ? 0.2 : 0.9, ease: 'power2.out' }
  );

  gsap.fromTo(logoLeft,
    { opacity: 0, y: -8 },
    { opacity: 1, y: 0, duration: 0.6, delay, ease: 'power2.out' }
  );

  gsap.fromTo(logoRight,
    { opacity: 0, y: 8 },
    { opacity: 1, y: 0, duration: 0.6, delay, ease: 'power2.out' }
  );

  setTimeout(() => { if (onComplete) onComplete(); }, mobile ? 500 : 1200);
}

/* ============================================
   RESIZE — пересчёт при изменении окна
   ============================================ */
let resizeTimer   = null;
let lastViewportW = window.innerWidth;

function handleResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    // На мобиле высота прыгает при сворачивании браузерного бара —
    // пересобираем только если изменилась ширина (поворот экрана)
    const widthChanged = window.innerWidth !== lastViewportW;
    if (isMobile() && !widthChanged) return;
    lastViewportW = window.innerWidth;

    applyLayout(); // на мобайле пересоздаёт карусель если серия есть
    if (isMobile()) {
      buildMobileGrid();   // сетка ПОСЛЕ карусели — offsetHeight корректный
      animateMobileGrid();
    } else {
      // Если пришли с мобильной раскладки — crossfade-слои пустые
      // или устарели, шторки закрыты. Ставим текущее фото на верхний слой.
      // getAttribute, а не .src: пустой .src возвращает URL страницы
      const src = currentSeries[currentSeriesIdx];
      if (src && layerTop.getAttribute('src') !== src) {
        if (gsap.killTweensOf) gsap.killTweensOf(layerTop);
        layerBot.onload = layerBot.onerror = null;
        showPhotoSrc(src);
      }
      featuredWrap.classList.add('is-revealed');
      featuredEl.classList.add('is-open');
      setupScrollBoth();
      animateGrids();
    }
  }, 200);
}

/* ============================================
   КАРУСЕЛЬ — расчёт размеров
   ============================================ */
function getCarouselMetrics() {
  const vw      = window.innerWidth;
  // Высота видимой части окна при построении карусели
  const appH    = document.getElementById('app').offsetHeight || window.innerHeight;
  const maxH    = Math.round(appH * 0.66);
  const vwRatio = vw <= 480 ? 0.94 : 0.76;
  let slideW = Math.round(vw * vwRatio);
  let slideH = Math.ceil(slideW / CONFIG.featuredAspect);
  if (slideH > maxH) { slideH = maxH; slideW = Math.floor(slideH * CONFIG.featuredAspect); }
  return { slideW, slideH, gap: 16 };
}

/* ============================================
   КАРУСЕЛЬ — строим слайды (нативный scroll-snap)
   Outer имеет точную ширину слайда — браузер
   сам центрирует и обеспечивает резину на краях
   ============================================ */
function buildCarousel(series, idx) {
  const { slideW, slideH, gap } = getCarouselMetrics();
  const outer = document.getElementById('carousel-outer');

  outer.style.width  = slideW + 'px';
  outer.style.height = slideH + 'px';
  outer.style.gap    = gap + 'px';
  outer.innerHTML    = '';

  series.forEach((src, i) => {
    const slide       = document.createElement('div');
    slide.className   = 'carousel-slide';
    slide.style.width  = slideW + 'px';
    slide.style.height = slideH + 'px';
    const img         = document.createElement('img');
    img.dataset.photo = src;
    img.dataset.state = 'loading';
    const settle = state => {
      img.dataset.state = state;
      if (img.isConnected && isMobile() && currentSeriesIdx === i) setPhotoState(state);
    };
    img.onload = () => settle('ready');
    img.onerror = () => settle('error');
    img.alt = photoAlt(currentPersonId, i);
    slide.appendChild(img);
    outer.appendChild(slide);
  });

  // Логотипы и подпись выравниваем по ширине фото
  const footer  = document.getElementById('featured-footer');
  const logoHdr = document.getElementById('logos-header');
  footer.style.width  = slideW + 'px';
  footer.style.margin = '6px auto 0';
  logoHdr.style.width = slideW + 'px';

  outer.scrollLeft = idx * (slideW + gap);
  loadNearbySlides();
}

function loadNearbySlides() {
  document.querySelectorAll('.carousel-slide img').forEach((img, i) => {
    if (Math.abs(i - currentSeriesIdx) <= 1 && !img.src) img.src = img.dataset.photo;
    if (i === currentSeriesIdx) setPhotoState(img.dataset.state);
  });
}

/* ============================================
   КАРУСЕЛЬ — прокрутить к слайду
   ============================================ */
function positionCarousel(idx, animate) {
  const outer = document.getElementById('carousel-outer');
  if (!outer) return;
  const { slideW, gap } = getCarouselMetrics();
  const target = idx * (slideW + gap);
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    outer.scrollTo({ left: target, behavior: 'smooth' });
  } else {
    outer.scrollLeft = target;
  }
}

/* ============================================
   КАРУСЕЛЬ — синхронизируем индикатор со скроллом
   ============================================ */
function setupCarouselScroll() {
  const outer = document.getElementById('carousel-outer');
  if (!outer || outer._scrollReady) return;
  outer._scrollReady = true;

  let timer = null;
  outer.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!isMobile()) return;
      const { slideW, gap } = getCarouselMetrics();
      const newIdx = Math.max(0, Math.min(
        currentSeries.length - 1,
        Math.round(outer.scrollLeft / (slideW + gap))
      ));
      if (newIdx !== currentSeriesIdx) {
        notice();
        currentSeriesIdx = newIdx;
        updateSeriesIndicator();
      }
    }, 80);
  }, { passive: true });

  // Тап по фото — следующий слайд (по кругу).
  // После свайпа click не срабатывает, конфликта со скроллом нет
  outer.addEventListener('click', () => stepSeries(1));
}

/* ============================================
   ИНИЦИАЛИЗАЦИЯ — главная функция запуска
   ============================================ */
async function init() {
  // Системное «уменьшить движение» — ускоряем GSAP-анимации до мгновенных
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    gsap.globalTimeline.timeScale(100);
  }

  statusBox.querySelector('button').onclick = () => location.reload();
  try {
    await loadRealData();
  } catch {
    notice('Не удалось загрузить портреты.', true);
    return;
  }
  applyLayout();
  await loadFeaturedPhoto();
  window.addEventListener('hashchange', () => {
    const link = readLink();
    if (link) showPerson(link.id, link.index);
    else syncLink();
  });

  // На мобайле сетку строим ПОСЛЕ карусели (нужен корректный offsetHeight col-bottom)
  if (isMobile()) buildMobileGrid();

  animateFeaturedOpen(() => {
    if (isMobile()) {
      animateMobileGrid();
    } else {
      animateGrids();
      setupScrollBoth();
    }
  });

  // Все обработчики через делегирование на контейнеры —
  // вешаем сразу оба набора, чтобы переход через брейкпоинт
  // (resize через 900px) не оставлял UI без событий
  attachEventsBoth();
  attachMobileEvents();
  setupCarouselScroll();

  setupScrubbing();
  setupKeyboard();
  // При смене высоты Safari сохраняем текущий кадр и позицию ленты.
  new ResizeObserver(() => {
    if (!isMobile() || window.innerWidth !== lastViewportW) return;
    const outer = document.getElementById('carousel-outer');
    const { slideW, slideH } = getCarouselMetrics();
    if (outer.offsetWidth !== slideW || outer.offsetHeight !== slideH) {
      buildCarousel(currentSeries, currentSeriesIdx);
    }
  }).observe(document.getElementById('app'));
  new ResizeObserver(() => {
    sizeMobileGrid();
    updateStripEdges();
  }).observe(document.getElementById('col-bottom'));
  window.addEventListener('resize', handleResize);
}

/* ============================================
   ЗАПУСК
   ============================================ */
const about = document.getElementById('about');
document.getElementById('about-open').onclick = () => about.showModal();
about.addEventListener('click', event => {
  if (event.target === about) about.close();
});
document.addEventListener('DOMContentLoaded', init);