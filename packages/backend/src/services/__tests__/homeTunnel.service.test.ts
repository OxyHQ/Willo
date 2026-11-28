/**
 * Runs against a REAL Postgres — set DATABASE_URL (see `.env.example`) before
 * running `bun test src`. `bun run db:up` starts one locally.
 */

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { closePostgres, connectPostgres, getDb } from '../../db/postgres';
import { homeDeviceStates, homes } from '../../db/schema';
import { createHome } from '../homes.service';
import {
  applyDeviceUpdate,
  authenticateTunnel,
  completePairing,
  getLiveDevices,
  homeDeviceSnapshotLock,
  issuePairingCode,
  saveDeviceSnapshot,
} from '../homeTunnel.service';
import { NotFoundError } from '../../errors';

before(async () => {
  await connectPostgres();
});

after(async () => {
  await closePostgres();
});

function newUserId(label: string): string {
  return `user-${label}-${crypto.randomUUID()}`;
}

test('pairing issues a code, and completing it yields a secret authenticateTunnel accepts', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    const { code, expiresAt } = await issuePairingCode(home.id, owner);
    assert.equal(code.length, 8);
    assert.ok(expiresAt.getTime() > Date.now());

    const pairing = await completePairing(code);
    assert.equal(pairing.homeId, home.id);
    assert.ok(pairing.secret.length > 0);

    assert.equal(await authenticateTunnel(home.id, pairing.secret), true);
    assert.equal(await authenticateTunnel(home.id, 'wrong-secret'), false);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('a pairing code is single-use', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    const { code } = await issuePairingCode(home.id, owner);
    await completePairing(code);
    await assert.rejects(() => completePairing(code), NotFoundError);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('completePairing rejects an unknown code', async () => {
  await assert.rejects(() => completePairing('NOSUCHCODE'), NotFoundError);
});

test('issuing a new pairing code invalidates the previous tunnel secret', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    const first = await completePairing((await issuePairingCode(home.id, owner)).code);
    assert.equal(await authenticateTunnel(home.id, first.secret), true);

    // Re-pairing (a factory reset, a replaced device) issues a NEW code —
    // the old secret must stop working immediately, not linger.
    const second = await completePairing((await issuePairingCode(home.id, owner)).code);
    assert.equal(await authenticateTunnel(home.id, first.secret), false);
    assert.equal(await authenticateTunnel(home.id, second.secret), true);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('only an owner may issue a pairing code', async () => {
  const owner = newUserId('owner');
  const outsider = newUserId('outsider');
  const { home } = await createHome(owner);
  try {
    await assert.rejects(() => issuePairingCode(home.id, outsider), NotFoundError);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('applyDeviceUpdate creates, then replaces, one device in the cached snapshot', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    await applyDeviceUpdate(home.id, { id: 'light.kitchen', on: true });
    await applyDeviceUpdate(home.id, { id: 'light.hallway', on: false });
    await applyDeviceUpdate(home.id, { id: 'light.kitchen', on: false });

    const { devices } = await getLiveDevices(home.id, owner);
    assert.deepEqual(
      devices,
      [
        { id: 'light.kitchen', on: false },
        { id: 'light.hallway', on: false },
      ],
      'the existing entity is replaced in place, not duplicated or moved',
    );
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

type Device = { id: string } & Record<string, unknown>;
type TunnelEvent = { kind: 'snapshot'; devices: Device[] } | { kind: 'changed'; device: Device };

/**
 * The device list exactly as the previous implementation kept it: ONE array,
 * replaced whole by a snapshot, and a changed device replaced in place or
 * appended (`existing.map(...)` / `[...existing, device]`). The new storage
 * must hand `getLiveDevices` the same list after every event.
 */
function previousImplementation(events: TunnelEvent[]): Device[] {
  let list: Device[] = [];
  for (const event of events) {
    if (event.kind === 'snapshot') {
      list = event.devices;
      continue;
    }
    const { device } = event;
    list = list.some((entry) => entry.id === device.id)
      ? list.map((entry) => (entry.id === device.id ? device : entry))
      : [...list, device];
  }
  return list;
}

/** Deterministic, so a failure reproduces. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function fakeDevice(index: number, random: () => number): Device {
  const domains = ['light', 'sensor', 'binary_sensor', 'fan', 'media_player'];
  const domain = domains[index % domains.length] ?? 'light';
  return {
    id: `${domain}.device_${index}`,
    name: `Device ${index}`,
    room: index % 3 === 0 ? null : `Room ${index % 7}`,
    domain,
    capabilities: [
      { kind: 'power', on: random() > 0.5 },
      { kind: 'reading', value: Math.round(random() * 1000) / 10, unit: '°C' },
    ],
  };
}

test('getLiveDevices returns exactly the list the previous single-array storage did, event by event', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  const random = seededRandom(20261128);
  try {
    const events: TunnelEvent[] = [];
    let known = Array.from({ length: 40 }, (_, index) => fakeDevice(index, random));
    const apply = async (event: TunnelEvent) => {
      events.push(event);
      if (event.kind === 'snapshot') await saveDeviceSnapshot(home.id, event.devices);
      else await applyDeviceUpdate(home.id, event.device);
      const { devices } = await getLiveDevices(home.id, owner);
      assert.deepEqual(devices, previousImplementation(events), `after event ${events.length}`);
    };

    await apply({ kind: 'snapshot', devices: known });
    for (let step = 0; step < 120; step += 1) {
      const roll = random();
      if (roll < 0.1) {
        // A device HA had not reported before: appended after the last one.
        const added = fakeDevice(1000 + step, random);
        known = [...known, added];
        await apply({ kind: 'changed', device: added });
      } else if (roll < 0.3) {
        // An identical re-report: stored nothing new, list unchanged.
        const same = known[Math.floor(random() * known.length)];
        if (same) await apply({ kind: 'changed', device: same });
      } else {
        const index = Math.floor(random() * known.length);
        const changed = known[index];
        if (!changed) continue;
        const next = { ...changed, capabilities: [{ kind: 'power', on: random() > 0.5 }] };
        known = known.map((entry, at) => (at === index ? next : entry));
        await apply({ kind: 'changed', device: next });
      }
      if (step === 60) {
        // A reconnect: some devices gone, the rest reordered, some new.
        known = [...known.slice(10).reverse(), fakeDevice(5000, random), ...known.slice(2, 5)];
        await apply({ kind: 'snapshot', devices: known });
      }
    }
    await apply({ kind: 'snapshot', devices: [] });
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

/** The row's current tuple id: a new one means the row was rewritten. */
async function rowVersions(homeId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ entityId: homeDeviceStates.entityId, version: sql<string>`xmin::text` })
    .from(homeDeviceStates)
    .where(eq(homeDeviceStates.homeId, homeId));
  return new Map(rows.map((row) => [row.entityId, row.version]));
}

test('an unchanged device is not rewritten, by a state_changed or by a reconnect snapshot', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  const kitchen = { id: 'light.kitchen', capabilities: [{ kind: 'power', on: true }] };
  const hallway = { id: 'light.hallway', capabilities: [{ kind: 'power', on: false }] };
  try {
    await saveDeviceSnapshot(home.id, [kitchen, hallway]);
    const before = await rowVersions(home.id);

    // Same content, keys in a different order: still the same device.
    await applyDeviceUpdate(home.id, {
      capabilities: [{ on: true, kind: 'power' }],
      id: 'light.kitchen',
    });
    await saveDeviceSnapshot(home.id, [kitchen, hallway]);
    assert.deepEqual(await rowVersions(home.id), before);

    await applyDeviceUpdate(home.id, { ...kitchen, capabilities: [{ kind: 'power', on: false }] });
    const after = await rowVersions(home.id);
    assert.notEqual(after.get('light.kitchen'), before.get('light.kitchen'));
    assert.equal(after.get('light.hallway'), before.get('light.hallway'));
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('updates to different devices of one Home arriving together are all kept', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    const devices = Array.from({ length: 20 }, (_, index) => ({
      id: `sensor.s${index}`,
      value: 0,
    }));
    await saveDeviceSnapshot(home.id, devices);
    // The previous read-modify-write of one shared array lost all but one of
    // these; one row per device has nothing to interleave.
    await Promise.all(devices.map((device) => applyDeviceUpdate(home.id, { ...device, value: 1 })));
    const { devices: stored } = await getLiveDevices(home.id, owner);
    assert.deepEqual(
      stored,
      devices.map((device) => ({ ...device, value: 1 })),
    );
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('a reconnect snapshot overlapping an uncommitted earlier one leaves only the newer list', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    let newer: Promise<void> | undefined;
    // The earlier snapshot, mid-transaction: lock held, its new device inserted
    // but not committed yet when the reconnect snapshot starts.
    await getDb().transaction(async (tx) => {
      await tx.execute(homeDeviceSnapshotLock(home.id));
      await tx.insert(homeDeviceStates).values({
        homeId: home.id,
        entityId: 'light.garage',
        position: 0,
        device: { id: 'light.garage', on: true },
      });
      newer = saveDeviceSnapshot(home.id, [{ id: 'light.porch', on: false }]);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await newer;
    const { devices } = await getLiveDevices(home.id, owner);
    assert.deepEqual(devices, [{ id: 'light.porch', on: false }]);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('a snapshot keeps only objects with a string id, an entity listed twice at its first place', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    await saveDeviceSnapshot(home.id, [
      { id: 'light.a', on: true },
      'not a device',
      { name: 'no id' },
      { id: 'light.b', on: true },
      { id: 'light.a', on: false },
    ]);
    const { devices } = await getLiveDevices(home.id, owner);
    assert.deepEqual(devices, [
      { id: 'light.a', on: true },
      { id: 'light.b', on: true },
    ]);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('getLiveDevices returns the Home’s own name, or null when it was never named', async () => {
  const owner = newUserId('owner');
  const { home: named } = await createHome(owner, 'The Lake House');
  const { home: unnamed } = await createHome(owner);
  try {
    assert.equal((await getLiveDevices(named.id, owner)).homeName, 'The Lake House');
    assert.equal((await getLiveDevices(unnamed.id, owner)).homeName, null);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, named.id));
    await getDb().delete(homes).where(eq(homes.id, unnamed.id));
  }
});

test('getLiveDevices returns the Home’s shared unit system', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner, 'The Lake House', 'imperial');
  try {
    assert.equal((await getLiveDevices(home.id, owner)).unitSystem, 'imperial');
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('getLiveDevices reports paired once a secret exists, independent of live connection state', async () => {
  const owner = newUserId('owner');
  const { home } = await createHome(owner);
  try {
    // No pairing attempted yet — never paired, and (in this unit test,
    // with no real tunnel registry entry) not connected either.
    const beforePairing = await getLiveDevices(home.id, owner);
    assert.equal(beforePairing.paired, false);
    assert.equal(beforePairing.connected, false);

    await completePairing((await issuePairingCode(home.id, owner)).code);

    // `paired` reflects the now-real secret even though nothing is
    // actually live-connected here — this is the exact distinction the
    // frontend gates onboarding on: a Home that has paired before must
    // never be sent back to the "enter this code" screen just because its
    // tunnel is briefly down (see `LiveDevicesResult`'s own doc comment).
    const afterPairing = await getLiveDevices(home.id, owner);
    assert.equal(afterPairing.paired, true);
    assert.equal(afterPairing.connected, false);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});

test('a non-member cannot read a Home’s live devices', async () => {
  const owner = newUserId('owner');
  const outsider = newUserId('outsider');
  const { home } = await createHome(owner);
  try {
    await assert.rejects(() => getLiveDevices(home.id, outsider), NotFoundError);
  } finally {
    await getDb().delete(homes).where(eq(homes.id, home.id));
  }
});
