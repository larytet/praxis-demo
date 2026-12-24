// Candidate profile, radius (workplace distance), own practice, several specialties, parsing of the search box, role defaults (SRC-17..21, SRC-25).
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
let n = 0;
const add = async (request: any, o: any) => { n++; const r = await call(request, 'POST', '/api/candidates', { source: 'register:aek', prof: 'doctor', email: `p${n}.${Date.now()}@example.test`, ...o }); expect(r.status).toBe(200); return r.json.id as number; };
const names = (r: any) => r.json.map((x: any) => x.name).sort();

async function seed(request: any) {
  await add(request, { name: 'Dr. Eins', specialty: 'Innere Medizin', town: 'Neuss', own_practice: 'no', employer: 'Lukaskrankenhaus' });
  await add(request, { name: 'Dr. Zwei', specialty: 'Internist', town: 'Düsseldorf', own_practice: 'yes' });
  await add(request, { name: 'Dr. Drei', specialty: 'Hausarzt', town: 'Mönchengladbach', own_practice: 'unknown' });
  await add(request, { name: 'Dr. Vier', specialty: 'Allgemeinmedizin', town: 'Berlin', own_practice: 'no' });
  await add(request, { name: 'Dr. Fuenf', specialty: 'Kardiologie', town: 'Viersen', own_practice: 'no' });
  await add(request, { name: 'Dr. Sechs', specialty: 'Innere Medizin' });                                                  // no town
  await add(request, { name: 'Dr. Sieben', specialty: 'Chirurgie', town: 'Kleinkleckersdorf' });                           // a town we have no coordinates for
}

