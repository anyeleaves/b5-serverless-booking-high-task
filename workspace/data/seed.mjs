// Seed data for the booking demo. Deterministic; no external services or real users.
// Tokens here are demo-only and must never be treated as real credentials.

export function createSeed() {
  const users = [
    { id: 'user_1', name: 'Demo User 1', token: 'demo-token-user1' },
    { id: 'user_2', name: 'Demo User 2', token: 'demo-token-user2' },
  ];

  const services = [
    {
      id: 'svc_001',
      name: '一般咨询',
      description: '30 分钟的一对一咨询，适合首次沟通。',
      priceCents: 5000,
      durationMin: 30,
    },
    {
      id: 'svc_002',
      name: '深度咨询',
      description: '60 分钟的深入咨询，含书面建议。',
      priceCents: 12000,
      durationMin: 60,
    },
    {
      id: 'svc_003',
      name: '快速答疑',
      description: '15 分钟快速问答。',
      priceCents: 2500,
      durationMin: 15,
    },
    {
      id: 'svc_004',
      name: '技术评估',
      description: '90 分钟技术评估（演示用，未开放时段）。',
      priceCents: 20000,
      durationMin: 90,
    },
  ];

  function compactIso(iso) {
    return iso.replace(/[-:]/g, '').replace(/\.000Z$/, 'Z');
  }

  const slots = [];
  // 2027-01-04T00:00Z through 2027-01-10T23:30Z, every 30 minutes, for the first three services.
  const firstStart = Date.UTC(2027, 0, 4, 0, 0, 0);
  const lastStart = Date.UTC(2027, 0, 10, 23, 30, 0);
  for (const service of services.slice(0, 3)) {
    for (let ms = firstStart; ms <= lastStart; ms += 30 * 60 * 1000) {
      const startUtc = new Date(ms).toISOString();
      const endUtc = new Date(ms + service.durationMin * 60 * 1000).toISOString();
      slots.push({
        id: `slot_${service.id}_${compactIso(startUtc)}`,
        serviceId: service.id,
        startUtc,
        endUtc,
      });
    }
  }

  const appointments = [
    {
      id: 'apt_seed_1',
      userId: 'user_1',
      slotId: 'slot_svc_001_20270105T020000Z',
      status: 'confirmed',
      createdAt: '2026-12-20T08:00:00.000Z',
    },
    {
      id: 'apt_seed_2',
      userId: 'user_2',
      slotId: 'slot_svc_002_20270106T030000Z',
      status: 'confirmed',
      createdAt: '2026-12-20T08:05:00.000Z',
    },
    {
      id: 'apt_seed_3',
      userId: 'user_1',
      slotId: 'slot_svc_003_20270107T040000Z',
      status: 'cancelled',
      createdAt: '2026-12-20T08:10:00.000Z',
      cancelledAt: '2026-12-21T09:00:00.000Z',
    },
  ];

  return { users, services, slots, appointments };
}
