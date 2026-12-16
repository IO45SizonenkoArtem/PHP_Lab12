/**
 * WeekdayChart — стовпчикова діаграма «тривалість тренувань за днями тижня» на Canvas.
 *
 * Дані беруться з масиву об'єктів застосунку (практикум 11), а не захардкоджені:
 * для кожного тренування читаємо дату та тривалість у хвилинах, сумуємо за днями тижня
 * і малюємо стовпці через ctx.fillRect() у циклі.
 *
 * Анімація: стовпці плавно «виростають» до нових значень у циклі requestAnimationFrame
 * (кожен кадр: оновити стан → clearRect → перемалювати). Коли значення досягли цілі,
 * цикл сам зупиняється — зайвих кадрів немає.
 *
 * Використання:
 *   const chart = WeekdayChart.create(canvas, {
 *     getDate:     (w) => w.date,        // як отримати дату з об'єкта тренування
 *     getDuration: (w) => w.durationMin  // як отримати тривалість (хв)
 *   });
 *   chart.update(workouts);  // перерахувати і анімувати до нових значень
 *   chart.replay();          // програти анімацію ще раз
 *   chart.destroy();         // зупинити анімацію і зняти обробники
 */
(function (global) {
  'use strict';

  const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
  const WEEKDAYS_FULL = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота', 'Неділя'];

  const COLORS = {
    bar: '#2f7d32',
    barHover: '#1b5e20',
    grid: '#d9d9d9',
    axis: '#8a8a8a',
    text: '#333333',
    muted: '#666666',
    tooltipBg: 'rgba(33, 33, 33, 0.92)',
    tooltipText: '#ffffff'
  };
  const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const ANIMATION_MS = 700;
  const PADDING = { top: 28, right: 16, bottom: 36, left: 52 };
  const GRID_STEPS = [15, 30, 60, 120, 240, 480, 1200, 3000, 6000]; // можливі кроки горизонтальної сітки, хв

  // ---------- Робота з даними ----------

  /** Перетворює значення дати на Date. Рядок YYYY-MM-DD розбираємо вручну (без зсуву часових поясів). */
  function parseDate(value) {
    if (value instanceof Date) return isNaN(value) ? null : value;
    if (typeof value === 'number') {
      const d = new Date(value);
      return isNaN(d) ? null : d;
    }
    if (typeof value !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
    return isNaN(d) ? null : d;
  }

  /** Сумує тривалість тренувань за днями тижня (0 — понеділок … 6 — неділя). */
  function aggregateByWeekday(workouts, getDate, getDuration) {
    const minutes = new Array(7).fill(0);
    const counts = new Array(7).fill(0);

    for (const workout of workouts) {
      const date = parseDate(getDate(workout));
      const duration = Number(getDuration(workout));
      if (!date || !Number.isFinite(duration) || duration <= 0) continue; // пропускаємо некоректні записи

      const day = (date.getDay() + 6) % 7; // getDay(): 0 = неділя → робимо 0 = понеділок
      minutes[day] += duration;
      counts[day] += 1;
    }

    const total = minutes.reduce((sum, v) => sum + v, 0);
    return { minutes, counts, total };
  }

  /** Підбирає «гарну» верхню межу осі Y та крок сітки (не більше ~5 ліній). */
  function niceAxis(maxValue) {
    const max = Math.max(maxValue, 15);
    const step = GRID_STEPS.find((s) => max / s <= 5) || Math.ceil(max / 5 / 60) * 60;
    return { step, max: Math.ceil(max / step) * step };
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function describe(agg) {
    if (agg.total === 0) return 'Діаграма порожня: немає тренувань для відображення.';
    const parts = WEEKDAYS_SHORT.map((name, i) => `${name} — ${agg.minutes[i]} хв`);
    return `Тривалість тренувань за днями тижня: ${parts.join(', ')}.`;
  }

  // ---------- Діаграма ----------

  function create(canvas, options) {
    const opts = Object.assign(
      { getDate: (w) => w.date, getDuration: (w) => w.durationMin },
      options
    );
    const ctx = canvas.getContext('2d');

    // Логічні розміри беремо з атрибутів width/height елемента <canvas>.
    const W = canvas.width;
    const H = canvas.height;

    // Чіткість на екранах з високою щільністю пікселів: збільшуємо буфер, малюємо в логічних координатах.
    const dpr = global.devicePixelRatio || 1;
    if (dpr !== 1) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    canvas.style.maxWidth = W + 'px';

    const plot = {
      x: PADDING.left,
      y: PADDING.top,
      w: W - PADDING.left - PADDING.right,
      h: H - PADDING.top - PADDING.bottom
    };
    const slotW = plot.w / 7;
    const barW = slotW * 0.55;

    const zeros = () => new Array(7).fill(0);
    let target = { minutes: zeros(), counts: zeros(), total: 0, axisMax: 15, step: 15 }; // «куди анімуємо»
    let view = { values: zeros(), axisMax: 15 };                                          // «що зараз на екрані»
    let hover = -1;
    let rafId = null;

    // ---------- Малювання одного кадру ----------

    function drawGrid() {
      ctx.save();
      ctx.font = FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 1;

      // Лінії сітки та підписи осі Y; показуємо лише ті, що влізають і в поточну, і в цільову вісь
      const limit = Math.min(view.axisMax, target.axisMax) + 0.001;
      for (let v = 0; v <= limit; v += target.step) {
        const y = Math.round(plot.y + plot.h - (v / view.axisMax) * plot.h) + 0.5;
        ctx.strokeStyle = v === 0 ? COLORS.axis : COLORS.grid;
        ctx.beginPath();
        ctx.moveTo(plot.x, y);
        ctx.lineTo(plot.x + plot.w, y);
        ctx.stroke();
        ctx.fillStyle = COLORS.muted;
        ctx.fillText(String(v), plot.x - 8, y);
      }
      ctx.fillText('хв', plot.x - 8, plot.y - 14);
      ctx.restore();
    }

    function drawBars() {
      ctx.save();
      ctx.font = FONT;
      ctx.textAlign = 'center';

      for (let i = 0; i < 7; i++) {
        const value = view.values[i];
        const barH = Math.max(0, (value / view.axisMax) * plot.h);
        const x = plot.x + i * slotW + (slotW - barW) / 2;
        const y = plot.y + plot.h - barH;

        // Сам стовпець
        ctx.fillStyle = i === hover ? COLORS.barHover : COLORS.bar;
        ctx.fillRect(x, y, barW, barH);

        // Підпис дня тижня під віссю
        ctx.fillStyle = COLORS.text;
        ctx.textBaseline = 'top';
        ctx.fillText(WEEKDAYS_SHORT[i], x + barW / 2, plot.y + plot.h + 10);

        // Значення над стовпцем
        if (value >= 1) {
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(Math.round(value)), x + barW / 2, y - 4);
        }
      }
      ctx.restore();
    }

    function drawTooltip() {
      const i = hover;
      const lines = [WEEKDAYS_FULL[i], `${Math.round(target.minutes[i])} хв · тренувань: ${target.counts[i]}`];

      ctx.save();
      ctx.font = FONT;
      const boxW = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 16;
      const boxH = 40;
      const barCenter = plot.x + i * slotW + slotW / 2;
      const barTop = plot.y + plot.h - (view.values[i] / view.axisMax) * plot.h;

      const x = Math.max(4, Math.min(W - boxW - 4, barCenter - boxW / 2));
      const y = Math.max(2, barTop - boxH - 22);

      ctx.fillStyle = COLORS.tooltipBg;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.fillStyle = COLORS.tooltipText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(lines[0], x + 8, y + 12);
      ctx.fillText(lines[1], x + 8, y + 28);
      ctx.restore();
    }

    function drawEmpty() {
      ctx.save();
      ctx.font = '14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = COLORS.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Немає тренувань для відображення', plot.x + plot.w / 2, plot.y + plot.h / 2);
      ctx.restore();
    }

    function draw() {
      ctx.clearRect(0, 0, W, H); // обов'язково очищаємо кадр, інакше малюнки накладаються
      drawGrid();
      drawBars();
      if (target.total === 0) drawEmpty();
      if (hover >= 0 && target.total > 0) drawTooltip(); // підказка лише коли є що показувати
    }

    // ---------- Цикл анімації ----------

    function animate() {
      cancelAnimationFrame(rafId); // не допускаємо двох паралельних циклів
      rafId = null;

      const reduceMotion =
        global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {
        view = { values: target.minutes.slice(), axisMax: target.axisMax };
        draw();
        return;
      }

      const from = { values: view.values.slice(), axisMax: view.axisMax };
      let startTime = null;

      function frame(timestamp) {
        if (startTime === null) startTime = timestamp;
        const progress = Math.min((timestamp - startTime) / ANIMATION_MS, 1);
        const k = easeOutCubic(progress);

        // 1) оновити стан
        view.values = from.values.map((v, i) => v + (target.minutes[i] - v) * k);
        view.axisMax = from.axisMax + (target.axisMax - from.axisMax) * k;
        // 2) перемалювати кадр
        draw();
        // 3) продовжити, поки не дійшли до цілі; потім цикл зупиняється сам
        rafId = progress < 1 ? requestAnimationFrame(frame) : null;
      }
      rafId = requestAnimationFrame(frame);
    }

    // ---------- Взаємодія мишею / дотиком ----------

    function indexAt(event) {
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * (W / rect.width);
      const y = (event.clientY - rect.top) * (H / rect.height);
      const inside = x >= plot.x && x < plot.x + plot.w && y >= plot.y && y <= plot.y + plot.h + PADDING.bottom;
      return inside ? Math.floor((x - plot.x) / slotW) : -1;
    }

    function setHover(index) {
      if (index === hover) return;
      hover = index;
      canvas.style.cursor = index >= 0 ? 'pointer' : 'default';
      if (rafId === null) draw(); // під час анімації кадр і так перемальовується
    }

    const onMove = (event) => setHover(indexAt(event));
    const onLeave = () => setHover(-1);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);

    // ---------- Публічний API ----------

    function update(workouts) {
      const agg = aggregateByWeekday(workouts, opts.getDate, opts.getDuration);
      const axis = niceAxis(Math.max(...agg.minutes));
      target = { minutes: agg.minutes, counts: agg.counts, total: agg.total, axisMax: axis.max, step: axis.step };
      canvas.setAttribute('aria-label', describe(agg));
      animate();
      return agg;
    }

    function replay() {
      view = { values: zeros(), axisMax: target.axisMax };
      animate();
    }

    function destroy() {
      cancelAnimationFrame(rafId);
      rafId = null;
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
    }

    draw(); // порожній початковий стан
    return { update, replay, destroy };
  }

  const api = { create, aggregateByWeekday, niceAxis };
  global.WeekdayChart = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
