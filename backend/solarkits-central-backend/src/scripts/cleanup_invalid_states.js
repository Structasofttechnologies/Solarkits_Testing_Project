/**
 * One-time / idempotent State Cleanup Script (Staging & Production)
 *
 * Usage:
 *   node src/scripts/cleanup_invalid_states.js --dry-run   (Preview changes only, default)
 *   node src/scripts/cleanup_invalid_states.js --apply     (Apply changes to DB)
 *
 * To run against Production from local machine:
 *   MONGODB_URI="mongodb+srv://..." node src/scripts/cleanup_invalid_states.js --dry-run
 *   MONGODB_URI="mongodb+srv://..." node src/scripts/cleanup_invalid_states.js --apply
 */

const path = require('path');
const mongoose = require('mongoose');

try {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
} catch (_) {}

const APPLY = process.argv.includes('--apply');
const MONGODB_URI = process.env.MONGODB_URI;

const OFFICIAL_36_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

const OFFICIAL_SET = new Set(OFFICIAL_36_STATES);

const STATE_ALIASES = {
  mh: 'Maharashtra',
  mah: 'Maharashtra',
  maha: 'Maharashtra',
  maharashtr: 'Maharashtra',
  maharshtra: 'Maharashtra',
  maharastr: 'Maharashtra',
  maharastra: 'Maharashtra',
  maharashtrs: 'Maharashtra',
  mharashtra: 'Maharashtra',
  maharasha: 'Maharashtra',
  maharana: 'Maharashtra',
  mahatrashtra: 'Maharashtra',
  indiamahatrashtra: 'Maharashtra',
  indiamaharashtra: 'Maharashtra',
  nandedmaharashtra: 'Maharashtra',
  madhaypradesh: 'Madhya Pradesh',
  ahmedabadgujarat: 'Gujarat',
  kotarajasthan: 'Rajasthan',
  portblair: 'Andaman and Nicobar Islands',
  jamshedpur: 'Jharkhand',
  bhandara: 'Maharashtra',
  chikhli: 'Maharashtra',
  rahuri: 'Maharashtra',
  gj: 'Gujarat',
  guj: 'Gujarat',
  gujrat: 'Gujarat',
  rj: 'Rajasthan',
  raj: 'Rajasthan',
  ka: 'Karnataka',
  kar: 'Karnataka',
  banglore: 'Karnataka',
  bangalore: 'Karnataka',
  bengaluru: 'Karnataka',
  up: 'Uttar Pradesh',
  mp: 'Madhya Pradesh',
  tn: 'Tamil Nadu',
  dl: 'Delhi',
  nctofdelhi: 'Delhi',
  newdelhi: 'Delhi',
  wb: 'West Bengal',
  tg: 'Telangana',
  ts: 'Telangana',
  ap: 'Andhra Pradesh',
  pb: 'Punjab',
  hr: 'Haryana',
  kl: 'Kerala',
  or: 'Odisha',
  od: 'Odisha',
  orissa: 'Odisha',
  br: 'Bihar',
  jh: 'Jharkhand',
  cg: 'Chhattisgarh',
  as: 'Assam',
  uk: 'Uttarakhand',
  uttaranchal: 'Uttarakhand',
  hp: 'Himachal Pradesh',
  ga: 'Goa',
  jk: 'Jammu and Kashmir',
  jammukashmir: 'Jammu and Kashmir',
  la: 'Ladakh',
  ch: 'Chandigarh',
  py: 'Puducherry',
  pondicherry: 'Puducherry',
  ld: 'Lakshadweep',
  thedadraandnagarhavelianddamananddiu: 'Dadra and Nagar Haveli and Daman and Diu',
  thedadraandnagarhaveliand: 'Dadra and Nagar Haveli and Daman and Diu',
  dadranagarhaveli: 'Dadra and Nagar Haveli and Daman and Diu',
  damandiu: 'Dadra and Nagar Haveli and Daman and Diu',
  damananddiu: 'Dadra and Nagar Haveli and Daman and Diu',
  dadraandnagarhavelianddamananddiu: 'Dadra and Nagar Haveli and Daman and Diu',
  andamanandnicobar: 'Andaman and Nicobar Islands',
  andamannicobarislands: 'Andaman and Nicobar Islands',
  // Common city/district-as-state entries
  solapur: 'Maharashtra',
  nashik: 'Maharashtra',
  urunislampur: 'Maharashtra',
  islampur: 'Maharashtra',
  chsambhjinagar: 'Maharashtra',
  chsambhajinagar: 'Maharashtra',
  sambhajinagar: 'Maharashtra',
  chhatrapatisambhajinagar: 'Maharashtra',
  aurangabad: 'Maharashtra',
  pune: 'Maharashtra',
  mumbai: 'Maharashtra',
  nagpur: 'Maharashtra',
  thane: 'Maharashtra',
  ahmedabad: 'Gujarat',
  surat: 'Gujarat',
  vadodara: 'Gujarat',
  rajkot: 'Gujarat',
  jaipur: 'Rajasthan',
  indore: 'Madhya Pradesh',
  bhopal: 'Madhya Pradesh',
  lucknow: 'Uttar Pradesh',
  chennai: 'Tamil Nadu',
  hyderabad: 'Telangana',
  kolkata: 'West Bengal',
};

