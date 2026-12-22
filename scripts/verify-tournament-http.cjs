const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const base = process.env.FREESTYLE_VERIFY_URL || 'http://127.0.0.1:3101';
const statePath = path.join(__dirname, '..', '.turbo', 'tournament-http-state.json');
const phase = process.argv[2];

async function request(route, method = 'GET', body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  assert.ok(response.ok, `${method} ${route}: HTTP ${response.status} ${result.error || ''}`);
  return result;
}

async function main() {
  if (phase === 'prepare') {
    const sessions = [];
    for (const capacity of [4, 8]) {
      const created = await request('/api/tournaments', 'POST', {
        name: `Verificación ${capacity} ${randomUUID()}`,
        bracketMode: 'random', type: 'single_elimination', capacity,
        participants: Array.from({ length: capacity * 2 }, (_, index) => `MC ${index + 1}`),
      });
      const { tournament, adminToken } = created;
      assert.equal(tournament.participants.length, capacity);
      assert.equal(tournament.suplentes.length, capacity);
      const route = `/api/tournaments/${tournament.id}`;
      const publicBefore = await request(route);
      assert.equal(publicBefore.participants.length, capacity);
      const substitute = await request(`${route}/participants/substitute`, 'POST', {
        adminToken, absentId: tournament.participants[0].userId,
      });
      assert.equal(substitute.participants[0].alias, `MC ${capacity + 1}`);
      assert.ok(substitute.auditLog.some(entry => entry.action === 'substitute'));
      await request(`${route}/participants/confirm`, 'POST', { adminToken });
      const sorted = await request(`${route}/participants/sort`, 'POST', { adminToken });
      const orderedIds = sorted.participants.map(participant => participant.userId).reverse();
      const ordered = await request(`${route}/participants/order`, 'POST', { adminToken, orderedIds });
      assert.deepEqual(ordered.participants.map(participant => participant.userId), orderedIds);
      const started = await request(`${route}/start`, 'POST', { adminToken });
      assert.equal(started.status, 'in_progress');
      const first = started.phases[0].battles[0];
      const advanced = await request(`${route}/winners`, 'POST', {
        adminToken, battleId: first.battleId, winnerId: first.mc1Id,
      });
      assert.equal(advanced.phases[0].battles[0].winnerId, first.mc1Id);
      sessions.push({ id: tournament.id, adminToken, capacity, firstWinner: first.mc1Id });
    }
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(sessions), { mode: 0o600 });
    process.stdout.write('Preparación HTTP de torneos 4/8 completada. Reinicia el servidor y ejecuta finish.\n');
    return;
  }
  if (phase === 'finish') {
    const sessions = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    for (const { id, adminToken, capacity, firstWinner } of sessions) {
      const route = `/api/tournaments/${id}`;
      let tournament = await request(route);
      assert.equal(tournament.participants.length, capacity);
      assert.equal(tournament.phases[0].battles[0].winnerId, firstWinner);
      assert.ok(tournament.auditLog.some(entry => entry.action === 'substitute'));
      while (tournament.status === 'in_progress') {
        const matches = tournament.phases.flatMap(phase => phase.battles)
          .filter(match => match.battleId && !match.winnerId);
        assert.ok(matches.length, 'Hay un torneo activo sin enfrentamientos disponibles');
        const match = matches[0];
        tournament = await request(`${route}/winners`, 'POST', {
          adminToken, battleId: match.battleId, winnerId: match.mc1Id,
        });
      }
      assert.equal(tournament.status, 'finished');
      assert.ok(tournament.winnerId);
      process.stdout.write(`Torneo de ${capacity}: recuperación y cierre HTTP correctos.\n`);
    }
    fs.unlinkSync(statePath);
    return;
  }
  throw new Error('Uso: node scripts/verify-tournament-http.cjs prepare|finish');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
