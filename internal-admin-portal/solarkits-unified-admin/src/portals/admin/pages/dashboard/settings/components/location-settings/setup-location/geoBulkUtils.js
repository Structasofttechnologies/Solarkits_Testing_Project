import readXlsxFile from "read-excel-file";

const GEO_ALIASES = {
  ahmadabad: "Ahmedabad",
  ahmedabad: "Ahmedabad",
  arvalli: "Aravalli",
  aravalli: "Aravalli",
  banaskantha: "Banaskantha",
  sabarkantha: "Sabarkantha",
  chhotaudaipur: "Chhota Udaipur",
  chhotaudepur: "Chhota Udaipur",
  devbhoomidwarka: "Devbhumi Dwarka",
  devbhumidwarka: "Devbhumi Dwarka",
  panchmahals: "Panchmahals",
  panchmahal: "Panchmahals",
  dohad: "Dahod",
  dahod: "Dahod",
  mahesana: "Mehsana",
  mehsana: "Mehsana",
  ananthapuramu: "Anantapur",
  anantapur: "Anantapur",
  baroda: "Vadodara",
  broach: "Bharuch",
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  gurgaon: "Gurugram",
  gurugram: "Gurugram",
  allahabad: "Prayagraj",
  prayagraj: "Prayagraj",
  faizabad: "Ayodhya",
  ayodhya: "Ayodhya",
  mysore: "Mysuru",
  mysuru: "Mysuru",
  belgaum: "Belagavi",
  belagavi: "Belagavi",
  gulbarga: "Kalaburagi",
  kalaburagi: "Kalaburagi",
  shimoga: "Shivamogga",
  shivamogga: "Shivamogga",
  trivandrum: "Thiruvananthapuram",
  thiruvananthapuram: "Thiruvananthapuram",
  cochin: "Kochi",
  kochi: "Kochi",
  calicut: "Kozhikode",
  kozhikode: "Kozhikode",
  pondicherry: "Puducherry",
  puducherry: "Puducherry",
  maharastra: "Maharashtra",
  maharashtra: "Maharashtra",
  gujrat: "Gujarat",
  gujarat: "Gujarat",
  chattisgarh: "Chhattisgarh",
  chhattisgarh: "Chhattisgarh",
  orissa: "Odisha",
  odisha: "Odisha",
  uttaranchal: "Uttarakhand",
  uttarakhand: "Uttarakhand",
  nctofdelhi: "Delhi",
  newdelhi: "Delhi",
  delhi: "Delhi",
  dadraandnagarhavelianddamandiu: "Dadra And Nagar Haveli And Daman And Diu",
  dadranagarhavelidamandiu: "Dadra And Nagar Haveli And Daman And Diu",
  jammuandkashmir: "Jammu And Kashmir",
  andamanandnicobarislands: "Andaman And Nicobar Islands",
};

export function normalizeGeoName(value) {
  if (typeof value !== "string") return "";
  const cleaned = value
    .trim()
    .replace(/\s*&\s*/g, " and ")
    .replace(/\s+/g, " ");
  if (!cleaned) return "";
  const compactKey = cleaned.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (GEO_ALIASES[compactKey]) return GEO_ALIASES[compactKey];
  return cleaned.toLowerCase().replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
}

export function normalizeGeoKey(value) {
  const norm = normalizeGeoName(value);
  return norm ? norm.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

export function validateGeoName(value, label = "Name") {
  if (typeof value !== "string" || !value.trim()) {
    return { valid: false, message: `${label} is required.` };
  }
  const normalized = normalizeGeoName(value);
  if (normalized.length < 2 || normalized.length > 100) {
    return { valid: false, message: `${label} "${normalized}" must be 2–100 chars.` };
  }
  if (/^\d+$/.test(normalized)) {
    return { valid: false, message: `${label} "${normalized}" cannot be numeric only.` };
  }
  const letterCount = (normalized.match(/[a-zA-Z]/g) || []).length;
  if (letterCount < 2) {
    return { valid: false, message: `${label} "${normalized}" is invalid.` };
  }
  if (/[^a-zA-Z0-9\s\-'.,()&/]/.test(value)) {
    return { valid: false, message: `${label} "${normalized}" has invalid characters.` };
  }
  return { valid: true, value: normalized, key: normalizeGeoKey(normalized) };
}

export function validateCoordinates(lat, lng) {
  const parsedLat = lat === undefined || lat === null || lat === "" ? 0 : Number(lat);
  const parsedLng = lng === undefined || lng === null || lng === "" ? 0 : Number(lng);
  if (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
    return { valid: false, message: `Invalid latitude: ${lat}` };
  }
  if (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
    return { valid: false, message: `Invalid longitude: ${lng}` };
  }
  return { valid: true, lat: parsedLat, lng: parsedLng };
}

export function validatePincode(pincode, iso2 = "IN") {
  if (pincode === undefined || pincode === null || String(pincode).trim() === "") {
    return { valid: true, pincode: "" };
  }
  const clean = String(pincode).trim().replace(/\s+/g, "");
  if ((iso2 || "").toUpperCase() === "IN") {
    if (!/^[1-9][0-9]{5}$/.test(clean)) {
      return { valid: false, message: `Invalid Indian pincode "${clean}"` };
    }
  } else if (!/^[a-zA-Z0-9\-]{3,10}$/.test(clean)) {
    return { valid: false, message: `Invalid postal code "${clean}"` };
  }
  return { valid: true, pincode: clean };
}

export function parseCSVLine(line) {
  const values = [];
  let inQuotes = false;
  let current = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  values.push(current.trim());
  return values;
}

export async function parseLocationFile(file) {
  const fileName = file.name.toLowerCase();
  let rawRows = [];
  let headers = [];

  if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
    const rows = await readXlsxFile(file);
    if (!rows || rows.length < 2) {
      throw new Error("Excel file is empty or does not contain data rows.");
    }
    headers = rows[0].map((h) => (h || "").toString().trim());
    rawRows = rows.slice(1).map((r) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = r[idx] !== null && r[idx] !== undefined ? r[idx] : "";
      });
      return obj;
    });
  } else if (fileName.endsWith(".csv") || fileName.endsWith(".txt")) {
    const text = await file.text();
    const lines = text.split(/\r\n|\n/).filter((line) => line.trim().length > 0);
    if (lines.length < 2) {
      throw new Error("CSV file is empty or does not contain data rows.");
    }
    headers = parseCSVLine(lines[0]);
    rawRows = lines.slice(1).map((line) => {
      const vals = parseCSVLine(line);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = vals[idx] || "";
      });
      return obj;
    });
  } else {
    throw new Error("Unsupported file type. Please upload a .csv, .xlsx, or .xls file.");
  }

  return { headers, rawRows };
}

