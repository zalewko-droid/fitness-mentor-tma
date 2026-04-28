/**
 * AI Fitness Mentor — Telegram Mini App
 * Vanilla JS, общается с ботом через Telegram.WebApp.sendData()
 */

// ── Telegram WebApp init ──────────────────────────────────────────────────────
const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

// ── State ─────────────────────────────────────────────────────────────────────
const state = {
  workout: null,        // данные тренировки (из initData или mock)
  checkedSets: {},      // { exerciseId: Set<setIndex> }
  timer: {
    duration: 90,       // секунд
    remaining: 90,
    running: false,
    intervalId: null,
  },
  chartInstance: null,
};

// ── Mock данные (пока нет реального API) ─────────────────────────────────────
const MOCK_WORKOUT = {
  id: 1,
  name: "Тренировка груди и трицепса",
  date: new Date().toLocaleDateString("ru-RU"),
  exercises: [
    { id: 1, name: "Жим штанги лёжа",       sets: 4, reps: 8,  weight: 80,  group: "грудь"   },
    { id: 2, name: "Жим гантелей на наклоне", sets: 3, reps: 10, weight: 30,  group: "грудь"   },
    { id: 3, name: "Разводка гантелей",        sets: 3, reps: 12, weight: 20,  group: "грудь"   },
    { id: 4, name: "Трицепсовый блок",         sets: 4, reps: 12, weight: 40,  group: "трицепс" },
    { id: 5, name: "Французский жим",          sets: 3, reps: 10, weight: 30,  group: "трицепс" },
  ],
};

const MOCK_PROGRESS = {
  labels: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
  volume:  [3200, 0, 4100, 0, 3800, 4600, 0],
  done:    [true, false, true, false, true, true, false],
};

// ── Utils ─────────────────────────────────────────────────────────────────────
function showToast(msg, duration = 2000) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), duration);
}

function getTotalSets() {
  if (!state.workout) return 0;
  return state.workout.exercises.reduce((s, e) => s + e.sets, 0);
}

function getCompletedSets() {
  return Object.values(state.checkedSets).reduce((s, set) => s + set.size, 0);
}

function normalizeWorkoutData(data) {
  if (!data || !Array.isArray(data.exercises)) return null;

  return {
    id: data.workout_id,
    name: data.name,
    date: data.date,
    exercises: data.exercises.map(exercise => ({
      id: exercise.id,
      name: exercise.name,
      sets: exercise.sets,
      reps: exercise.reps,
      weight: exercise.weight_kg,
      group: exercise.muscle_group,
      rest_seconds: exercise.rest_seconds,
    })),
  };
}

function getWorkoutFromStartParam() {
  const urlParams = new URLSearchParams(window.location.search);
  const candidates = [
    { source: "tg.initDataUnsafe.start_param", value: tg?.initDataUnsafe?.start_param },
    { source: "url.startapp", value: urlParams.get("startapp") },
  ];

  for (const candidate of candidates) {
    if (!candidate.value) continue;

    console.log(`[TMA] Found payload in ${candidate.source}:`, candidate.value);

    try {
      const decoded = JSON.parse(atob(candidate.value.trim().replace(/ /g, "+")));
      console.log(`[TMA] Decoded workout payload from ${candidate.source}:`, decoded);

      const workout = normalizeWorkoutData(decoded);
      if (workout) {
        return workout;
      }

      console.log(`[TMA] Payload from ${candidate.source} does not contain exercises`);
    } catch (error) {
      console.log(`[TMA] Failed to decode payload from ${candidate.source}:`, error);
    }
  }

  console.log("[TMA] No valid workout payload found, using MOCK_WORKOUT");
  return null;
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
function switchTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".panel").forEach(p => p.classList.toggle("active", p.id === `panel-${name}`));
  if (name === "stats") renderChart();
}

// ── Workout panel ─────────────────────────────────────────────────────────────
function renderWorkout() {
  const workout = state.workout || MOCK_WORKOUT;
  state.workout = workout;

  const container = document.getElementById("exercises-list");
  container.innerHTML = "";

  workout.exercises.forEach(ex => {
    if (!state.checkedSets[ex.id]) state.checkedSets[ex.id] = new Set();

    // Карточка упражнения
    const card = document.createElement("div");
    card.className = "card";

    const header = document.createElement("div");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:10px";
    header.innerHTML = `
      <div>
        <div class="exercise-name">${ex.name}</div>
        <div class="exercise-meta">${ex.sets} подхода × ${ex.reps} повторений @ ${ex.weight} кг</div>
      </div>
      <span class="exercise-group">${ex.group}</span>
    `;
    card.appendChild(header);

    // Сеты
    const setsRow = document.createElement("div");
    setsRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";

    for (let i = 0; i < ex.sets; i++) {
      const setBtn = document.createElement("div");
      setBtn.className = "exercise-checkbox";
      setBtn.dataset.exerciseId = ex.id;
      setBtn.dataset.setIndex = i;
      if (state.checkedSets[ex.id].has(i)) setBtn.classList.add("checked");

      setBtn.addEventListener("click", () => toggleSet(ex.id, i, setBtn));
      setsRow.appendChild(setBtn);
    }
    card.appendChild(setsRow);
    container.appendChild(card);
  });

  updateProgress();
}

function toggleSet(exerciseId, setIndex, el) {
  const sets = state.checkedSets[exerciseId];
  if (sets.has(setIndex)) {
    sets.delete(setIndex);
    el.classList.remove("checked");
  } else {
    sets.add(setIndex);
    el.classList.add("checked");
    showToast("✅ Подход выполнен!");
    // Автозапуск таймера отдыха
    startTimer();
  }
  updateProgress();
  checkWorkoutComplete();
}

