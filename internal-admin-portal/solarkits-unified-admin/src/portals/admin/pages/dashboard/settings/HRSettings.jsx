import { useState, useEffect, useCallback } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import axios from "axios";
import {
  FaUserShield,
  FaPlus,
  FaSearch,
  FaEdit,
  FaTrash,
  FaToggleOn,
  FaToggleOff,
  FaSyncAlt,
  FaCalendarAlt,
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import PageHeader from "@/components/PageHeader";
import Dialog from "@/components/Dialog";
import Button from "@/components/Button";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = import.meta.env.VITE_API_URL || "";
const HR_BASE = `${API_URL}/admin-api/hr-settings`;

const EMPTY_FORM = {
  employee_id: "",
  incharge_user_id: "",
  department_id: "",
  scope_label: "All Assigned Modules",
  start_date: "",
  end_date: "",
  reason: "",
  is_active: true,
};

function TemporaryInchargeSettingPage() {
  const dispatch = useDispatch();
  const [settings, setSettings] = useState([]);
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadStaff = useCallback(async () => {
    try {
      const res = await axios.get(`${HR_BASE}/staff-options`, { headers: authHeaderObj() });
      const data = res.data?.data || {};
      setUsers(Array.isArray(data.users) ? data.users : []);
      setDepartments(Array.isArray(data.departments) ? data.departments : []);
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to load staff options" }));
    }
  }, [dispatch]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeOnly) params.append("active_only", "true");
      if (search.trim()) params.append("search", search.trim());
      const res = await axios.get(`${HR_BASE}/temporary-incharge?${params.toString()}`, { headers: authHeaderObj() });
      setSettings(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to load temporary in-charge settings" }));
    } finally {
      setLoading(false);
    }
  }, [activeOnly, search, dispatch]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (item) => {
    setEditingId(item._id);
    setForm({
      employee_id: item.employee_id?._id || item.employee_id || "",
      incharge_user_id: item.incharge_user_id?._id || item.incharge_user_id || "",
      department_id: item.department_id?._id || item.department_id || "",
      scope_label: item.scope_label || "All Assigned Modules",
      start_date: item.start_date ? new Date(item.start_date).toISOString().slice(0, 10) : "",
      end_date: item.end_date ? new Date(item.end_date).toISOString().slice(0, 10) : "",
      reason: item.reason || "",
      is_active: Boolean(item.is_active),
    });
    setDialogOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await axios.put(`${HR_BASE}/temporary-incharge/${editingId}`, form, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Temporary in-charge updated." }));
      } else {
        await axios.post(`${HR_BASE}/temporary-incharge`, form, { headers: authHeaderObj() });
        dispatch(setAlert({ type: "success", message: "Temporary in-charge assigned." }));
      }
      setDialogOpen(false);
      loadSettings();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save setting" }));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item) => {
    try {
      await axios.put(
        `${HR_BASE}/temporary-incharge/${item._id}`,
        { is_active: !item.is_active },
        { headers: authHeaderObj() }
      );
      loadSettings();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to update status" }));
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Remove this temporary in-charge assignment?")) return;
    try {
      await axios.delete(`${HR_BASE}/temporary-incharge/${id}`, { headers: authHeaderObj() });
      dispatch(setAlert({ type: "success", message: "Temporary in-charge removed." }));
      loadSettings();
    } catch (err) {
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to delete setting" }));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Temporary In-Charge Settings"
        subtitle="Delegate temporary responsibilities when an employee is on leave or unavailable"
        icon={FaUserShield}
        actions={
          <Button onClick={openCreate} className="flex items-center gap-2">
            <FaPlus /> Assign Temporary In-Charge
          </Button>
        }
      />

      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <FaSearch className="absolute left-3 top-3 text-text-muted text-xs" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee, in-charge, department, or reason..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-border bg-bg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={activeOnly}
              onChange={(e) => setActiveOnly(e.target.checked)}
              className="rounded border-border"
            />
            Active Only
          </label>
          <button
            type="button"
            onClick={loadSettings}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-border hover:bg-surface-hover flex items-center gap-1.5 text-text-primary cursor-pointer"
          >
            <FaSyncAlt className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-hover/60 border-b border-border text-text-secondary uppercase tracking-wider font-bold">
              <tr>
                <th className="p-3.5">Employee (On Leave)</th>
                <th className="p-3.5">Temporary In-Charge</th>
                <th className="p-3.5">Department / Scope</th>
                <th className="p-3.5">Duration</th>
                <th className="p-3.5">Reason</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-text-secondary">Loading temporary in-charge records...</td>
                </tr>
              ) : settings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-text-secondary">
                    No temporary in-charge assignments found. Click "Assign Temporary In-Charge" to create one.
                  </td>
                </tr>
              ) : (
                settings.map((item) => (
                  <tr key={item._id} className="hover:bg-surface-hover/40 transition-colors">
                    <td className="p-3.5">
                      <div className="font-semibold text-text-primary">{item.employee_id?.name || "N/A"}</div>
                      <div className="text-[11px] text-text-secondary">{item.employee_id?.email || ""}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold text-primary">{item.incharge_user_id?.name || "N/A"}</div>
                      <div className="text-[11px] text-text-secondary">{item.incharge_user_id?.email || ""}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-medium text-text-primary">
                        {item.department_id?.department_name || item.department_id?.name || "All Departments"}
                      </div>
                      <div className="text-[11px] text-text-secondary">{item.scope_label || "All Assigned Modules"}</div>
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-text-primary font-medium">
                        <FaCalendarAlt className="text-text-muted text-[11px]" />
                        <span>
                          {item.start_date ? new Date(item.start_date).toLocaleDateString() : "-"} →{" "}
                          {item.end_date ? new Date(item.end_date).toLocaleDateString() : "-"}
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5 text-text-secondary max-w-[220px] truncate" title={item.reason}>
                      {item.reason || "—"}
                    </td>
                    <td className="p-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          item.is_active
                            ? "bg-emerald-500/15 text-emerald-600"
                            : "bg-slate-200 dark:bg-slate-700 text-text-secondary"
                        }`}
                      >
                        {item.is_active ? <FaToggleOn className="text-sm" /> : <FaToggleOff className="text-sm" />}
                        {item.is_active ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="p-3.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="p-1.5 rounded-lg text-primary hover:bg-primary/10 cursor-pointer"
                        title="Edit"
                      >
                        <FaEdit />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item._id)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        title="Delete"
                      >
                        <FaTrash />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editingId ? "Edit Temporary In-Charge" : "Assign Temporary In-Charge"}
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-text-secondary mb-1">Employee (On Leave) *</label>
              <select
                required
                value={form.employee_id}
                onChange={(e) => setForm((p) => ({ ...p, employee_id: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              >
                <option value="">Select Employee</option>
                {users.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name} {u.role_name ? `(${u.role_name})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-text-secondary mb-1">Temporary In-Charge *</label>
              <select
                required
                value={form.incharge_user_id}
                onChange={(e) => setForm((p) => ({ ...p, incharge_user_id: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              >
                <option value="">Select In-Charge</option>
                {users.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name} {u.role_name ? `(${u.role_name})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-text-secondary mb-1">Department (Optional)</label>
              <select
                value={form.department_id}
                onChange={(e) => setForm((p) => ({ ...p, department_id: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-text-secondary mb-1">Responsibility Scope</label>
              <input
                type="text"
                value={form.scope_label}
                onChange={(e) => setForm((p) => ({ ...p, scope_label: e.target.value }))}
                placeholder="e.g. All Assigned Modules / Order Approvals"
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-text-secondary mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={form.start_date}
                onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              />
            </div>
            <div>
              <label className="block font-semibold text-text-secondary mb-1">End Date *</label>
              <input
                type="date"
                required
                value={form.end_date}
                onChange={(e) => setForm((p) => ({ ...p, end_date: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-text-secondary mb-1">Reason / Notes</label>
            <textarea
              rows={2}
              value={form.reason}
              onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
              placeholder="Reason for temporary handover..."
              className="w-full p-2.5 rounded-xl border border-border bg-bg text-text-primary"
            />
          </div>

          <label className="flex items-center gap-2 font-medium text-text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
            />
            Active Assignment
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Update Assignment" : "Save Assignment"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export default function HRSettings() {
  return (
    <Routes>
      <Route path="/temporary-incharge-setting" element={<TemporaryInchargeSettingPage />} />
      <Route path="/" element={<Navigate to="temporary-incharge-setting" replace />} />
      <Route path="*" element={<Navigate to="temporary-incharge-setting" replace />} />
    </Routes>
  );
}
