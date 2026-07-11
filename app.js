// ---------- Storage & state ----------
const STORAGE_KEY = 'gymTracker.v1';
const LB_PER_KG = 2.2046226218;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { unit: 'lb', workouts: [], meals: [], bodyWeights: [] };
    const parsed = JSON.parse(raw);
    return {
      unit: parsed.unit === 'kg' ? 'kg' : 'lb',
      workouts: Array.isArray(parsed.workouts) ? parsed.workouts : [],
      meals: Array.isArray(parsed.meals) ? parsed.meals : [],
      bodyWeights: Array.isArray(parsed.bodyWeights) ? parsed.bodyWeights : [],
    };
  } catch (e) {
    console.error('Failed to load state', e);
    return { unit: 'lb', workouts: [], meals: [], bodyWeights: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();
let currentView = 'dashboard';

// ---------- Utilities ----------
function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
}

function todayISO() {
  return toISO(new Date());
}

function toISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatDateHuman(iso) {
  const d = parseISO(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateShort(iso) {
  const d = parseISO(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function daysAgoLabel(iso) {
  const d = parseISO(iso);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - d) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff > 1) return `${diff} days ago`;
  return formatDateHuman(iso);
}

function lbToDisplay(weightLb) {
  const v = state.unit === 'kg' ? weightLb / LB_PER_KG : weightLb;
  return Math.round(v * 10) / 10;
}

function displayToLb(value) {
  const v = Number(value) || 0;
  return state.unit === 'kg' ? v * LB_PER_KG : v;
}

function unitLabel() {
  return state.unit;
}

function allExerciseNames() {
  const seen = new Map();
  for (const w of state.workouts) {
    for (const ex of w.exercises) {
      const key = ex.name.trim().toLowerCase();
      if (key && !seen.has(key)) seen.set(key, ex.name.trim());
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 2200);
}

// ---------- Root render ----------
const root = document.getElementById('view-root');

function render() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.view === currentView));
  });
  document.querySelectorAll('.unit-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.unit === state.unit);
  });

  root.innerHTML = '';
  if (currentView === 'dashboard') renderDashboard(root);
  else if (currentView === 'log') renderLogView(root);
  else if (currentView === 'nutrition') renderNutritionView(root);
  else if (currentView === 'history') renderHistoryView(root);
  else if (currentView === 'progress') renderProgressView(root);
  else if (currentView === 'photos') renderPhotosView(root);
  else if (currentView === 'assistant') renderAssistantView(root);
}

function switchView(view) {
  currentView = view;
  render();
}

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

function convertDisplayValue(strValue, fromUnit, toUnit) {
  if (strValue === '' || strValue === null || strValue === undefined) return strValue;
  const num = Number(strValue);
  if (Number.isNaN(num) || fromUnit === toUnit) return strValue;
  const lb = fromUnit === 'kg' ? num * LB_PER_KG : num;
  const converted = toUnit === 'kg' ? lb / LB_PER_KG : lb;
  return String(Math.round(converted * 10) / 10);
}

document.querySelectorAll('.unit-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const newUnit = btn.dataset.unit;
    if (newUnit === state.unit) return;
    if (logFormState) {
      for (const ex of logFormState.exercises) {
        for (const s of ex.sets) {
          s.weight = convertDisplayValue(s.weight, state.unit, newUnit);
        }
      }
    }
    state.unit = newUnit;
    saveState();
    render();
  });
});

