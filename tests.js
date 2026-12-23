// tests.js — Unit tests for Retos PeYa logic
// Run with: node tests.js
// Extracts and tests the pure logic functions without needing a DOM.

let passed = 0, failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; process.stdout.write('.'); }
  else { failed++; console.error('\nFAIL: ' + msg); }
}

function assertEq(a, b, msg) {
  assert(JSON.stringify(a) === JSON.stringify(b), msg + ' — got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b));
}

// --- Extract pure functions from the app ---
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const DEFAULT_TIERS = [
  { trips: 17, bonus: 7500 },
  { trips: 22, bonus: 11000 },
  { trips: 27, bonus: 15000 },
  { trips: 32, bonus: 20000 },
];
const DEFAULTS = { start: '12:00', end: '23:59', goal: 32, tiers: DEFAULT_TIERS, tripValue: 1200, prev: 0, trips: [], at: 0 };

function sanitizeTiers(arr, goal) {
  if (!Array.isArray(arr) || !arr.length) {
    if (goal && Number(goal) > 0) return [{ trips: Number(goal), bonus: 0 }];
    return DEFAULT_TIERS;
  }
  return arr
    .filter(t => t && typeof t === 'object')
    .map(t => ({ trips: clamp(Math.floor(Number(t.trips)) || 1, 1, 999), bonus: Math.max(0, Math.floor(Number(t.bonus)) || 0) }))
    .sort((a, b) => a.trips - b.trips);
}

function sanitize(d) {
  const tiers = sanitizeTiers(d.tiers, d.goal);
  return {
    start: typeof d.start === 'string' && /^\d{2}:\d{2}$/.test(d.start) ? d.start : DEFAULTS.start,
    end: typeof d.end === 'string' && /^\d{2}:\d{2}$/.test(d.end) ? d.end : DEFAULTS.end,
    goal: tiers.length ? tiers[tiers.length - 1].trips : clamp(Math.floor(Number(d.goal)) || 20, 1, 999),
    tiers,
    tripValue: clamp(Number.isFinite(Number(d.tripValue)) ? Math.floor(Number(d.tripValue)) : 1200, 0, 99999),
    prev: clamp(Math.floor(Number(d.prev)) || 0, 0, 999),
    trips: Array.isArray(d.trips) ? d.trips.filter(Number.isFinite) : [],
    at: Number(d.at) || 0,
  };
}

function timeAt(base, hhmm, dayOffset = 0) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(base);
  d.setHours(h, m, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  return d;
}

function getShift(now, state) {
  const crosses = state.end <= state.start;
  let st = timeAt(now, state.start);
  let en = timeAt(now, state.end, crosses ? 1 : 0);
  if (crosses && now < timeAt(now, state.end)) {
    st = timeAt(now, state.start, -1);
    en = timeAt(now, state.end);
  }
  return { st, en };
}

function computeIntervals(trips) {
  if (trips.length < 2) return [];
  const intervals = [];
  for (let i = 1; i < trips.length; i++) intervals.push(trips[i] - trips[i - 1]);
  return intervals;
}

// --- Earnings calculation (mirrors renderTiers logic) ---
function calcEarnings(count, tiers, tripValue) {
  let nextTierIdx = tiers.findIndex(t => count < t.trips);
  if (nextTierIdx === -1) nextTierIdx = tiers.length;
  const bestBonus = count >= tiers[0].trips ? tiers[Math.min(nextTierIdx - 1, tiers.length - 1)].bonus : 0;
  return count * tripValue + bestBonus;
}

function tierEarnings(tier, tripValue) {
  return tier.trips * tripValue + tier.bonus;
}

// ========================================
// TESTS
// ========================================

console.log('Running tests...\n');

// --- sanitize ---
console.log('sanitize:');

{
  const s = sanitize(DEFAULTS);
  assertEq(s.start, '12:00', 'default start');
  assertEq(s.end, '23:59', 'default end');
  assertEq(s.goal, 32, 'default goal = highest tier');
  assertEq(s.tiers.length, 4, 'default 4 tiers');
  assertEq(s.tripValue, 1200, 'default tripValue');
  assertEq(s.prev, 0, 'default prev');
  assertEq(s.trips.length, 0, 'default empty trips');
}

// Migration: old data with goal but no tiers
{
  const old = { start: '10:00', end: '22:00', goal: 25, prev: 3, trips: [1000, 2000, 3000], at: 999 };
  const s = sanitize(old);
  assertEq(s.tiers.length, 1, 'migration: creates 1 tier from old goal');
  assertEq(s.tiers[0].trips, 25, 'migration: tier trips = old goal');
  assertEq(s.tiers[0].bonus, 0, 'migration: tier bonus = 0');
  assertEq(s.goal, 25, 'migration: goal preserved');
  assertEq(s.prev, 3, 'migration: prev preserved');
  assertEq(s.trips.length, 3, 'migration: trips preserved');
}

// Bad data
{
  const s = sanitize({});
  assertEq(s.start, '12:00', 'bad data: default start');
  assertEq(s.tiers.length, 4, 'bad data: default tiers');
  assertEq(s.trips.length, 0, 'bad data: empty trips');
}

// Tiers with valid data
{
  const s = sanitize({
    tiers: [{ trips: 10, bonus: 5000 }, { trips: 20, bonus: 10000 }],
    tripValue: 1500
  });
  assertEq(s.tiers.length, 2, 'custom tiers count');
  assertEq(s.goal, 20, 'goal = max tier');
  assertEq(s.tripValue, 1500, 'custom tripValue');
}

// Tiers sorting
{
  const s = sanitize({
    tiers: [{ trips: 30, bonus: 20000 }, { trips: 10, bonus: 5000 }, { trips: 20, bonus: 10000 }]
  });
  assertEq(s.tiers[0].trips, 10, 'tiers sorted: first');
  assertEq(s.tiers[2].trips, 30, 'tiers sorted: last');
  assertEq(s.goal, 30, 'goal = sorted max');
}

// Clamp extreme values
{
  const s = sanitize({ tiers: [{ trips: 0, bonus: -100 }] });
  assertEq(s.tiers[0].trips, 1, 'trips clamped min to 1');
  assertEq(s.tiers[0].bonus, 0, 'bonus clamped min to 0');
}

// Invalid trips array
{
  const s = sanitize({ trips: [1, 'bad', null, 3, undefined, NaN] });
  assertEq(s.trips.length, 2, 'trips filters non-finite');
  assertEq(s.trips[0], 1, 'trips keeps valid');
  assertEq(s.trips[1], 3, 'trips keeps valid 2');
}

// tripValue edge cases
{
  assertEq(sanitize({ tripValue: 0 }).tripValue, 0, 'tripValue 0 allowed');
  assertEq(sanitize({ tripValue: -5 }).tripValue, 0, 'tripValue negative clamped to 0');
  assertEq(sanitize({ tripValue: 100000 }).tripValue, 99999, 'tripValue max clamped');
  assertEq(sanitize({ tripValue: 'abc' }).tripValue, 1200, 'tripValue NaN defaults to 1200');
}

console.log('');

// --- Trip adding simulation ---
console.log('trip adding:');

{
  const s = sanitize(DEFAULTS);
  assertEq(s.trips.length, 0, 'starts with 0 trips');
  s.trips.push(Date.now());
  assertEq(s.trips.length, 1, 'after add: 1 trip');
  const count = s.trips.length + s.prev;
  assertEq(count, 1, 'count = trips + prev');
  s.trips.push(Date.now() + 1000);
  assertEq(s.trips.length, 2, 'after add 2: 2 trips');
}

// Trip with prev
{
  const s = sanitize({ ...DEFAULTS, prev: 5 });
  s.trips.push(Date.now());
  const count = s.trips.length + s.prev;
  assertEq(count, 6, 'count includes prev');
}

// Undo
{
  const s = sanitize(DEFAULTS);
  s.trips.push(1000);
  s.trips.push(2000);
  s.trips.pop();
  assertEq(s.trips.length, 1, 'undo removes last trip');
  assertEq(s.trips[0], 1000, 'undo keeps earlier trip');
}

console.log('');

// --- Shift calculation ---
console.log('shift:');

{
  const state = sanitize({ start: '12:00', end: '23:59' });
  const now = new Date('2024-06-15T15:00:00');
  const { st, en } = getShift(now, state);
  assertEq(st.getHours(), 12, 'shift start hour');
  assertEq(en.getHours(), 23, 'shift end hour');
  assert(now >= st && now <= en, 'now is within shift');
}

// Overnight shift
{
  const state = sanitize({ start: '20:00', end: '06:00' });
  const now = new Date('2024-06-15T22:00:00');
  const { st, en } = getShift(now, state);
  assertEq(st.getHours(), 20, 'overnight: start hour');
  assertEq(en.getHours(), 6, 'overnight: end hour');
  assert(en > st, 'overnight: end > start');
  assert(now >= st && now <= en, 'overnight: now within shift');
}

// Overnight shift - early morning side
{
  const state = sanitize({ start: '20:00', end: '06:00' });
  const now = new Date('2024-06-15T03:00:00');
  const { st, en } = getShift(now, state);
  assert(now >= st && now <= en, 'overnight early: now within shift');
  assertEq(st.getDate(), 14, 'overnight early: start is previous day');
}

console.log('');

// --- Intervals ---
console.log('intervals:');

{
  const intervals = computeIntervals([1000, 2000, 4000, 5000]);
  assertEq(intervals.length, 3, '4 trips = 3 intervals');
  assertEq(intervals[0], 1000, 'interval 0');
  assertEq(intervals[1], 2000, 'interval 1');
  assertEq(intervals[2], 1000, 'interval 2');
}

{
  assertEq(computeIntervals([]).length, 0, '0 trips = no intervals');
  assertEq(computeIntervals([1000]).length, 0, '1 trip = no intervals');
}

console.log('');

// --- Earnings ---
console.log('earnings:');

{
  const tiers = DEFAULT_TIERS;
  const tv = 1200;

  // Tier earnings (potential)
  assertEq(tierEarnings(tiers[0], tv), 17 * 1200 + 7500, 'tier 0 earnings');
  assertEq(tierEarnings(tiers[1], tv), 22 * 1200 + 11000, 'tier 1 earnings');
  assertEq(tierEarnings(tiers[2], tv), 27 * 1200 + 15000, 'tier 2 earnings');
  assertEq(tierEarnings(tiers[3], tv), 32 * 1200 + 20000, 'tier 3 earnings');

  // Current earnings with 0 trips (no bonus)
  assertEq(calcEarnings(0, tiers, tv), 0, '0 trips = ₡0');

  // Below first tier - no bonus
  assertEq(calcEarnings(10, tiers, tv), 10 * 1200, '10 trips = base only');

  // Exactly at first tier
  assertEq(calcEarnings(17, tiers, tv), 17 * 1200 + 7500, '17 trips = tier 0 bonus');

  // Between tiers - gets highest completed tier bonus
  assertEq(calcEarnings(20, tiers, tv), 20 * 1200 + 7500, '20 trips = tier 0 bonus');

  // At second tier
  assertEq(calcEarnings(22, tiers, tv), 22 * 1200 + 11000, '22 trips = tier 1 bonus');

  // At max tier
  assertEq(calcEarnings(32, tiers, tv), 32 * 1200 + 20000, '32 trips = tier 3 bonus');

  // Beyond max tier
  assertEq(calcEarnings(35, tiers, tv), 35 * 1200 + 20000, '35 trips = tier 3 bonus + extra base');
}

// Custom trip value
{
  const tiers = [{ trips: 10, bonus: 5000 }];
  assertEq(calcEarnings(10, tiers, 1500), 10 * 1500 + 5000, 'custom trip value');
  assertEq(calcEarnings(5, tiers, 1500), 5 * 1500, 'below tier = no bonus');
}

console.log('');

// --- Goal tracking across tiers ---
console.log('goal/tier tracking:');

{
  const s = sanitize({ tiers: DEFAULT_TIERS });
  assertEq(s.goal, 32, 'goal is highest tier');

  // Progress percentage
  const count = 17;
  const pct = Math.min(100, count / s.goal * 100);
  assert(pct > 0 && pct < 100, 'partial progress');
  assertEq(Math.round(pct), 53, '17/32 ~ 53%');

  // Next tier logic
  const nextTier = s.tiers.find(t => count < t.trips);
  assertEq(nextTier.trips, 22, 'at 17 trips, next tier is 22');

  // All done
  const nextTierDone = s.tiers.find(t => 32 < t.trips);
  assertEq(nextTierDone, undefined, 'at 32 trips, no next tier');
}

console.log('');

// --- Save/restore cycle ---
console.log('save/restore:');

{
  const original = {
    start: '14:00', end: '22:00',
    tiers: [{ trips: 15, bonus: 5000 }, { trips: 25, bonus: 12000 }],
    tripValue: 1300, prev: 2,
    trips: [1000, 2000, 3000], at: 5000
  };
  const json = JSON.stringify(sanitize(original));
  const restored = sanitize(JSON.parse(json));
  assertEq(restored.start, '14:00', 'restore start');
  assertEq(restored.end, '22:00', 'restore end');
  assertEq(restored.tiers.length, 2, 'restore tiers count');
  assertEq(restored.tiers[0].trips, 15, 'restore tier 0 trips');
  assertEq(restored.tiers[1].bonus, 12000, 'restore tier 1 bonus');
  assertEq(restored.tripValue, 1300, 'restore tripValue');
  assertEq(restored.prev, 2, 'restore prev');
  assertEq(restored.trips.length, 3, 'restore trips');
  assertEq(restored.goal, 25, 'restore goal');
}

console.log('');

// --- Edge cases ---
console.log('edge cases:');

{
  // Single tier
  const s = sanitize({ tiers: [{ trips: 20, bonus: 10000 }] });
  assertEq(s.goal, 20, 'single tier goal');
  assertEq(s.tiers.length, 1, 'single tier count');
}

{
  // Empty tiers array falls back to defaults
  const s = sanitize({ tiers: [] });
  assertEq(s.tiers.length, 4, 'empty tiers = defaults');
}

{
  // Tiers with garbage objects
  const s = sanitize({ tiers: [null, undefined, { trips: 10, bonus: 5000 }, 'bad'] });
  assertEq(s.tiers.length, 1, 'garbage filtered out');
  assertEq(s.tiers[0].trips, 10, 'valid tier survives');
}

{
  // prev = 0, tripValue = 0
  const s = sanitize({ prev: 0, tripValue: 0 });
  assertEq(calcEarnings(10, s.tiers, s.tripValue), 0, 'tripValue 0 = ₡0 earnings');
}

{
  // Missing count === 0 (goal reached)
  const s = sanitize({ tiers: [{ trips: 5, bonus: 3000 }] });
  const count = 5;
  const missing = s.goal - count;
  assertEq(missing, 0, 'goal reached: missing = 0');
  assert(missing <= 0, 'goal reached condition');
}

{
  // Count exceeds all tiers
  const s = sanitize(DEFAULTS);
  const count = 40;
  const missing = s.goal - count;
  assert(missing < 0, 'over goal: missing negative');
}

console.log('');

// --- Summary ---
console.log('\n' + '='.repeat(40));
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log('='.repeat(40));
process.exit(failed > 0 ? 1 : 0);
