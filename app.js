/**
 * Трекер тренувань: дані (localStorage), форма, список і зв'язок з Canvas-діаграмою.
 *
 * Діаграма (chart.js) не має власних даних — після кожної зміни масиву workouts
 * (додавання, видалення, зміна періоду) викликається chart.update(...), і стовпці
 * плавно анімуються до нових значень.
 */
(function () {
  'use strict';

  // ---------- Налаштування під ваші дані з практикуму 11 ----------
  // Якщо у вашому застосунку інші ключ сховища чи назви полів — змініть лише ці рядки.
  const STORAGE_KEY = 'workouts';
  const FIELDS = { date: 'date', duration: 'durationMin', type: 'type' };

  const WEEKDAYS_FULL = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота', 'Неділя'];

  const els = {
    form: document.querySelector('#workout-form'),
    date: document.querySelector('#w-date'),
    type: document.querySelector('#w-type'),
    duration: document.querySelector('#w-duration'),
    error: document.querySelector('#form-error'),
    canvas: document.querySelector('#weekday-chart'),
    summary: document.querySelector('#chart-summary'),
    period: document.querySelector('#period'),
    replay: document.querySelector('#replay'),
    list: document.querySelector('#workout-list'),
    count: document.querySelector('#count'),
    demo: document.querySelector('#demo'),
    clear: document.querySelector('#clear')
  };

  // ---------- Сховище ----------

  function loadWorkouts() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveWorkouts() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workouts));
    } catch (e) {
      // сховище недоступне (приватний режим тощо) — застосунок працює далі, але без збереження
    }
  }

  let workouts = loadWorkouts();

  // ---------- Допоміжні функції ----------

  const pad2 = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  /** Тренування з урахуванням вибраного періоду (для діаграми). */
  function filteredWorkouts() {
    if (els.period.value === 'all') return workouts;
    const from = new Date();
    from.setDate(from.getDate() - (Number(els.period.value) - 1));
    const fromISO = toISO(from);
    return workouts.filter((w) => String(w[FIELDS.date]) >= fromISO); // ISO-дати порівнюються як рядки
  }

  function showError(message) {
    els.error.textContent = message;
  }

  // ---------- Відображення ----------

  function renderList() {
    els.list.textContent = '';
    els.count.textContent = workouts.length ? `(${workouts.length})` : '';

    if (workouts.length === 0) {
      const li = document.createElement('li');
      li.className = 'list__empty';
      li.textContent = 'Поки що немає записів. Додайте тренування або демо-дані.';
      els.list.append(li);
      return;
    }

    const sorted = workouts.slice().sort(
      (a, b) => String(b[FIELDS.date]).localeCompare(String(a[FIELDS.date])) || (b.id || 0) - (a.id || 0)
    );

    for (const w of sorted) {
      const li = document.createElement('li');

      const text = document.createElement('span');
      text.textContent = `${w[FIELDS.date]} · ${w[FIELDS.type]} · ${w[FIELDS.duration]} хв`;

      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Видалити';
      del.dataset.id = String(w.id);

      li.append(text, del);
      els.list.append(li);
    }
  }

  function renderSummary(agg) {
    if (agg.total === 0) {
      els.summary.textContent = 'За вибраний період тренувань немає.';
      return;
    }
    const best = agg.minutes.indexOf(Math.max(...agg.minutes));
    const sessions = agg.counts.reduce((a, b) => a + b, 0);
    const hours = Math.floor(agg.total / 60);
    const mins = agg.total % 60;
    els.summary.textContent =
      `Усього: ${hours} год ${mins} хв, тренувань: ${sessions}. ` +
      `Найактивніший день: ${WEEKDAYS_FULL[best]}.`;
  }

  /** Єдина точка оновлення інтерфейсу: список + діаграма. */
  function render() {
    renderList();
    const agg = chart.update(filteredWorkouts()); // діаграма читає масив і анімується до нових значень
    renderSummary(agg);
  }

  // ---------- Діаграма ----------

  const chart = WeekdayChart.create(els.canvas, {
    getDate: (w) => w[FIELDS.date],
    getDuration: (w) => w[FIELDS.duration]
  });

  // ---------- Обробники подій ----------

  els.form.addEventListener('submit', (event) => {
    event.preventDefault();

    const date = els.date.value;
    const duration = Number(els.duration.value);

    if (!date) {
      showError('Вкажіть дату тренування.');
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 600) {
      showError('Тривалість має бути цілим числом від 1 до 600 хвилин.');
      return;
    }
    showError('');

    workouts.push({
      id: Date.now(),
      [FIELDS.date]: date,
      [FIELDS.type]: els.type.value,
      [FIELDS.duration]: duration
    });
    saveWorkouts();
    render(); // нова дія користувача → діаграма анімується до нових значень
  });

  els.list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    workouts = workouts.filter((w) => String(w.id) !== button.dataset.id);
    saveWorkouts();
    render();
  });

  els.period.addEventListener('change', render);
  els.replay.addEventListener('click', () => chart.replay());

  els.demo.addEventListener('click', () => {
    const types = Array.from(els.type.options, (o) => o.value);
    const now = Date.now();
    for (let i = 0; i < 14; i++) {
      const day = new Date();
      day.setDate(day.getDate() - Math.floor(Math.random() * 28));
      workouts.push({
        id: now + i,
        [FIELDS.date]: toISO(day),
        [FIELDS.type]: types[Math.floor(Math.random() * types.length)],
        [FIELDS.duration]: 20 + Math.floor(Math.random() * 9) * 10
      });
    }
    saveWorkouts();
    render();
  });

  els.clear.addEventListener('click', () => {
    if (workouts.length === 0 || !confirm('Видалити всі записи?')) return;
    workouts = [];
    saveWorkouts();
    render();
  });

  // ---------- Старт ----------

  els.date.value = toISO(new Date());
  render();
})();
