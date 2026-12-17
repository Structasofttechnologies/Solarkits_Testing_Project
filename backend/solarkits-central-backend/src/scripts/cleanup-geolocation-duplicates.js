/**
 * Idempotent Geolocation Cleanup & Deduplication Script
 *
 * Scans GeoLevel0 (Countries), GeoLevel1 (States), and GeoLevel2 (Districts) for:
 *  1. Non-canonical names (ALL CAPS, lowercase, extra spaces, '&' vs 'And', known aliases)
 *  2. Duplicate states within the same country or duplicate districts within the same state
 *     (based on canonical `normalizeGeoKey`).
 *
 * Safely merges duplicate children/pincodes/cluster references into the primary record
 * and soft-deletes duplicates.
 *
 * Usage:
 *   node src/scripts/cleanup-geolocation-duplicates.js           # Dry run (no DB writes)
 *   node src/scripts/cleanup-geolocation-duplicates.js --apply   # Apply changes
 */

require('dotenv').config();
const { GeoLevel0, GeoLevel1, GeoLevel2, GeoLevel3, Cluster } = require('../modules/admin-panel/models/geolocation_db');
const { FranchiseeCluster } = require('../modules/admin-panel/models/india_solarshop_db');
const { normalizeGeoName, normalizeGeoKey } = require('../utils/geoNormalize.util');

const APPLY = process.argv.includes('--apply');

async function main() {
  console.log(`\n=== Geolocation Cleanup & Merge (${APPLY ? 'APPLY MODE' : 'DRY RUN'}) ===\n`);

  const countries = await GeoLevel0.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
  let fixedNames = 0;
  let mergedStates = 0;
  let mergedDistricts = 0;

  // 1. Normalize Country names
  for (const country of countries) {
    const canonical = normalizeGeoName(country.name);
    if (canonical && country.name !== canonical) {
      console.log(`[Country] Rename "${country.name}" -> "${canonical}"`);
      if (APPLY) {
        country.name = canonical;
        await country.save();
      }
      fixedNames++;
    }

    // 2. Deduplicate & Normalize States per Country
    const states = await GeoLevel1.find({
      level_0: country._id,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    }).sort({ created_at: 1 });

    const stateByKey = new Map();
    for (const state of states) {
      const key = normalizeGeoKey(state.name);
      const canonicalState = normalizeGeoName(state.name);
      if (!key) continue;

      if (!stateByKey.has(key)) {
        stateByKey.set(key, state);
        if (state.name !== canonicalState) {
          console.log(`  [State] Rename "${state.name}" -> "${canonicalState}"`);
          if (APPLY) {
            state.name = canonicalState;
            await state.save();
          }
          fixedNames++;
        }
      } else {
        const primary = stateByKey.get(key);
        console.log(`  [State] MERGE duplicate "${state.name}" (${state._id}) -> "${primary.name}" (${primary._id})`);
        if (APPLY) {
          await GeoLevel2.updateMany({ level_1: state._id }, { $set: { level_1: primary._id } });
          await Cluster.updateMany({ level_1: state._id }, { $set: { level_1: primary._id } });
          await FranchiseeCluster.updateMany(
            { state_id: state._id },
            { $set: { state_id: primary._id, state_name: normalizeGeoName(primary.name) } }
          );
          await GeoLevel1.updateOne({ _id: state._id }, { $set: { deleted_at: new Date(), is_active: false } });
        }
        mergedStates++;
      }
    }

    // 3. Deduplicate & Normalize Districts per State
    for (const primaryState of stateByKey.values()) {
      const districts = await GeoLevel2.find({
        level_1: primaryState._id,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).sort({ created_at: 1 });

      const distByKey = new Map();
      for (const dist of districts) {
        const key = normalizeGeoKey(dist.name);
        const canonicalDist = normalizeGeoName(dist.name);
        if (!key) continue;

        if (!distByKey.has(key)) {
          distByKey.set(key, dist);
          if (dist.name !== canonicalDist) {
            console.log(`    [District] Rename "${dist.name}" -> "${canonicalDist}" (${primaryState.name})`);
            if (APPLY) {
              dist.name = canonicalDist;
              await dist.save();
            }
            fixedNames++;
          }
        } else {
          const primaryDist = distByKey.get(key);
          console.log(`    [District] MERGE duplicate "${dist.name}" (${dist._id}) -> "${primaryDist.name}" (${primaryDist._id})`);
          if (APPLY) {
            // Merge pincodes
            const pinMap = new Map();
            for (const p of [...(primaryDist.pincodes || []), ...(dist.pincodes || [])]) {
              if (p && p.pincode) {
                const k = p.pincode.toString().trim();
                if (!pinMap.has(k)) pinMap.set(k, p);
              }
            }
            primaryDist.pincodes = Array.from(pinMap.values());
            if ((!primaryDist.lat || primaryDist.lat === 0) && dist.lat) primaryDist.lat = dist.lat;
            if ((!primaryDist.lng || primaryDist.lng === 0) && dist.lng) primaryDist.lng = dist.lng;
            await primaryDist.save();

            await GeoLevel3.updateMany({ level_2: dist._id }, { $set: { level_2: primaryDist._id } });
            await FranchiseeCluster.updateMany(
              { district_ids: dist._id },
              { $addToSet: { district_ids: primaryDist._id } }
            );
            await FranchiseeCluster.updateMany(
              { district_ids: dist._id },
              { $pull: { district_ids: dist._id } }
            );
            await GeoLevel2.updateOne({ _id: dist._id }, { $set: { deleted_at: new Date(), is_active: false } });
          }
          mergedDistricts++;
        }
      }
    }
  }

  // 4. Normalize FranchiseeCluster names, state_name, and district_names
  let fixedClusters = 0;
  const clusters = await FranchiseeCluster.find({ deleted_at: null });
  for (const clu of clusters) {
    let changed = false;
    const normClusterName = normalizeGeoName(clu.cluster_name);
    if (normClusterName && clu.cluster_name !== normClusterName) {
      console.log(`  [Cluster] Rename "${clu.cluster_name}" -> "${normClusterName}"`);
      if (APPLY) clu.cluster_name = normClusterName;
      changed = true;
    }
    const normStateName = normalizeGeoName(clu.state_name);
    if (normStateName && clu.state_name !== normStateName) {
      console.log(`  [Cluster] State "${clu.state_name}" -> "${normStateName}" (${clu.cluster_code})`);
      if (APPLY) clu.state_name = normStateName;
      changed = true;
    }
    if (Array.isArray(clu.district_names) && clu.district_names.length > 0) {
      const normDistricts = clu.district_names.map((dn) => normalizeGeoName(dn));
      if (JSON.stringify(normDistricts) !== JSON.stringify(clu.district_names)) {
        console.log(`  [Cluster] Districts normalized for ${clu.cluster_code}`);
        if (APPLY) clu.district_names = normDistricts;
        changed = true;
      }
    }
    if (changed) {
      if (APPLY) await clu.save();
      fixedClusters++;
    }
  }

  console.log(`\nSummary: ${fixedNames} names normalized, ${mergedStates} duplicate states merged, ${mergedDistricts} duplicate districts merged, ${fixedClusters} clusters normalized.`);
  if (!APPLY) console.log('Run with --apply to commit these changes to the database.\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