// ---------- Dashboard ----------
function computeStreak() {
  const dateSet = new Set(state.workouts.map(w => w.date));
  const cursor = new Date(); cursor.setHours(0, 0, 0, 0);
  if (!dateSet.has(toISO(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (dateSet.has(toISO(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function renderDashboard(container) {
  const view = el('div', 'view');

  view.append(el('h1', 'view-title', 'Dashboard'));

  const workouts = state.workouts;
  const totalWorkouts = workouts.length;
  const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 6); weekAgo.setHours(0, 0, 0, 0);
  const weekAgoISO = toISO(weekAgo);
  const thisWeekCount = workouts.filter(w => w.date >= weekAgoISO).length;
  const streak = computeStreak();
  const lastDate = workouts.reduce((max, w) => (!max || w.date > max ? w.date : max), null);

  const latestWeight = latestBodyWeightLb();
  const caloriesToday = todayMealsCalories();

  const statGrid = el('div', 'stat-grid');
  statGrid.append(
    statTile('Total workouts', String(totalWorkouts)),
    statTile('This week', String(thisWeekCount), 'last 7 days'),
    statTile('Current streak', `${streak} ${streak === 1 ? 'day' : 'days'}`),
    statTile('Last workout', lastDate ? daysAgoLabel(lastDate) : '—'),
    statTile('Latest weight', latestWeight ? `${lbToDisplay(latestWeight.weightLb)} ${unitLabel()}` : '—', latestWeight ? daysAgoLabel(latestWeight.date) : undefined),
    statTile('Calories today', caloriesToday > 0 ? String(caloriesToday) : '—', caloriesToday > 0 ? 'kcal logged' : undefined)
  );
  view.append(statGrid);

  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Recent workouts'));
  const recent = [...workouts].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  if (recent.length === 0) {
    card.append(el('div', 'empty-state', 'No workouts logged yet. Head to "Log Workout" to add your first session.'));
  } else {
    for (const w of recent) {
      const row = el('div', 'workout-row');
      const main = el('div', 'workout-row-main');
      main.append(el('div', 'workout-date', formatDateHuman(w.date)));
      const totalSets = w.exercises.reduce((n, ex) => n + ex.sets.length, 0);
      main.append(el('div', 'workout-meta', `${w.exercises.length} exercise${w.exercises.length === 1 ? '' : 's'} · ${totalSets} set${totalSets === 1 ? '' : 's'}`));
      row.append(main);
      card.append(row);
    }
  }
  view.append(card);

  container.append(view);
}

function statTile(label, value, hint) {
  const tile = el('div', 'stat-tile');
  tile.append(el('div', 'stat-label', label));
  tile.append(el('div', 'stat-value', value));
  if (hint) tile.append(el('div', 'stat-hint', hint));
  return tile;
}

// ---------- Small DOM helper ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// ---------- Log Workout ----------
let logFormState = null;

function freshExercise() {
  return { id: uid(), name: '', sets: [freshSet()] };
}
function freshSet() {
  return { id: uid(), reps: '', weight: '' };
}

function resetLogForm() {
  logFormState = {
    editingId: null,
    date: todayISO(),
    exercises: [freshExercise()],
    notes: '',
  };
}
if (!logFormState) resetLogForm();

function loadWorkoutIntoForm(workout) {
  logFormState = {
    editingId: workout.id,
    date: workout.date,
    exercises: workout.exercises.map(ex => ({
      id: uid(),
      name: ex.name,
      sets: ex.sets.map(s => ({ id: uid(), reps: String(s.reps), weight: String(lbToDisplay(s.weightLb)) })),
    })),
    notes: workout.notes || '',
  };
  currentView = 'log';
  render();
}

function renderLogView(container) {
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', logFormState.editingId ? 'Edit Workout' : 'Log Workout'));
  view.append(el('p', 'view-subtitle', 'Record today’s session — add each exercise and its sets.'));

  const card = el('div', 'card');
  const form = el('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '18px';

  // Date field
  const dateField = el('div', 'field');
  const dateLabel = el('label', null, 'Date');
  dateLabel.htmlFor = 'workout-date';
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.id = 'workout-date';
  dateInput.value = logFormState.date;
  dateInput.max = todayISO();
  dateInput.addEventListener('change', () => { logFormState.date = dateInput.value; });
  dateField.append(dateLabel, dateInput);
  form.append(dateField);

  // Exercises
  const exercisesWrap = el('div', 'exercises-wrap');
  exercisesWrap.style.display = 'flex';
  exercisesWrap.style.flexDirection = 'column';
  exercisesWrap.style.gap = '14px';
  form.append(exercisesWrap);

  const namesDatalist = document.createElement('datalist');
  namesDatalist.id = 'exercise-names';
  for (const name of allExerciseNames()) {
    const opt = document.createElement('option');
    opt.value = name;
    namesDatalist.append(opt);
  }
  form.append(namesDatalist);

  function renderExercises() {
    exercisesWrap.innerHTML = '';
    logFormState.exercises.forEach((ex, exIndex) => {
      exercisesWrap.append(renderExerciseBlock(ex, exIndex, namesDatalist.id, renderExercises));
    });
  }
  renderExercises();

  const addExerciseBtn = el('button', 'btn', '+ Add exercise');
  addExerciseBtn.type = 'button';
  addExerciseBtn.addEventListener('click', () => {
    logFormState.exercises.push(freshExercise());
    renderExercises();
  });
  form.append(addExerciseBtn);

  // Notes
  const notesField = el('div', 'field');
  const notesLabel = el('label', null, 'Notes (optional)');
  notesLabel.htmlFor = 'workout-notes';
  const notesInput = document.createElement('textarea');
  notesInput.id = 'workout-notes';
  notesInput.value = logFormState.notes;
  notesInput.placeholder = 'How did it feel? Anything to remember for next time.';
  notesInput.addEventListener('input', () => { logFormState.notes = notesInput.value; });
  notesField.append(notesLabel, notesInput);
  form.append(notesField);

  // Actions
  const actions = el('div', 'form-actions');
  if (logFormState.editingId) {
    const cancelBtn = el('button', 'btn', 'Cancel edit');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => { resetLogForm(); render(); });
    actions.append(cancelBtn);
  }
  const submitBtn = el('button', 'btn btn-primary', logFormState.editingId ? 'Save changes' : 'Save workout');
  submitBtn.type = 'submit';
  actions.append(submitBtn);
  form.append(actions);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitLogForm();
  });

  card.append(form);
  view.append(card);
  container.append(view);
}

function renderExerciseBlock(ex, exIndex, datalistId, rerenderExercises) {
  const block = el('div', 'exercise-block');

  const header = el('div', 'exercise-block-header');
  const nameField = el('div', 'field');
  const nameLabel = el('label', null, `Exercise ${exIndex + 1}`);
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.setAttribute('list', datalistId);
  nameInput.placeholder = 'e.g. Bench Press';
  nameInput.value = ex.name;
  nameInput.addEventListener('input', () => { ex.name = nameInput.value; });
  nameField.append(nameLabel, nameInput);
  header.append(nameField);

  if (logFormState.exercises.length > 1) {
    const removeBtn = el('button', 'btn-icon', '✕');
    removeBtn.type = 'button';
    removeBtn.title = 'Remove exercise';
    removeBtn.addEventListener('click', () => {
      logFormState.exercises = logFormState.exercises.filter(e => e.id !== ex.id);
      rerenderExercises();
    });
    header.append(removeBtn);
  }
  block.append(header);

  const setsTable = el('div', 'sets-table');

  function renderSets() {
    setsTable.innerHTML = '';
    ex.sets.forEach((s, sIndex) => {
      const row = el('div', 'set-row');
      row.append(el('div', 'set-index', String(sIndex + 1)));

      const repsInput = document.createElement('input');
      repsInput.type = 'number';
      repsInput.min = '0';
      repsInput.placeholder = 'reps';
      repsInput.value = s.reps;
      repsInput.addEventListener('input', () => { s.reps = repsInput.value; });

      const weightInput = document.createElement('input');
      weightInput.type = 'number';
      weightInput.min = '0';
      weightInput.step = '0.5';
      weightInput.placeholder = `weight (${unitLabel()})`;
      weightInput.value = s.weight;
      weightInput.addEventListener('input', () => { s.weight = weightInput.value; });

      row.append(repsInput, weightInput);

      if (ex.sets.length > 1) {
        const removeSetBtn = el('button', 'btn-icon', '×');
        removeSetBtn.type = 'button';
        removeSetBtn.title = 'Remove set';
        removeSetBtn.addEventListener('click', () => {
          ex.sets = ex.sets.filter(set => set.id !== s.id);
          renderSets();
        });
        row.append(removeSetBtn);
      } else {
        row.append(el('div'));
      }

      setsTable.append(row);
    });
  }
  renderSets();
  block.append(setsTable);

  const addSetBtn = el('button', 'btn', '+ Add set');
  addSetBtn.type = 'button';
  addSetBtn.addEventListener('click', () => {
    ex.sets.push(freshSet());
    renderSets();
  });
  block.append(addSetBtn);

  return block;
}

function submitLogForm() {
  const cleanExercises = [];
  for (const ex of logFormState.exercises) {
    const name = ex.name.trim();
    if (!name) continue;
    const sets = ex.sets
      .map(s => ({ reps: Number(s.reps) || 0, weightLb: displayToLb(s.weight) }))
      .filter(s => s.reps > 0 || s.weightLb > 0);
    if (sets.length === 0) continue;
    cleanExercises.push({ name, sets });
  }

  if (cleanExercises.length === 0) {
    showToast('Add at least one exercise with a set before saving.');
    return;
  }

  if (logFormState.editingId) {
    const idx = state.workouts.findIndex(w => w.id === logFormState.editingId);
    if (idx !== -1) {
      state.workouts[idx] = {
        id: logFormState.editingId,
        date: logFormState.date,
        exercises: cleanExercises,
        notes: logFormState.notes.trim(),
      };
    }
    showToast('Workout updated.');
  } else {
    state.workouts.push({
      id: uid(),
      date: logFormState.date,
      exercises: cleanExercises,
      notes: logFormState.notes.trim(),
    });
    showToast('Workout logged!');
  }

  saveState();
  resetLogForm();
  switchView('history');
}

// ---------- History ----------
function renderHistoryView(container) {
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', 'History'));

  const sorted = [...state.workouts].sort((a, b) => (a.date < b.date ? 1 : -1));

  if (sorted.length === 0) {
    const card = el('div', 'card');
    card.append(el('div', 'empty-state', 'No workouts yet. Logged sessions will show up here.'));
    view.append(card);
    container.append(view);
    return;
  }

  const group = el('div', 'history-group');
  for (const w of sorted) {
    group.append(renderHistoryEntry(w));
  }
  view.append(group);
  container.append(view);
}

function renderHistoryEntry(w) {
  const entry = el('div', 'history-entry');

  const head = el('div', 'history-entry-head');
  const titleWrap = el('div');
  titleWrap.append(el('div', 'history-entry-title', formatDateHuman(w.date)));
  const totalSets = w.exercises.reduce((n, ex) => n + ex.sets.length, 0);
  const names = w.exercises.map(ex => ex.name).join(', ');
  titleWrap.append(el('div', 'history-entry-sub', `${w.exercises.length} exercise${w.exercises.length === 1 ? '' : 's'} · ${totalSets} set${totalSets === 1 ? '' : 's'} — ${names}`));
  head.append(titleWrap);
  head.append(el('span', 'chevron', '⌄'));
  head.addEventListener('click', () => entry.classList.toggle('open'));
  entry.append(head);

  const body = el('div', 'history-entry-body');
  for (const ex of w.exercises) {
    const exWrap = el('div', 'history-exercise');
    exWrap.append(el('div', 'history-exercise-name', ex.name));
    const setsStr = ex.sets.map(s => `${s.reps}×${lbToDisplay(s.weightLb)}${unitLabel()}`).join(', ');
    exWrap.append(el('div', 'history-sets', setsStr));
    body.append(exWrap);
  }
  if (w.notes) {
    body.append(el('div', 'history-notes', `"${w.notes}"`));
  }

  const actions = el('div', 'form-actions');
  const editBtn = el('button', 'btn', 'Edit');
  editBtn.type = 'button';
  editBtn.addEventListener('click', (e) => { e.stopPropagation(); loadWorkoutIntoForm(w); });
  const deleteBtn = el('button', 'btn btn-danger', 'Delete');
  deleteBtn.type = 'button';
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (confirm(`Delete the workout from ${formatDateHuman(w.date)}? This can't be undone.`)) {
      state.workouts = state.workouts.filter(x => x.id !== w.id);
      saveState();
      render();
      showToast('Workout deleted.');
    }
  });
  actions.append(editBtn, deleteBtn);
  body.append(actions);

  entry.append(body);
  return entry;
}

// ---------- Nutrition ----------
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

let mealFormState = { date: todayISO(), mealType: 'Breakfast', description: '', calories: '' };
let bodyWeightFormState = { date: todayISO(), weight: '' };

function todayMealsCalories() {
  const today = todayISO();
  return state.meals
    .filter(m => m.date === today && typeof m.calories === 'number')
    .reduce((sum, m) => sum + m.calories, 0);
}

function latestBodyWeightLb() {
  if (state.bodyWeights.length === 0) return null;
  return [...state.bodyWeights].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function renderNutritionView(container) {
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', 'Nutrition'));
  view.append(el('p', 'view-subtitle', 'Log what you eat and check in on body weight.'));

  view.append(renderBodyWeightCard());
  view.append(renderMealLogCard());
  view.append(renderMealHistoryCard());

  container.append(view);
}

function renderBodyWeightCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Body weight'));

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.gap = '14px';
  form.style.alignItems = 'flex-end';
  form.style.flexWrap = 'wrap';

  const dateField = el('div', 'field');
  dateField.style.minWidth = '160px';
  dateField.append(el('label', null, 'Date'));
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = bodyWeightFormState.date;
  dateInput.max = todayISO();
  dateInput.addEventListener('change', () => { bodyWeightFormState.date = dateInput.value; });
  dateField.append(dateInput);

  const weightField = el('div', 'field');
  weightField.style.minWidth = '160px';
  weightField.append(el('label', null, `Weight (${unitLabel()})`));
  const weightInput = document.createElement('input');
  weightInput.type = 'number';
  weightInput.min = '0';
  weightInput.step = '0.1';
  weightInput.placeholder = unitLabel();
  weightInput.value = bodyWeightFormState.weight;
  weightInput.addEventListener('input', () => { bodyWeightFormState.weight = weightInput.value; });
  weightField.append(weightInput);

  const saveBtn = el('button', 'btn btn-primary', 'Log weight');
  saveBtn.type = 'submit';

  form.append(dateField, weightField, saveBtn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const weightLb = displayToLb(bodyWeightFormState.weight);
    if (!weightLb || weightLb <= 0) {
      showToast('Enter a weight before saving.');
      return;
    }
    state.bodyWeights = state.bodyWeights.filter(w => w.date !== bodyWeightFormState.date);
    state.bodyWeights.push({ id: uid(), date: bodyWeightFormState.date, weightLb });
    saveState();
    bodyWeightFormState = { date: bodyWeightFormState.date, weight: '' };
    showToast('Weight logged.');
    render();
  });
  card.append(form);

  const points = buildBodyWeightSeries();
  if (points.length >= 2) {
    card.append(renderLineChart(points, { unitSuffix: unitLabel() }));
  } else if (points.length === 1) {
    card.append(el('div', 'empty-state', 'Log your weight once more to see a trend line.'));
  }

  return card;
}

function renderMealLogCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Log a meal'));

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '14px';

  const row = el('div', 'form-row');

  const dateField = el('div', 'field');
  dateField.append(el('label', null, 'Date'));
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = mealFormState.date;
  dateInput.max = todayISO();
  dateInput.addEventListener('change', () => { mealFormState.date = dateInput.value; });
  dateField.append(dateInput);

  const typeField = el('div', 'field');
  typeField.append(el('label', null, 'Meal'));
  const typeSelect = document.createElement('select');
  for (const type of MEAL_TYPES) {
    const opt = document.createElement('option');
    opt.value = type;
    opt.textContent = type;
    if (type === mealFormState.mealType) opt.selected = true;
    typeSelect.append(opt);
  }
  typeSelect.addEventListener('change', () => { mealFormState.mealType = typeSelect.value; });
  typeField.append(typeSelect);

  row.append(dateField, typeField);
  form.append(row);

  const descField = el('div', 'field');
  descField.append(el('label', null, 'What did you eat?'));
  const descInput = document.createElement('input');
  descInput.type = 'text';
  descInput.placeholder = 'e.g. Grilled chicken, rice, broccoli';
  descInput.value = mealFormState.description;
  descInput.addEventListener('input', () => { mealFormState.description = descInput.value; });
  descField.append(descInput);
  form.append(descField);

  const calField = el('div', 'field');
  calField.append(el('label', null, 'Calories (optional)'));
  const calInput = document.createElement('input');
  calInput.type = 'number';
  calInput.min = '0';
  calInput.placeholder = 'kcal';
  calInput.value = mealFormState.calories;
  calInput.addEventListener('input', () => { mealFormState.calories = calInput.value; });
  calField.append(calInput);
  form.append(calField);

  const actions = el('div', 'form-actions');
  const saveBtn = el('button', 'btn btn-primary', 'Save meal');
  saveBtn.type = 'submit';
  actions.append(saveBtn);
  form.append(actions);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const description = mealFormState.description.trim();
    if (!description) {
      showToast('Add a description before saving.');
      return;
    }
    const calories = mealFormState.calories === '' ? null : Number(mealFormState.calories) || 0;
    state.meals.push({
      id: uid(),
      date: mealFormState.date,
      mealType: mealFormState.mealType,
      description,
      calories,
    });
    saveState();
    mealFormState = { date: mealFormState.date, mealType: mealFormState.mealType, description: '', calories: '' };
    showToast('Meal logged.');
    render();
  });

  card.append(form);
  return card;
}

function renderMealHistoryCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Recent meals'));

  if (state.meals.length === 0) {
    card.append(el('div', 'empty-state', 'No meals logged yet.'));
    return card;
  }

  const byDate = new Map();
  for (const m of state.meals) {
    if (!byDate.has(m.date)) byDate.set(m.date, []);
    byDate.get(m.date).push(m);
  }
  const dates = Array.from(byDate.keys()).sort((a, b) => (a < b ? 1 : -1)).slice(0, 7);

  const group = el('div', 'history-group');
  for (const date of dates) {
    const meals = byDate.get(date);
    const dayTotal = meals.reduce((sum, m) => sum + (typeof m.calories === 'number' ? m.calories : 0), 0);

    const entry = el('div', 'history-entry open');
    const head = el('div', 'history-entry-head');
    const titleWrap = el('div');
    titleWrap.append(el('div', 'history-entry-title', formatDateHuman(date)));
    titleWrap.append(el('div', 'history-entry-sub', dayTotal > 0 ? `${meals.length} meal${meals.length === 1 ? '' : 's'} · ${dayTotal} kcal` : `${meals.length} meal${meals.length === 1 ? '' : 's'}`));
    head.append(titleWrap);
    entry.append(head);

    const body = el('div', 'history-entry-body');
    for (const m of meals) {
      const row = el('div', 'workout-row');
      const main = el('div', 'workout-row-main');
      const titleLine = el('div', 'workout-date');
      const badge = el('span', 'badge', m.mealType);
      titleLine.append(badge, document.createTextNode(' ' + m.description));
      main.append(titleLine);
      if (typeof m.calories === 'number') {
        main.append(el('div', 'workout-meta', `${m.calories} kcal`));
      }
      row.append(main);

      const deleteBtn = el('button', 'btn-icon', '✕');
      deleteBtn.type = 'button';
      deleteBtn.title = 'Delete meal';
      deleteBtn.addEventListener('click', () => {
        state.meals = state.meals.filter(x => x.id !== m.id);
        saveState();
        render();
        showToast('Meal deleted.');
      });
      row.append(deleteBtn);

      body.append(row);
    }
    entry.append(body);
    group.append(entry);
  }
  card.append(group);
  return card;
}