const cleanToken = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\b(district|dist|state|india)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');

const DEVANAGARI_STATE_MAP = [
  [/महाराष्ट्र/, 'Maharashtra'],
  [/uttar\s*प्रदेश|उत्तर\s*प्रदेश/, 'Uttar Pradesh'],
];

const toTitleCase = (val) =>
  String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => {
      const lower = w.toLowerCase();
      if (['and', 'of', 'the', 'in', 'on'].includes(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ')
    .replace(/^(and|of|the)\s+/i, (m) => m.charAt(0).toUpperCase() + m.slice(1));

const officialByToken = new Map(OFFICIAL_36_STATES.map((s) => [cleanToken(s), s]));

function resolveCleanState(rawState, districtToStateMap) {
  if (!rawState || typeof rawState !== 'string') return { state: '', fromCity: false };
  const trimmed = rawState.trim();
  if (!trimmed) return { state: '', fromCity: false };
  if (OFFICIAL_SET.has(trimmed)) return { state: trimmed, fromCity: false };

  for (const [re, target] of DEVANAGARI_STATE_MAP) {
    if (re.test(trimmed)) return { state: target, fromCity: false };
  }

  // Comma-separated multi-state dump (e.g. "Rajasthan, Maharashtra, ...") -> invalid single state
  if (trimmed.includes(',') && trimmed.length > 60) {
    return { state: '', fromCity: false };
  }

  const tok = cleanToken(trimmed);
  if (!tok) return { state: '', fromCity: false };
  if (officialByToken.has(tok)) return { state: officialByToken.get(tok), fromCity: false };
  if (STATE_ALIASES[tok]) return { state: STATE_ALIASES[tok], fromCity: false };
  if (districtToStateMap.has(tok)) return { state: districtToStateMap.get(tok), fromCity: true };

  return { state: '', fromCity: false };
}

function normalizeCleanDistrict(rawDistrict) {
  if (!rawDistrict || typeof rawDistrict !== 'string') return '';
  const trimmed = rawDistrict.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  // Reject pure numbers (pincodes/phones like 465687, 8104408327) or single-letter junk ("B", "S")
  if (/^\d+$/.test(trimmed) || trimmed.length <= 1) return '';
  return toTitleCase(trimmed);
}

(async () => {
  if (!MONGODB_URI) {
    console.error('Missing MONGODB_URI in environment or .env');
    process.exit(1);
  }

  console.log(`\nMode: ${APPLY ? 'APPLY (WRITING TO DB)' : 'DRY-RUN (NO CHANGES)'}`);
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db;
  console.log(`Connected to database: ${db.databaseName}\n`);

  // 1. Clean duplicate states in geolocation_level_1
  const gl1Col = db.collection('geolocation_level_1');
  const gl2Col = db.collection('geolocation_level_2');
  const gl1Active = await gl1Col.find({ deleted_at: null }).toArray();

  const officialStateIdByName = new Map();
  const duplicateStates = [];
  const renameStates = [];

  // Sort exact official matches first so canonical docs always win over variants
  const sortedGl1 = [...gl1Active].sort((a, b) => (OFFICIAL_SET.has(b.name) ? 1 : 0) - (OFFICIAL_SET.has(a.name) ? 1 : 0));

  for (const s of sortedGl1) {
    const resolved = resolveCleanState(s.name, new Map()).state;
    if (resolved && !officialStateIdByName.has(resolved)) {
      officialStateIdByName.set(resolved, s._id);
      if (s.name !== resolved) {
        renameStates.push({ doc: s, targetName: resolved });
      }
    } else if (resolved) {
      duplicateStates.push({ doc: s, targetName: resolved });
    } else {
      duplicateStates.push({ doc: s, targetName: null });
    }
  }

  console.log(`=== 1. geolocation_level_1 ===`);
  console.log(`Active states: ${gl1Active.length}, Official matched: ${officialStateIdByName.size}, Rename: ${renameStates.length}, Extra/Duplicate: ${duplicateStates.length}`);

  for (const item of renameStates) {
    console.log(`  - Rename state "${item.doc.name}" -> "${item.targetName}" (${item.doc._id})`);
    if (APPLY) {
      await gl1Col.updateOne({ _id: item.doc._id }, { $set: { name: item.targetName } });
    }
  }

  for (const item of duplicateStates) {
    const targetId = item.targetName ? officialStateIdByName.get(item.targetName) : null;
    console.log(`  - Extra state "${item.doc.name}" (${item.doc._id}) -> ${item.targetName ? `merge into "${item.targetName}" (${targetId})` : 'soft-delete'}`);
    if (APPLY) {
      if (targetId) {
        await gl2Col.updateMany({ level_1: item.doc._id }, { $set: { level_1: targetId } });
        await db.collection('franchisee_clusters').updateMany(
          { state_id: item.doc._id },
          { $set: { state_id: targetId, state_name: item.targetName } }
        );
      }
      await gl1Col.updateOne({ _id: item.doc._id }, { $set: { deleted_at: new Date(), is_active: false } });
    }
  }

  // Build district-to-state reverse lookup from clean geolocation_level_2
  const gl2Active = await gl2Col.find({ deleted_at: null }).toArray();
  const idToOfficialName = new Map();
  for (const [name, id] of officialStateIdByName.entries()) {
    idToOfficialName.set(String(id), name);
  }
  const districtToStateMap = new Map();
  for (const d of gl2Active) {
    const sName = idToOfficialName.get(String(d.level_1));
    if (sName && d.name) {
      const dt = cleanToken(d.name);
      if (dt && !districtToStateMap.has(dt)) districtToStateMap.set(dt, sName);
    }
  }

  // 2. Clean collections with state_name / state
  const targets = [
    { col: 'lm_marketing_leads', field: 'state_name', distField: 'district_name', idField: 'state_id', filter: { deleted_at: null } },
    { col: 'epc_leads', field: 'state_name', distField: 'district_name', idField: null, filter: {} },
    { col: 'epc_companies', field: 'state_name', distField: 'district_name', idField: null, filter: {} },
    { col: 'epc_accounts', field: 'state_name', distField: 'district_name', idField: null, filter: {} },
    { col: 'epc_signup_requests', field: 'state_name', distField: 'district_name', idField: null, filter: {} },
    { col: 'franchise_leads', field: 'state_name', distField: 'district_name', idField: null, filter: {} },
    { col: 'epc_orders', field: 'delivery_address.state_name', distField: 'delivery_address.district_name', idField: null, filter: {} },
  ];

  for (const t of targets) {
    const col = db.collection(t.col);
    const docs = await col.find({
      ...t.filter,
      [t.field]: { $exists: true, $nin: [null, '', ...OFFICIAL_36_STATES] },
    }).toArray();

    let fixedCount = 0;
    let clearedCount = 0;
    const sampleChanges = [];

    for (const doc of docs) {
      const rawVal = t.field.includes('.')
        ? t.field.split('.').reduce((o, k) => (o ? o[k] : undefined), doc)
        : doc[t.field];

      if (!rawVal || OFFICIAL_SET.has(rawVal)) continue;

      const { state: cleanState, fromCity } = resolveCleanState(String(rawVal), districtToStateMap);
      const updateSet = { [t.field]: cleanState };

      if (t.idField) {
        updateSet[t.idField] = cleanState ? officialStateIdByName.get(cleanState) || null : null;
      }
      if (fromCity && t.distField && !doc[t.distField]) {
        updateSet[t.distField] = normalizeCleanDistrict(String(rawVal));
      } else if (t.distField && !t.distField.includes('.') && doc[t.distField]) {
        const cleanDist = normalizeCleanDistrict(doc[t.distField]);
        if (cleanDist !== doc[t.distField]) updateSet[t.distField] = cleanDist;
      }

      if (cleanState) fixedCount++;
      else clearedCount++;

      if (sampleChanges.length < 15) {
        sampleChanges.push(`"${rawVal}" -> "${cleanState}"`);
      }

      if (APPLY) {
        await col.updateOne({ _id: doc._id }, { $set: updateSet });
      }
    }

    console.log(`\n=== ${t.col}.${t.field} ===`);
    console.log(`Invalid docs found: ${docs.length} | Normalized to official state: ${fixedCount} | Cleared junk to "": ${clearedCount}`);
    if (sampleChanges.length > 0) console.log(`Samples:`, sampleChanges.join(', '));
  }

  console.log(`\nDone (${APPLY ? 'APPLIED' : 'DRY-RUN COMPLETE'}).`);
  await mongoose.disconnect();
})();