test('E2E-PRO-1 the candidate profile is stored, validated and changed with an audit entry @p1', async ({ request }) => {
  const id = await add(request, { name: 'Dr. med. Lena Vogt', title: 'Dr. med.', specialty: 'Innere Medizin', employer: 'Marienhospital', town: 'Düsseldorf', languages: 'Deutsch, Englisch, Russisch', own_practice: 'no', notes: 'Rückruf möglich' });
  expect((await call(request, 'GET', `/api/candidates/${id}`)).json).toMatchObject({ title: 'Dr. med.', specialty: 'Innere Medizin', employer: 'Marienhospital', town: 'Düsseldorf', languages: 'Deutsch, Englisch, Russisch', own_practice: 'no', notes: 'Rückruf möglich' });
  expect((await call(request, 'GET', `/api/candidates/${await add(request, { name: 'Ohne Profil' })}`)).json.own_practice).toBe('unknown');   // unknown by default (SRC-19)
  expect((await call(request, 'POST', `/api/candidates/${id}/update`, { employer: 'St. Elisabeth', own_practice: 'yes' }, MANAGER)).json).toMatchObject({ employer: 'St. Elisabeth', own_practice: 'yes', town: 'Düsseldorf' });
  expect((await call(request, 'POST', `/api/candidates/${id}/update`, { own_practice: 'maybe' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/candidates', { name: 'X', prof: 'doctor', source: 'manual', own_practice: 'sometimes' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/candidates/${id}/update`, { notes: 'x'.repeat(2001) })).status).toBe(400);
  expect((await call(request, 'POST', '/api/candidates/99999/update', { town: 'Neuss' })).status).toBe(404);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toContain('candidate_updated');
});

test('E2E-PRO-2 radius filter: distance from town to town, labelled as workplace distance; unknown places are never counted inside @p1', async ({ request }) => {
  await seed(request);
  const near = await call(request, 'GET', '/api/candidates?near=M%C3%B6nchengladbach&radius_km=20&sort=name');
  expect(names(near)).toEqual(['Dr. Drei', 'Dr. Eins', 'Dr. Fuenf']);                                                      // Mönchengladbach itself, Viersen (about 9 km), Neuss (about 17 km); Düsseldorf is about 24 km
  expect(near.json.find((x: any) => x.name === 'Dr. Drei')).toMatchObject({ distance_km: 0, distance_basis: 'workplace' });
  const f = near.json.find((x: any) => x.name === 'Dr. Fuenf'); expect(f.distance_km).toBeGreaterThan(8); expect(f.distance_km).toBeLessThan(11);
  expect(names(await call(request, 'GET', '/api/candidates?near=Mönchengladbach&radius_km=30'))).toEqual(['Dr. Drei', 'Dr. Eins', 'Dr. Fuenf', 'Dr. Zwei']);
  const withUnknown = await call(request, 'GET', '/api/candidates?near=Mönchengladbach&radius_km=20&include_unknown=1');
  expect(names(withUnknown)).toEqual(['Dr. Drei', 'Dr. Eins', 'Dr. Fuenf', 'Dr. Sechs', 'Dr. Sieben']);                                  // kept and tagged, not hidden
  expect(withUnknown.json.filter((x: any) => x.location === 'unknown').map((x: any) => x.name).sort()).toEqual(['Dr. Sechs', 'Dr. Sieben']);
  expect((await call(request, 'GET', '/api/candidates?near=Atlantis&radius_km=20')).status).toBe(400);
  expect((await call(request, 'GET', '/api/candidates?near=Neuss')).status).toBe(400);
  expect((await call(request, 'GET', '/api/candidates?near=Neuss&radius_km=0')).status).toBe(400);
  expect((await call(request, 'GET', '/api/places')).json.map((p: any) => p.name)).toContain('Mönchengladbach');
});

test('E2E-PRO-3 own practice: exclude keeps "unknown" with its tag; only shows yes; no value is dropped silently @p1', async ({ request }) => {
  await seed(request);
  const ex = await call(request, 'GET', '/api/candidates?prof=doctor&own_practice=exclude&sort=name');
  expect(names(ex)).toEqual(['Dr. Drei', 'Dr. Eins', 'Dr. Fuenf', 'Dr. Sechs', 'Dr. Sieben', 'Dr. Vier']); expect(ex.json.find((x: any) => x.name === 'Dr. Drei').own_practice).toBe('unknown');
  expect(names(await call(request, 'GET', '/api/candidates?own_practice=only'))).toEqual(['Dr. Zwei']);
  expect((await call(request, 'GET', '/api/candidates?own_practice=perhaps')).status).toBe(400);
});

test('E2E-PRO-4 several specialties in one search, either matches; synonyms are one specialty @p1', async ({ request }) => {
  await seed(request);
  expect(names(await call(request, 'GET', '/api/candidates?specialty=Innere%20Medizin%20oder%20Allgemeinmedizin'))).toEqual(['Dr. Drei', 'Dr. Eins', 'Dr. Sechs', 'Dr. Vier', 'Dr. Zwei']);   // Internist = Innere, Hausarzt = Allgemein
  expect(names(await call(request, 'GET', '/api/candidates?specialty=Kardiologie'))).toEqual(['Dr. Fuenf']);
  expect(names(await call(request, 'GET', '/api/candidates?specialty=Kardiologe,Chirurgie'))).toEqual(['Dr. Fuenf', 'Dr. Sieben']);
  expect(names(await call(request, 'GET', '/api/candidates?specialty=Neurologie'))).toEqual([]);
});

test('E2E-PRO-5 the example request of the spec (SRC-21): internal or general medicine, within 20 km of Mönchengladbach, no own practice @p1', async ({ request }) => {
  await seed(request);
  const q = 'Fachärzte für Innere Medizin oder Allgemeinmedizin im Umkreis von 20 km um Mönchengladbach ohne eigene Praxis';
  const p = (await call(request, 'GET', `/api/search/parse?q=${encodeURIComponent(q)}`)).json;
  expect(p.filters).toMatchObject({ near: 'Mönchengladbach', radius_km: '20', own_practice: 'exclude', prof: 'doctor' }); expect(p.filters.specialty.split(',').sort()).toEqual(['allgemein', 'innere']);
  expect(p.chips).toEqual(expect.arrayContaining(['≤ 20 km Mönchengladbach', 'no own practice', 'doctor', 'specialty: innere', 'specialty: allgemein']));
  expect(p.q).toBe('');
  const f = p.filters; const res = await call(request, 'GET', `/api/candidates?near=${encodeURIComponent(f.near)}&radius_km=${f.radius_km}&own_practice=${f.own_practice}&specialty=${f.specialty}&prof=${f.prof}`);
  expect(names(res)).toEqual(['Dr. Drei', 'Dr. Eins']);                                                                    // Zwei has an own practice, Vier is in Berlin, Sechs has no town, Fuenf is a cardiologist
  const en = (await call(request, 'GET', `/api/search/parse?q=${encodeURIComponent('MFA within 15 km of Neuss with Praxis software')}`)).json; expect(en.filters).toMatchObject({ near: 'Neuss', radius_km: '15', prof: 'mfa' });
  expect((await call(request, 'GET', `/api/search/parse?q=${encodeURIComponent('Ärzte im Umkreis von 20 km um Atlantis')}`)).json.filters.near_unknown).toBe('Atlantis');   // never guessed
  expect((await call(request, 'GET', '/api/search/parse?q=Hausarzt')).json).toMatchObject({ q: '', filters: { specialty: 'allgemein' } });
});

test('E2E-PRO-6 a role has a default radius, centre and own-practice rule; defaults=1 applies them @p1', async ({ request }) => {
  await seed(request);
  expect((await call(request, 'POST', '/api/positions', { title: 'Internist (m/w/d)', radius_km: 20, centre: 'Mönchengladbach', own_practice: 'exclude', specialty: 'Innere Medizin oder Allgemeinmedizin' })).status).toBe(200);
  const pos = (await call(request, 'GET', '/api/positions')).json[0]; expect(pos).toMatchObject({ radius_km: 20, centre: 'Mönchengladbach', own_practice: 'exclude' });
  expect((await call(request, 'POST', '/api/positions', { title: 'X', centre: 'Atlantis' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/positions', { title: 'X', radius_km: 9999 })).status).toBe(400);
  expect((await call(request, 'POST', `/api/positions/${pos.id}/update`, { own_practice: 'sometimes' })).status).toBe(400);
  const withDef = await call(request, 'GET', `/api/candidates?role=${pos.id}&defaults=1`);
  expect(withDef.status).toBe(200);                                                                                          // no one is linked to the role yet
  await call(request, 'POST', '/api/candidates', { name: 'Dr. Linked', prof: 'doctor', source: 'manual', specialty: 'Hausarzt', town: 'Viersen', own_practice: 'no', position_ids: [pos.id], email: 'l@example.test' });
  await call(request, 'POST', '/api/candidates', { name: 'Dr. Far', prof: 'doctor', source: 'manual', specialty: 'Hausarzt', town: 'Berlin', own_practice: 'no', position_ids: [pos.id], email: 'f@example.test' });
  expect(names(await call(request, 'GET', `/api/candidates?role=${pos.id}&defaults=1`))).toEqual(['Dr. Linked']);            // the role's radius and rules narrow the people of the role
  expect(names(await call(request, 'GET', `/api/candidates?role=${pos.id}`))).toEqual(['Dr. Far', 'Dr. Linked']);            // without defaults=1 they do not
  await call(request, 'POST', `/api/positions/${pos.id}/update`, { radius_km: 500, centre: '' });
  expect((await call(request, 'GET', `/api/positions`)).json[0]).toMatchObject({ radius_km: 500, centre: null });
});

test('E2E-PRO-7 free text also finds specialty, employer, town, languages and notes; the duplicate reason uses them @p2', async ({ request }) => {
  await add(request, { name: 'Dr. Suche', specialty: 'Kardiologie', employer: 'Evangelisches Krankenhaus', town: 'Düsseldorf', languages: 'Deutsch, Arabisch', notes: 'wünscht Teilzeit' });
  for (const q of ['Kardiologe', 'Evangelisches', 'Duesseldorf', 'Arabisch', 'Teilzeit']) expect(names(await call(request, 'GET', `/api/candidates?q=${encodeURIComponent(q)}`)), q).toEqual(['Dr. Suche']);
  expect((await call(request, 'GET', '/api/candidates?q=Arabisch')).json[0].matched).toContain('languages');
  await add(request, { name: 'Dr. Suche', email: 'x@y.test', specialty: 'Innere Medizin', town: 'Düsseldorf' }); 
  const d = (await call(request, 'GET', '/api/duplicates')).json[0]; expect(d.reason).toContain('town'); expect(d.reason).toContain('Conflict'); expect(d.reason).toContain('specialty');
});