// ---------- Progress ----------
let selectedExercise = null;

function renderProgressView(container) {
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', 'Progress'));

  const names = allExerciseNames();
  if (names.length === 0) {
    const card = el('div', 'card');
    card.append(el('div', 'empty-state', 'Log a few workouts to start seeing progress charts.'));
    view.append(card);
    container.append(view);
    return;
  }

  if (!selectedExercise || !names.includes(selectedExercise)) {
    selectedExercise = names[0];
  }

  const controls = el('div', 'progress-controls');
  const field = el('div', 'field');
  field.append(el('label', null, 'Exercise'));
  const select = document.createElement('select');
  for (const name of names) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    if (name === selectedExercise) opt.selected = true;
    select.append(opt);
  }
  select.addEventListener('change', () => {
    selectedExercise = select.value;
    render();
  });
  field.append(select);
  controls.append(field);
  view.append(controls);

  const card = el('div', 'card');
  const rawPoints = buildProgressSeries(selectedExercise);

  if (rawPoints.length < 2) {
    card.append(el('div', 'empty-state', `Log "${selectedExercise}" at least twice to see a trend line.`));
  } else {
    const chartPoints = rawPoints.map(p => ({ date: p.date, value: lbToDisplay(p.weightLb), detail: `${p.reps} reps` }));
    card.append(renderLineChart(chartPoints, { unitSuffix: unitLabel() }));
    const tableToggleBtn = el('button', 'btn', 'View as table');
    tableToggleBtn.type = 'button';
    const table = renderProgressTable(rawPoints);
    table.style.display = 'none';
    tableToggleBtn.addEventListener('click', () => {
      const showing = table.style.display !== 'none';
      table.style.display = showing ? 'none' : 'block';
      tableToggleBtn.textContent = showing ? 'View as table' : 'Hide table';
    });
    card.append(tableToggleBtn, table);
  }
  view.append(card);
  container.append(view);
}