export function autoDetectColumnMapping(headers) {
  const findHeader = (patterns) => {
    for (const pat of patterns) {
      const found = headers.find((h) => {
        const cleanH = (h || "").toString().trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        const cleanPat = pat.toLowerCase().replace(/[^a-z0-9]/g, "");
        return cleanH === cleanPat || cleanH.includes(cleanPat);
      });
      if (found) return found;
    }
    return "";
  };

  return {
    state: findHeader(["state", "statename", "state_name", "st_name", "state_ut", "state / ut", "province", "region"]) || "",
    district: findHeader(["district", "districtname", "district_name", "dist_name", "dist", "district name", "county"]) || "",
    pincode: findHeader(["pincode", "pin_code", "pin code", "pin", "postal_code", "postalcode", "zip", "zipcode", "postcode"]) || "",
    locality: findHeader(["office_name", "officename", "locality", "area", "city", "taluk", "tehsil", "subdistrict", "village", "place", "location"]) || "",
    lat: findHeader(["latitude", "lat", "latitude_deg", "lat_deg", "y", "gps_lat"]) || "",
    lng: findHeader(["longitude", "long", "lng", "lon", "longitude_deg", "lng_deg", "x", "gps_lng"]) || "",
  };
}

export function normalizeAndValidateRows(rows, mapping, { fixedStateName = "", iso2 = "IN" } = {}) {
  if (!rows || rows.length === 0) {
    return { validRows: [], rejectedRows: [], stats: { total: 0, states: 0, districts: 0, pincodes: 0, rejected: 0 } };
  }

  const validRows = [];
  const rejectedRows = [];
  const stateKeys = new Set();
  const districtKeys = new Set();
  const pincodeSet = new Set();

  rows.forEach((r, idx) => {
    const rawState = fixedStateName || (mapping.state && r[mapping.state] !== undefined ? r[mapping.state] : "").toString().trim();
    const rawDistrict = (mapping.district && r[mapping.district] !== undefined ? r[mapping.district] : "").toString().trim();
    const rawPincode = (mapping.pincode && r[mapping.pincode] !== undefined ? r[mapping.pincode] : "").toString().trim();
    const rawLocality = (mapping.locality && r[mapping.locality] !== undefined ? r[mapping.locality] : "").toString().trim();
    const rawLat = mapping.lat && r[mapping.lat] !== undefined ? r[mapping.lat] : "";
    const rawLng = mapping.lng && r[mapping.lng] !== undefined ? r[mapping.lng] : "";

    const stateCheck = fixedStateName
      ? { valid: true, value: normalizeGeoName(fixedStateName), key: normalizeGeoKey(fixedStateName) }
      : validateGeoName(rawState, "State");

    if (!stateCheck.valid) {
      rejectedRows.push({ row: idx + 2, state: rawState, district: rawDistrict, pincode: rawPincode, reason: stateCheck.message });
      return;
    }

    const distCheck = validateGeoName(rawDistrict, "District");
    if (!distCheck.valid) {
      rejectedRows.push({ row: idx + 2, state: stateCheck.value, district: rawDistrict, pincode: rawPincode, reason: distCheck.message });
      return;
    }

    const coordCheck = validateCoordinates(rawLat, rawLng);
    if (!coordCheck.valid) {
      rejectedRows.push({ row: idx + 2, state: stateCheck.value, district: distCheck.value, pincode: rawPincode, reason: coordCheck.message });
      return;
    }

    const pinCheck = validatePincode(rawPincode, iso2);
    if (!pinCheck.valid) {
      rejectedRows.push({ row: idx + 2, state: stateCheck.value, district: distCheck.value, pincode: rawPincode, reason: pinCheck.message });
      return;
    }

    stateKeys.add(stateCheck.key);
    districtKeys.add(`${stateCheck.key}::${distCheck.key}`);
    if (pinCheck.pincode) pincodeSet.add(`${stateCheck.key}::${distCheck.key}::${pinCheck.pincode}`);

    validRows.push({
      state: stateCheck.value,
      district: distCheck.value,
      pincode: pinCheck.pincode,
      locality: rawLocality ? normalizeGeoName(rawLocality) : "",
      lat: coordCheck.lat,
      lng: coordCheck.lng,
    });
  });

  return {
    validRows,
    rejectedRows,
    stats: {
      total: validRows.length,
      states: stateKeys.size,
      districts: districtKeys.size,
      pincodes: pincodeSet.size,
      rejected: rejectedRows.length,
    },
  };
}