function updateProgress() {
  const total = getTotalSets();
  const done  = getCompletedSets();
  const pct   = total > 0 ? Math.round(done / total * 100) : 0;

  document.getElementById("progress-fill").style.width = `${pct}%`;
  document.getElementById("progress-label").textContent = `${done} / ${total} подходов (${pct}%)`;
}

function checkWorkoutComplete() {
  if (getCompletedSets() >= getTotalSets() && getTotalSets() > 0) {
    showToast("🏆 Все упражнения выполнены!", 3000);
    setTimeout(() => {
      if (tg) {
        tg.showConfirm("Отметить тренировку как выполненную?", (confirmed) => {
          if (confirmed) {
            tg.sendData(JSON.stringify({ action: "workout_done", workout_id: state.workout.id }));
          }
        });
      }
    }, 1000);
  }
}

// ── Rest Timer ────────────────────────────────────────────────────────────────
const CIRCUMFERENCE = 2 * Math.PI * 52; // r=52

function initTimer() {
  const circle = document.getElementById("timer-progress-circle");
  circle.style.strokeDasharray = CIRCUMFERENCE;
  updateTimerDisplay();
}

function setTimerDuration(seconds) {
  stopTimer();
  state.timer.duration = seconds;
  state.timer.remaining = seconds;
  document.querySelectorAll(".preset-btn").forEach(b => {
    b.classList.toggle("active", parseInt(b.dataset.seconds) === seconds);
  });
  updateTimerDisplay();
}

function startTimer() {
  if (state.timer.running) return;
  state.timer.running = true;
  document.getElementById("btn-start").textContent = "⏸ Пауза";
  state.timer.intervalId = setInterval(() => {
    state.timer.remaining--;
    updateTimerDisplay();
    if (state.timer.remaining <= 0) {
      stopTimer();
      state.timer.remaining = state.timer.duration;
      updateTimerDisplay();
      if (tg) tg.HapticFeedback?.notificationOccurred("success");
      showToast("⏰ Время отдыха вышло!", 2500);
    }
  }, 1000);
}

function pauseTimer() {
  clearInterval(state.timer.intervalId);
  state.timer.running = false;
  document.getElementById("btn-start").textContent = "▶ Старт";
}

function stopTimer() {
  clearInterval(state.timer.intervalId);
  state.timer.running = false;
  document.getElementById("btn-start").textContent = "▶ Старт";
}

function resetTimer() {
  stopTimer();
  state.timer.remaining = state.timer.duration;
  updateTimerDisplay();
}

function toggleTimer() {
  if (state.timer.running) pauseTimer();
  else startTimer();
}

function updateTimerDisplay() {
  const { remaining, duration } = state.timer;
  const m = Math.floor(remaining / 60);
  const s = remaining % 60;
  document.getElementById("timer-seconds").textContent =
    `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

  // Обновляем SVG кольцо
  const pct = remaining / duration;
  const offset = CIRCUMFERENCE * (1 - pct);
  document.getElementById("timer-progress-circle").style.strokeDashoffset = offset;
}

// ── Chart (Chart.js CDN) ──────────────────────────────────────────────────────
function renderChart() {
  const ctx = document.getElementById("progress-chart");
  if (!ctx) return;

  // Уничтожаем предыдущий экземпляр, если был
  if (state.chartInstance) {
    state.chartInstance.destroy();
    state.chartInstance = null;
  }

  // Ждём загрузки Chart.js
  if (typeof Chart === "undefined") return;

  const { labels, volume, done } = MOCK_PROGRESS;
  const bgColors = done.map(d => d ? "rgba(233,69,96,.8)" : "rgba(255,255,255,.12)");

  state.chartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Объём (кг)",
          data: volume,
          backgroundColor: bgColors,
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.raw} кг`,
          },
        },
      },
      scales: {
        x: {
          grid: { color: "rgba(255,255,255,.05)" },
          ticks: { color: "#8a8a9a" },
        },
        y: {
          grid: { color: "rgba(255,255,255,.05)" },
          ticks: { color: "#8a8a9a" },
          beginAtZero: true,
        },
      },
    },
  });
}

// ── FAB (отправить результаты) ────────────────────────────────────────────────
function handleFAB() {
  const done = getCompletedSets();
  const total = getTotalSets();
  if (done === 0) {
    showToast("Отметь хотя бы один подход");
    return;
  }
  const payload = {
    action: "log_progress",
    workout_id: state.workout?.id,
    completed_sets: done,
    total_sets: total,
    checked: Object.fromEntries(
      Object.entries(state.checkedSets).map(([k, v]) => [k, [...v]])
    ),
  };
  if (tg) {
    tg.sendData(JSON.stringify(payload));
  } else {
    console.log("sendData:", payload);
    showToast("Данные отправлены в бот!");
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  state.workout = getWorkoutFromStartParam();

  // Устанавливаем дату
  document.getElementById("workout-date").textContent =
    new Date().toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });

  // Рендерим тренировку
  renderWorkout();

  // Инициализируем таймер
  initTimer();

  // Назначаем обработчики вкладок
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  // Таймер кнопки
  document.getElementById("btn-start").addEventListener("click", toggleTimer);
  document.getElementById("btn-reset").addEventListener("click", resetTimer);
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.addEventListener("click", () => setTimerDuration(parseInt(btn.dataset.seconds)));
  });

  // FAB
  document.getElementById("fab").addEventListener("click", handleFAB);

  // Тема Telegram
  if (tg?.colorScheme === "light") {
    document.documentElement.style.setProperty("--bg", "#ffffff");
    document.documentElement.style.setProperty("--bg2", "#f4f4f5");
    document.documentElement.style.setProperty("--text", "#1a1a1a");
  }
});