function buildProgressSeries(exerciseName) {
  const points = [];
  const sorted = [...state.workouts].sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const w of sorted) {
    for (const ex of w.exercises) {
      if (ex.name === exerciseName) {
        const top = ex.sets.reduce((best, s) => (s.weightLb > (best ? best.weightLb : -1) ? s : best), null);
        if (top) {
          points.push({ date: w.date, weightLb: top.weightLb, reps: top.reps });
        }
      }
    }
  }
  return points;
}

function buildBodyWeightSeries() {
  const sorted = [...state.bodyWeights].sort((a, b) => (a.date < b.date ? -1 : 1));
  return sorted.map(w => ({ date: w.date, value: lbToDisplay(w.weightLb) }));
}

function renderProgressTable(points) {
  const table = el('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.style.marginTop = '12px';
  table.style.fontSize = '13px';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Date', `Top set weight (${unitLabel()})`, 'Reps'].forEach(h => {
    const th = document.createElement('th');
    th.textContent = h;
    th.style.textAlign = 'left';
    th.style.padding = '6px 8px';
    th.style.borderBottom = '1px solid var(--gridline)';
    th.style.color = 'var(--text-secondary)';
    headRow.append(th);
  });
  thead.append(headRow);
  table.append(thead);
  const tbody = document.createElement('tbody');
  for (const p of points) {
    const tr = document.createElement('tr');
    [formatDateHuman(p.date), String(lbToDisplay(p.weightLb)), String(p.reps)].forEach(v => {
      const td = document.createElement('td');
      td.textContent = v;
      td.style.padding = '6px 8px';
      td.style.borderBottom = '1px solid var(--gridline)';
      tr.append(td);
    });
    tbody.append(tr);
  }
  table.append(tbody);
  return table;
}

