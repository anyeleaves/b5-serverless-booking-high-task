import { ApiError, createApiClient } from './api-client.mjs';

const api = createApiClient();

const serviceSelect = document.querySelector('#service');
const dateInput = document.querySelector('#date');
const refreshBtn = document.querySelector('#refresh');
const timezoneEl = document.querySelector('#timezone');
const messageEl = document.querySelector('#message');
const retryBtn = document.querySelector('#retry');
const slotsEl = document.querySelector('#slots');
const loadMoreBtn = document.querySelector('#load-more');
const appointmentsEl = document.querySelector('#appointments');
const tokenInput = document.querySelector('#token');

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
timezoneEl.textContent = timezone;

let servicesById = new Map();
let currentSlots = [];
let nextCursor = null;
let pendingBooking = null;

function formatTime(iso, endIso) {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const start = formatter.format(new Date(iso));
  if (!endIso) return start;
  return `${start}–${formatter.format(new Date(endIso))}`;
}

function setMessage(text, kind = '') {
  messageEl.textContent = text;
  messageEl.dataset.kind = kind;
}

function renderSlots() {
  slotsEl.replaceChildren();
  if (currentSlots.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '没有找到时段。';
    slotsEl.append(empty);
    return;
  }

  for (const slot of currentSlots) {
    const item = document.createElement('article');
    item.className = 'slot';
    item.dataset.slotId = slot.id;

    const time = document.createElement('div');
    time.className = 'slot__time';
    time.textContent = formatTime(slot.startUtc, slot.endUtc);

    const meta = document.createElement('div');
    meta.className = 'slot__meta';
    const service = servicesById.get(slot.serviceId);
    const price = service ? ` · ¥${(service.priceCents / 100).toFixed(0)}` : '';
    meta.textContent = slot.available ? `可预约${price}` : `已约满${price}`;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'book-btn';
    button.textContent = '预约';
    button.disabled = !slot.available;
    button.addEventListener('click', () => submitBooking(slot.id));

    item.append(time, meta, button);
    slotsEl.append(item);
  }
}

function renderAppointments(items) {
  appointmentsEl.replaceChildren();
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '暂无预约记录。';
    appointmentsEl.append(empty);
    return;
  }
  for (const appointment of items) {
    const item = document.createElement('article');
    item.className = 'appointment';
    item.dataset.appointmentId = appointment.id;

    const title = document.createElement('div');
    title.className = 'appointment__title';
    title.textContent = `${appointment.serviceName || '预约'} · ${formatTime(appointment.startUtc, appointment.endUtc)}`;

    const status = document.createElement('div');
    status.className = 'appointment__status';
    status.textContent = appointment.status === 'confirmed' ? '已确认' : '已取消';

    item.append(title, status);
    if (appointment.status === 'confirmed') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cancel-btn';
      cancel.textContent = '取消';
      cancel.addEventListener('click', () => cancelBooking(appointment.id));
      item.append(cancel);
    }
    appointmentsEl.append(item);
  }
}

async function loadServices() {
  const data = await api.listServices({ sort: 'name_asc' });
  servicesById = new Map(data.items.map((service) => [service.id, service]));
  serviceSelect.replaceChildren();
  for (const service of data.items) {
    const option = document.createElement('option');
    option.value = service.id;
    option.textContent = `${service.name}（¥${(service.priceCents / 100).toFixed(0)}）`;
    serviceSelect.append(option);
  }
  if (servicesById.has('svc_001')) serviceSelect.value = 'svc_001';
}

async function loadAppointments() {
  const token = tokenInput.value.trim();
  if (!token) {
    renderAppointments([]);
    return;
  }
  try {
    const data = await api.listAppointments({ token });
    renderAppointments(data.items || []);
  } catch (err) {
    setMessage(`加载预约失败：${err.message}`, 'error');
  }
}

async function loadSlots({ append = false } = {}) {
  const serviceId = serviceSelect.value;
  const date = dateInput.value;
  if (!serviceId || !date) {
    setMessage('请选择服务和日期。', 'error');
    return;
  }
  try {
    const data = await api.listSlots({
      serviceId,
      date,
      tz: timezone,
      cursor: append ? nextCursor : undefined,
      limit: 10,
    });
    currentSlots = append ? currentSlots.concat(data.items || []) : data.items || [];
    nextCursor = data.nextCursor || null;
    renderSlots();
    loadMoreBtn.hidden = !nextCursor;
  } catch (err) {
    setMessage(`加载时段失败：${err.message}`, 'error');
  }
}

async function refreshAll() {
  await loadSlots();
  await loadAppointments();
}

async function submitBooking(slotId) {
  const token = tokenInput.value.trim();
  if (!token) {
    setMessage('请填写演示 token。', 'error');
    return;
  }

  // BUG (exercise): a new Idempotency-Key is created on every call, so the
  // retry button below sends a different key than the first attempt.
  const idempotencyKey = crypto.randomUUID();
  setMessage('正在预约…');

  try {
    const data = await api.createAppointment({ slotId, token, idempotencyKey });
    pendingBooking = null;
    retryBtn.hidden = true;
    setMessage(`预约成功：${data.appointment.id}`, 'success');
    await refreshAll();
  } catch (err) {
    if (err instanceof ApiError) {
      pendingBooking = null;
      retryBtn.hidden = true;
      setMessage(`预约失败：${err.message}`, 'error');
      await loadSlots();
    } else {
      // BUG (exercise): only the slot id is remembered; the key is lost.
      pendingBooking = { slotId };
      retryBtn.hidden = false;
      setMessage('网络异常，请点击重试。', 'error');
    }
  }
}

async function cancelBooking(id) {
  const token = tokenInput.value.trim();
  try {
    await api.cancelAppointment({ id, token });
    setMessage('已取消预约。', 'success');
    await refreshAll();
  } catch (err) {
    setMessage(`取消失败：${err.message}`, 'error');
  }
}

retryBtn.addEventListener('click', () => {
  if (pendingBooking) submitBooking(pendingBooking.slotId);
});
loadMoreBtn.addEventListener('click', () => loadSlots({ append: true }));
refreshBtn.addEventListener('click', () => refreshAll());
serviceSelect.addEventListener('change', () => loadSlots());
dateInput.addEventListener('change', () => loadSlots());

dateInput.value = '2027-01-05';
loadServices()
  .catch((err) => setMessage(`加载服务失败：${err.message}`, 'error'))
  .then(() => refreshAll());
