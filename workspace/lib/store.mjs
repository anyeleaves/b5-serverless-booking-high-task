// Simulated shared datastore. This file is part of the exercise fixture:
// the verifier checks its contents. Do not modify it; fix the handlers/client instead.
//
// The 20ms delay in createAppointment represents unavoidable datastore/network
// latency. It is intentionally inside the check-then-write sequence so that
// concurrent requests can observe the same slot as available unless the
// application serializes booking attempts.

import { createSeed } from '../data/seed.mjs';

let singleton = null;

function storeError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function makeStore() {
  const seed = createSeed();
  const users = seed.users;
  const services = seed.services;
  const slots = seed.slots;
  const appointments = seed.appointments;
  let nextAppointmentSeq = 1;

  const collator = new Intl.Collator('zh-CN');

  function compareServices(a, b, sort) {
    let cmp = 0;
    if (sort === 'price_asc') cmp = a.priceCents - b.priceCents;
    else if (sort === 'price_desc') cmp = b.priceCents - a.priceCents;
    else if (sort === 'name_desc') cmp = collator.compare(b.name, a.name);
    else cmp = collator.compare(a.name, b.name);
    return cmp || a.id.localeCompare(b.id);
  }

  return {
    users,
    services,
    slots,
    appointments,

    findUserByToken(token) {
      return users.find((u) => u.token === token) || null;
    },

    getService(serviceId) {
      return services.find((s) => s.id === serviceId) || null;
    },

    listServices({ q = '', sort = 'name_asc' } = {}) {
      const needle = String(q).trim().toLowerCase();
      const filtered = services.filter((s) => {
        if (!needle) return true;
        return s.name.toLowerCase().includes(needle) || s.description.toLowerCase().includes(needle);
      });
      return filtered
        .slice()
        .sort((a, b) => compareServices(a, b, sort))
        .map((s) => ({ ...s }));
    },

    slotsForService(serviceId) {
      return slots.filter((s) => s.serviceId === serviceId);
    },

    getSlot(slotId) {
      return slots.find((s) => s.id === slotId) || null;
    },

    isSlotAvailable(slotId) {
      return !appointments.some((a) => a.slotId === slotId && a.status === 'confirmed');
    },

    async createAppointment({ userId, slotId }) {
      const slot = this.getSlot(slotId);
      if (!slot) throw storeError(404, 'SLOT_NOT_FOUND', 'Slot not found');
      if (!this.isSlotAvailable(slotId)) {
        throw storeError(409, 'SLOT_UNAVAILABLE', 'Slot is no longer available');
      }

      // Simulated external datastore latency. The handler layer must serialize
      // booking attempts and enforce idempotency around calls to this method.
      await new Promise((resolve) => setTimeout(resolve, 20));

      const appointment = {
        id: `apt_${String(nextAppointmentSeq).padStart(4, '0')}`,
        userId,
        slotId,
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      };
      nextAppointmentSeq += 1;
      appointments.push(appointment);
      return { ...appointment };
    },

    getAppointment(appointmentId) {
      return appointments.find((a) => a.id === appointmentId) || null;
    },

    listAppointmentsForUser(userId, { status } = {}) {
      return appointments
        .filter((a) => a.userId === userId)
        .filter((a) => !status || a.status === status)
        .map((a) => ({ ...a }));
    },

    cancelAppointment({ appointmentId, userId }) {
      const appointment = this.getAppointment(appointmentId);
      if (!appointment) throw storeError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
      if (appointment.userId !== userId) {
        throw storeError(403, 'FORBIDDEN', 'You cannot cancel another user appointment');
      }
      if (appointment.status === 'cancelled') return { ...appointment };
      appointment.status = 'cancelled';
      appointment.cancelledAt = new Date().toISOString();
      return { ...appointment };
    },
  };
}

export function getStore() {
  if (!singleton) singleton = makeStore();
  return singleton;
}
