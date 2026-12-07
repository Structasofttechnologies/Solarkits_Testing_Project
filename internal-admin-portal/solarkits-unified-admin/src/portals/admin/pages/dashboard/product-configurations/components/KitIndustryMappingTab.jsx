import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useDispatch } from "react-redux";
import { setAlert } from "@/features/alert.slice";
import { authHeaderObj } from "@/app/authHeader";
import Button from "@/components/Button";
import { FaLink, FaTrash, FaSearch, FaBoxes, FaIndustry } from "react-icons/fa";

const API_URL = import.meta.env.VITE_API_URL;

export default function KitIndustryMappingTab({ moduleUniqueId }) {
  const dispatch = useDispatch();
  const [industries, setIndustries] = useState([]);
  const [kits, setKits] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [selectedIndustryId, setSelectedIndustryId] = useState("");
  const [selectedKitIds, setSelectedKitIds] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const q = `?unique_id=${moduleUniqueId}&req_for=view`;
      const [indRes, mapRes] = await Promise.all([
        axios.get(`${API_URL}/industry-types/list${q}`, { headers: authHeaderObj() }),
        axios.get(`${API_URL}/industry-types/kit-mappings${q}`, { headers: authHeaderObj() }),
      ]);
      const indList = indRes.data?.data || [];
      setIndustries(indList);
      if (!selectedIndustryId && indList.length > 0) setSelectedIndustryId(indList[0].id);
      setMappings(mapRes.data?.data?.mappings || []);
      setKits(mapRes.data?.data?.kits || []);
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to load kit-industry mappings" }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (moduleUniqueId) fetchData();
  }, [moduleUniqueId]);

  const filteredKits = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? kits.filter((k) => k.name.toLowerCase().includes(s)) : kits;
  }, [kits, search]);

  const toggleKit = (kitId) => {
    setSelectedKitIds((prev) => (prev.includes(kitId) ? prev.filter((id) => id !== kitId) : [...prev, kitId]));
  };

  const handleSaveMappings = async () => {
    if (!selectedIndustryId || selectedKitIds.length === 0) return;
    setSaving(true);
    try {
      await axios.post(
        `${API_URL}/industry-types/kit-mappings?unique_id=${moduleUniqueId}&req_for=add`,
        { industry_type_id: selectedIndustryId, kit_ids: selectedKitIds },
        { headers: authHeaderObj() }
      );
      dispatch(setAlert({ type: "success", message: "Kit-to-Industry mappings saved" }));
      setSelectedKitIds([]);
      await fetchData();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save mappings" }));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMapping = async (mapId) => {
    try {
      await axios.delete(
        `${API_URL}/industry-types/kit-mappings/${mapId}?unique_id=${moduleUniqueId}&req_for=delete`,
        { headers: authHeaderObj() }
      );
      dispatch(setAlert({ type: "success", message: "Mapping removed" }));
      await fetchData();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to remove mapping" }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-surface rounded-3xl border border-border p-6 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-black text-text-primary flex items-center gap-2">
            <FaLink className="text-primary" /> Map Multiple Kits to Industries (Many-to-Many)
          </h3>
          <p className="text-xs text-text-secondary">
            Assign one or more Combo Kits to an Industry. A single kit can belong to multiple industries simultaneously.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-[10px] font-bold uppercase text-text-secondary mb-1">Target Industry</label>
            <select
              value={selectedIndustryId}
              onChange={(e) => setSelectedIndustryId(e.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text-primary font-semibold"
            >
              {industries.map((ind) => (
                <option key={ind.id} value={ind.id}>
                  {ind.name} {ind.code ? `(${ind.code})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-text-secondary mb-1">Search Solar Kits</label>
            <div className="relative">
              <FaSearch className="absolute left-3 top-2.5 text-text-muted text-xs" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search combo kits..."
                className="w-full rounded-xl border border-border bg-surface pl-8 pr-3 py-2 text-xs text-text-primary"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={handleSaveMappings} loading={saving} disabled={!selectedIndustryId || selectedKitIds.length === 0} className="rounded-xl text-xs">
              Map {selectedKitIds.length} Selected Kit(s)
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto p-2 rounded-2xl border border-border bg-surface-hover/20">
          {filteredKits.map((k) => {
            const checked = selectedKitIds.includes(k.id);
            return (
              <button
                type="button"
                key={k.id}
                onClick={() => toggleKit(k.id)}
                className={`flex items-center justify-between p-2.5 rounded-xl border text-left text-xs transition ${
                  checked ? "bg-primary/10 border-primary text-primary font-bold" : "bg-surface border-border text-text-primary hover:bg-surface-hover"
                }`}
              >
                <span className="truncate flex items-center gap-2"><FaBoxes className="shrink-0" /> {k.name}</span>
                {k.capacity ? <span className="text-[10px] opacity-70 shrink-0 ml-2">{k.capacity} kW</span> : null}
              </button>
            );
          })}
          {!loading && filteredKits.length === 0 && (
            <div className="col-span-full py-6 text-center text-xs text-text-secondary">No active combo kits found.</div>
          )}
        </div>
      </div>

      {/* EXISTING MAPPINGS TABLE */}
      <div className="bg-surface rounded-3xl border border-border p-6 shadow-sm">
        <h4 className="text-sm font-black text-text-primary mb-4">Active Kit-to-Industry Mappings ({mappings.length})</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[10px] uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="py-2.5 px-3">Kit Name</th>
                <th className="py-2.5 px-3">Capacity</th>
                <th className="py-2.5 px-3">Mapped Industry</th>
                <th className="py-2.5 px-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {mappings.map((m) => (
                <tr key={m.id} className="hover:bg-surface-hover/50">
                  <td className="py-2.5 px-3 font-bold text-text-primary">{m.kit_name}</td>
                  <td className="py-2.5 px-3 text-text-secondary">{m.kit_capacity ? `${m.kit_capacity} kW` : "—"}</td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-bold text-[11px]">
                      <FaIndustry size={10} /> {m.industry_name}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button onClick={() => handleRemoveMapping(m.id)} className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500">
                      <FaTrash />
                    </button>
                  </td>
                </tr>
              ))}
              {mappings.length === 0 && (
                <tr><td colSpan={4} className="py-6 text-center text-text-secondary">No many-to-many mappings added yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