function renderLineChart(points, opts) {
  const unitSuffix = (opts && opts.unitSuffix) || '';
  const W = 640, H = 260;
  const padL = 48, padR = 16, padT = 20, padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const values = points.map(p => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 5; max += 5; }
  const pad = (max - min) * 0.15;
  min = Math.max(0, min - pad);
  max = max + pad;

  const xAt = (i) => points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const yAt = (v) => padT + plotH - ((v - min) / (max - min)) * plotH;

  const wrap = el('div', 'chart-wrap');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart-svg');

  // gridlines + y labels
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const v = min + ((max - min) * s) / steps;
    const y = yAt(v);
    const line = document.createElementNS(svg.namespaceURI, 'line');
    line.setAttribute('x1', padL); line.setAttribute('x2', W - padR);
    line.setAttribute('y1', y); line.setAttribute('y2', y);
    line.setAttribute('class', 'chart-gridline');
    svg.append(line);

    const label = document.createElementNS(svg.namespaceURI, 'text');
    label.setAttribute('x', padL - 8);
    label.setAttribute('y', y + 4);
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('class', 'chart-axis-label');
    label.textContent = Math.round(v);
    svg.append(label);
  }

  // baseline
  const baseline = document.createElementNS(svg.namespaceURI, 'line');
  baseline.setAttribute('x1', padL); baseline.setAttribute('x2', W - padR);
  baseline.setAttribute('y1', padT + plotH); baseline.setAttribute('y2', padT + plotH);
  baseline.setAttribute('class', 'chart-baseline');
  svg.append(baseline);

  // x labels: first, last, and middle if room
  const xLabelIdxs = points.length <= 2 ? [0, points.length - 1] : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  new Set(xLabelIdxs).forEach(i => {
    const label = document.createElementNS(svg.namespaceURI, 'text');
    label.setAttribute('x', xAt(i));
    label.setAttribute('y', H - 8);
    label.setAttribute('text-anchor', i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle');
    label.setAttribute('class', 'chart-axis-label');
    label.textContent = formatDateShort(points[i].date);
    svg.append(label);
  });

  // line path
  const path = document.createElementNS(svg.namespaceURI, 'path');
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)},${yAt(p.value)}`).join(' ');
  path.setAttribute('d', d);
  path.setAttribute('class', 'chart-line');
  svg.append(path);

  // dots
  const dots = points.map((p, i) => {
    const c = document.createElementNS(svg.namespaceURI, 'circle');
    c.setAttribute('cx', xAt(i));
    c.setAttribute('cy', yAt(p.value));
    c.setAttribute('r', 4);
    c.setAttribute('class', 'chart-dot');
    svg.append(c);
    return c;
  });

  // end label on last point
  const lastIdx = points.length - 1;
  const endLabel = document.createElementNS(svg.namespaceURI, 'text');
  endLabel.setAttribute('x', xAt(lastIdx));
  endLabel.setAttribute('y', yAt(points[lastIdx].value) - 12);
  endLabel.setAttribute('text-anchor', 'end');
  endLabel.setAttribute('class', 'chart-end-label');
  endLabel.textContent = `${points[lastIdx].value} ${unitSuffix}`;
  svg.append(endLabel);

  // crosshair
  const crosshair = document.createElementNS(svg.namespaceURI, 'line');
  crosshair.setAttribute('y1', padT);
  crosshair.setAttribute('y2', padT + plotH);
  crosshair.setAttribute('class', 'chart-crosshair');
  svg.append(crosshair);

  // hit area
  const hit = document.createElementNS(svg.namespaceURI, 'rect');
  hit.setAttribute('x', padL);
  hit.setAttribute('y', padT);
  hit.setAttribute('width', plotW);
  hit.setAttribute('height', plotH);
  hit.setAttribute('class', 'chart-hit');
  svg.append(hit);

  wrap.append(svg);

  const tooltip = el('div', 'chart-tooltip');
  wrap.append(tooltip);

  function nearestIndex(px) {
    let best = 0, bestDist = Infinity;
    points.forEach((p, i) => {
      const dist = Math.abs(xAt(i) - px);
      if (dist < bestDist) { bestDist = dist; best = i; }
    });
    return best;
  }

  function showAt(i) {
    const svgRect = svg.getBoundingClientRect();
    const scaleX = svgRect.width / W;
    const scaleY = svgRect.height / H;
    const px = xAt(i);
    const py = yAt(points[i].value);

    crosshair.setAttribute('x1', px);
    crosshair.setAttribute('x2', px);
    crosshair.style.opacity = '1';

    dots.forEach((d, idx) => d.classList.toggle('hover', idx === i));

    tooltip.innerHTML = '';
    tooltip.append(el('div', null, formatDateHuman(points[i].date)));
    const valueLine = points[i].detail ? `${points[i].value} ${unitSuffix} · ${points[i].detail}` : `${points[i].value} ${unitSuffix}`;
    tooltip.append(el('div', null, valueLine));
    tooltip.style.left = (px * scaleX) + 'px';
    tooltip.style.top = (py * scaleY) + 'px';
    tooltip.classList.add('visible');
  }

  function hideHover() {
    crosshair.style.opacity = '0';
    dots.forEach(d => d.classList.remove('hover'));
    tooltip.classList.remove('visible');
  }

  hit.addEventListener('pointermove', (e) => {
    const svgRect = svg.getBoundingClientRect();
    const relX = ((e.clientX - svgRect.left) / svgRect.width) * W;
    showAt(nearestIndex(relX));
  });
  hit.addEventListener('pointerleave', hideHover);

  return wrap;
}

// ---------- Photos (IndexedDB) ----------
const PHOTOS_DB_NAME = 'gymTrackerPhotos';
const PHOTOS_STORE = 'photos';
let photosDbPromise = null;

function openPhotosDb() {
  if (photosDbPromise) return photosDbPromise;
  photosDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTOS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        const store = db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' });
        store.createIndex('date', 'date');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return photosDbPromise;
}

async function addPhoto(date, note, blob) {
  const db = await openPhotosDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const record = { id: uid(), date, note, blob };
    tx.objectStore(PHOTOS_STORE).add(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllPhotos() {
  const db = await openPhotosDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readonly');
    const req = tx.objectStore(PHOTOS_STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deletePhoto(id) {
  const db = await openPhotosDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    tx.objectStore(PHOTOS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

let photoFormState = { date: todayISO(), note: '', file: null };
let activePhotoObjectUrls = [];

function revokeActivePhotoUrls() {
  activePhotoObjectUrls.forEach(u => URL.revokeObjectURL(u));
  activePhotoObjectUrls = [];
}

function renderPhotosView(container) {
  revokeActivePhotoUrls();
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', 'Progress Photos'));
  view.append(el('p', 'view-subtitle', 'Photos are stored only in this browser — they are never uploaded anywhere.'));

  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Add a photo'));

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '14px';

  const row = el('div', 'form-row');
  const dateField = el('div', 'field');
  dateField.append(el('label', null, 'Date'));
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = photoFormState.date;
  dateInput.max = todayISO();
  dateInput.addEventListener('change', () => { photoFormState.date = dateInput.value; });
  dateField.append(dateInput);

  const noteField = el('div', 'field');
  noteField.append(el('label', null, 'Note (optional)'));
  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.placeholder = 'e.g. Front, after 8 weeks';
  noteInput.value = photoFormState.note;
  noteInput.addEventListener('input', () => { photoFormState.note = noteInput.value; });
  noteField.append(noteInput);

  row.append(dateField, noteField);
  form.append(row);

  const fileField = el('div', 'field');
  fileField.append(el('label', null, 'Photo'));
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.addEventListener('change', () => {
    photoFormState.file = fileInput.files[0] || null;
  });
  fileField.append(fileInput);
  form.append(fileField);

  const actions = el('div', 'form-actions');
  const saveBtn = el('button', 'btn btn-primary', 'Save photo');
  saveBtn.type = 'submit';
  actions.append(saveBtn);
  form.append(actions);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!photoFormState.file) {
      showToast('Choose a photo before saving.');
      return;
    }
    await addPhoto(photoFormState.date, photoFormState.note.trim(), photoFormState.file);
    photoFormState = { date: photoFormState.date, note: '', file: null };
    showToast('Photo saved.');
    render();
  });

  card.append(form);
  view.append(card);

  const galleryCard = el('div', 'card');
  galleryCard.append(el('h2', 'section-heading', 'Gallery'));
  const galleryMount = el('div');
  galleryCard.append(galleryMount);
  view.append(galleryCard);

  container.append(view);

  getAllPhotos().then(photos => {
    photos.sort((a, b) => (a.date < b.date ? 1 : -1));
    if (photos.length === 0) {
      galleryMount.append(el('div', 'empty-state', 'No photos yet. Add your first one above.'));
      return;
    }
    const grid = el('div', 'photo-grid');
    for (const photo of photos) {
      grid.append(renderPhotoCard(photo));
    }
    galleryMount.append(grid);
  });
}

function renderPhotoCard(photo) {
  const url = URL.createObjectURL(photo.blob);
  activePhotoObjectUrls.push(url);
  const card = el('div', 'photo-card');
  const img = document.createElement('img');
  img.src = url;
  img.alt = photo.note || formatDateHuman(photo.date);
  card.append(img);

  const label = el('div', 'photo-card-label', photo.note ? `${formatDateHuman(photo.date)} · ${photo.note}` : formatDateHuman(photo.date));
  card.append(label);

  const deleteBtn = el('button', 'photo-card-delete', '✕');
  deleteBtn.type = 'button';
  deleteBtn.title = 'Delete photo';
  deleteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (confirm('Delete this photo? This can\'t be undone.')) {
      await deletePhoto(photo.id);
      render();
      showToast('Photo deleted.');
    }
  });
  card.append(deleteBtn);

  card.addEventListener('click', () => openLightbox(url, photo));

  return card;
}

function openLightbox(url, photo) {
  const overlay = el('div', 'lightbox-overlay');
  const content = el('div', 'lightbox-content');
  const img = document.createElement('img');
  img.src = url;
  content.append(img);
  content.append(el('div', 'lightbox-caption', photo.note ? `${formatDateHuman(photo.date)} · ${photo.note}` : formatDateHuman(photo.date)));
  overlay.append(content);

  const closeBtn = el('button', 'lightbox-close', '×');
  closeBtn.type = 'button';
  overlay.append(closeBtn);

  function close() { overlay.remove(); }
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  document.body.append(overlay);
}

// ---------- Assistant (runs locally in-browser via WebLLM, no API key) ----------
const WEBLLM_CDN_URL = 'https://esm.run/@mlc-ai/web-llm';
let webllmModulePromise = null;
let webllmEngine = null;
let webllmLoadedModelId = null;

function ensureWebLLMModule() {
  if (!webllmModulePromise) {
    webllmModulePromise = import(WEBLLM_CDN_URL);
  }
  return webllmModulePromise;
}

function loadSavedModelId() { return localStorage.getItem('gymTracker.webllmModelId') || ''; }
function saveSelectedModelId(id) { localStorage.setItem('gymTracker.webllmModelId', id); }

function pickDefaultModelList(allModels) {
  const preferredFamilies = ['Llama-3.2-1B-Instruct', 'Llama-3.2-3B-Instruct', 'Qwen2.5-1.5B-Instruct', 'Phi-3.5-mini-instruct', 'SmolLM2-1.7B-Instruct'];
  const preferred = allModels.filter(m => preferredFamilies.some(f => m.model_id.includes(f)));
  const list = preferred.length ? preferred : allModels;
  return [...list].sort((a, b) => (a.vram_required_MB || 0) - (b.vram_required_MB || 0)).slice(0, 8);
}

function loadChatHistory() {
  try {
    const raw = localStorage.getItem('gymTracker.chatHistory');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}
function saveChatHistory(history) {
  localStorage.setItem('gymTracker.chatHistory', JSON.stringify(history));
}

function buildFitnessContext() {
  const lines = [];
  const recentWorkouts = [...state.workouts].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  if (recentWorkouts.length) {
    lines.push('Recent workouts:');
    for (const w of recentWorkouts) {
      const exSummary = w.exercises.map(ex => {
        const top = ex.sets.reduce((best, s) => (s.weightLb > (best ? best.weightLb : -1) ? s : best), null);
        return top ? `${ex.name} (top set ${top.reps}x${lbToDisplay(top.weightLb)}${unitLabel()})` : ex.name;
      }).join(', ');
      lines.push(`- ${w.date}: ${exSummary}`);
    }
  } else {
    lines.push('No workouts logged yet.');
  }

  const latestWeight = latestBodyWeightLb();
  if (latestWeight) {
    lines.push(`Latest body weight: ${lbToDisplay(latestWeight.weightLb)} ${unitLabel()} on ${latestWeight.date}`);
  }

  const recentMeals = [...state.meals].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10);
  if (recentMeals.length) {
    lines.push('Recent meals:');
    for (const m of recentMeals) {
      lines.push(`- ${m.date} ${m.mealType}: ${m.description}${typeof m.calories === 'number' ? ` (${m.calories} kcal)` : ''}`);
    }
  }

  lines.push(`Weight unit preference: ${unitLabel()}`);
  return lines.join('\n');
}

function assistantSystemPrompt() {
  return [
    "You are a friendly, knowledgeable fitness and nutrition assistant built into the user's personal gym-tracking app.",
    "Use the user's logged data below to give specific, personalized answers when relevant (progress trends, consistency, calorie totals, etc).",
    'Keep answers concise and practical. You are not a medical professional — for injuries, pain, or medical conditions, suggest they consult a doctor.',
    '',
    "=== User's logged data ===",
    buildFitnessContext(),
  ].join('\n');
}

function renderAssistantView(container) {
  const view = el('div', 'view');
  view.append(el('h1', 'view-title', 'Assistant'));
  view.append(el('p', 'view-subtitle', 'Ask about your training, nutrition, or progress. Runs entirely on your device — no account, no API key, nothing ever sent anywhere.'));

  if (!('gpu' in navigator)) {
    const warnCard = el('div', 'card');
    warnCard.append(el('div', 'empty-state', "Your browser doesn't support WebGPU, which this local assistant needs. Try the latest Chrome or Edge (Safari's support is inconsistent as of writing)."));
    view.append(warnCard);
    container.append(view);
    return;
  }

  const card = el('div', 'card');
  card.append(el('h2', 'section-heading', 'Model'));

  const settingsRow = el('div', 'settings-row');
  const modelField = el('div', 'field');
  modelField.append(el('label', null, 'Local model'));
  const modelSelect = document.createElement('select');
  modelSelect.disabled = true;
  const loadingOpt = document.createElement('option');
  loadingOpt.textContent = 'Loading model list…';
  modelSelect.append(loadingOpt);
  modelField.append(modelSelect);

  const loadBtn = el('button', 'btn btn-primary', webllmLoadedModelId ? 'Reload model' : 'Load model');
  loadBtn.type = 'button';
  loadBtn.disabled = true;

  settingsRow.append(modelField);
  card.append(settingsRow);
  card.append(loadBtn);

  const statusWrap = el('div', 'model-status');
  const progressBar = el('div', 'progress-bar');
  const progressFill = el('div', 'progress-bar-fill');
  progressBar.append(progressFill);
  const statusText = el('div', 'model-status-text', webllmLoadedModelId ? `Ready: ${webllmLoadedModelId}` : 'Not loaded yet — pick a model and click "Load model".');
  statusWrap.append(progressBar, statusText);
  card.append(statusWrap);

  card.append(el('div', 'assistant-note', 'First load downloads model weights (a few hundred MB to a couple GB) and caches them in your browser for next time. Everything after that runs offline.'));

  const chatLog = el('div', 'chat-log');
  const initialHistory = loadChatHistory();
  if (initialHistory.length === 0) {
    chatLog.append(renderChatBubble('assistant', "Hi! Load a model above, then ask me about your training, nutrition, or progress — I can see your recent logs."));
  }
  for (const msg of initialHistory) {
    chatLog.append(renderChatBubble(msg.role, msg.content));
  }
  card.append(chatLog);
  scrollChatToBottom(chatLog);

  const form = document.createElement('form');
  form.className = 'chat-input-row';
  const textarea = document.createElement('textarea');
  textarea.placeholder = webllmLoadedModelId ? 'Ask a question... (Enter to send, Shift+Enter for a new line)' : 'Load a model above first...';
  const sendBtn = el('button', 'btn btn-primary', 'Send');
  sendBtn.type = 'submit';
  sendBtn.disabled = !webllmLoadedModelId;
  form.append(textarea, sendBtn);
  card.append(form);

  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  async function doLoad(modelId) {
    loadBtn.disabled = true;
    modelSelect.disabled = true;
    sendBtn.disabled = true;
    statusText.textContent = 'Preparing…';
    try {
      const webllm = await ensureWebLLMModule();
      if (!webllmEngine) {
        webllmEngine = new webllm.MLCEngine();
      }
      webllmEngine.setInitProgressCallback((report) => {
        progressFill.style.width = `${Math.round((report.progress || 0) * 100)}%`;
        statusText.textContent = report.text || 'Loading…';
      });
      await webllmEngine.reload(modelId);
      webllmLoadedModelId = modelId;
      saveSelectedModelId(modelId);
      statusText.textContent = `Ready: ${modelId}`;
      progressFill.style.width = '100%';
      textarea.placeholder = 'Ask a question... (Enter to send, Shift+Enter for a new line)';
      sendBtn.disabled = false;
      loadBtn.textContent = 'Reload model';
    } catch (err) {
      statusText.textContent = `Failed to load: ${err.message || err}`;
    } finally {
      loadBtn.disabled = false;
      modelSelect.disabled = false;
    }
  }

  loadBtn.addEventListener('click', () => doLoad(modelSelect.value));

  ensureWebLLMModule().then(webllm => {
    const models = pickDefaultModelList(webllm.prebuiltAppConfig.model_list);
    modelSelect.innerHTML = '';
    const savedId = loadSavedModelId();
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.model_id;
      const sizeMb = m.vram_required_MB ? ` (~${Math.round(m.vram_required_MB)} MB)` : '';
      opt.textContent = m.model_id + sizeMb;
      if (m.model_id === (webllmLoadedModelId || savedId)) opt.selected = true;
      modelSelect.append(opt);
    }
    modelSelect.disabled = false;
    loadBtn.disabled = false;
  }).catch(err => {
    statusText.textContent = `Couldn't load WebLLM: ${err.message || err}`;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = textarea.value.trim();
    if (!text || !webllmLoadedModelId) return;

    const history = loadChatHistory();
    history.push({ role: 'user', content: text });
    saveChatHistory(history);
    chatLog.append(renderChatBubble('user', text));
    textarea.value = '';
    scrollChatToBottom(chatLog);

    const pending = el('div', 'chat-bubble assistant pending', 'Thinking…');
    chatLog.append(pending);
    scrollChatToBottom(chatLog);
    sendBtn.disabled = true;

    try {
      const replyText = await callLocalAssistant(history, (partial) => {
        pending.textContent = partial || 'Thinking…';
        pending.classList.remove('pending');
        scrollChatToBottom(chatLog);
      });
      pending.remove();
      const updatedHistory = loadChatHistory();
      updatedHistory.push({ role: 'assistant', content: replyText });
      saveChatHistory(updatedHistory);
      chatLog.append(renderChatBubble('assistant', replyText));
    } catch (err) {
      pending.remove();
      chatLog.append(renderChatBubble('error', err.message || 'Something went wrong.'));
    } finally {
      sendBtn.disabled = false;
      scrollChatToBottom(chatLog);
    }
  });

  view.append(card);
  container.append(view);
}

function renderChatBubble(role, text) {
  const cls = role === 'user' ? 'chat-bubble user' : role === 'error' ? 'chat-bubble error' : 'chat-bubble assistant';
  return el('div', cls, text);
}

function scrollChatToBottom(chatLog) {
  chatLog.scrollTop = chatLog.scrollHeight;
}

async function callLocalAssistant(history, onPartial) {
  if (!webllmEngine || !webllmLoadedModelId) {
    throw new Error('Load a model first.');
  }
  const messages = [
    { role: 'system', content: assistantSystemPrompt() },
    ...history.map(m => ({ role: m.role, content: m.content })),
  ];
  const stream = await webllmEngine.chat.completions.create({
    messages,
    stream: true,
    temperature: 0.7,
  });
  let full = '';
  for await (const chunk of stream) {
    const delta = chunk.choices && chunk.choices[0] && chunk.choices[0].delta ? chunk.choices[0].delta.content : '';
    if (delta) {
      full += delta;
      if (onPartial) onPartial(full);
    }
  }
  return full || '(No response)';
}

// ---------- Init ----------
render();
