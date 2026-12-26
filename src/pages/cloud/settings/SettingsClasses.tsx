import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudClassService } from "@services/cloud/ClassService";
import { CloudLevelService } from "@services/cloud/LevelService";
import { CloudStaffService } from "@services/cloud/StaffService";
import { rest } from "@/lib/supabaseClient";
import { formatSignatureImage, cleanSavedSignature } from "@/lib/signatureImage";
import { CloudTemplateSettingsService } from "@services/cloud/TemplateSettingsService";
import type { ClassRow as BaseClassRow, LevelRow, UserProfileRow } from "@/types/database";

type ClassRow = BaseClassRow & { class_teacher_signature_data_url?: string | null };

const BLANK_FORM = { levelId: "", name: "", code: "", capacity: "" };

/**
 * Settings -> Classes. Creating a class, and assigning which staff
 * member is that class's teacher. The class-teacher list offers active
 * teachers AND school administrators, so a head teacher who also teaches
 * a class can pick himself without needing a second teacher account.
 */
export function SettingsClasses() {
  const { profile } = useCloudAuth();
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [levels, setLevels] = useState<LevelRow[]>([]);
  const [staff, setStaff] = useState<UserProfileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(BLANK_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  const [sigBusyId, setSigBusyId] = useState<string | null>(null);
  const [sigError, setSigError] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanMsg, setCleanMsg] = useState<string | null>(null);
  const sigInput = useRef<HTMLInputElement>(null);
  const sigClassId = useRef<string | null>(null);

  // Teachers first, then school administrators (labelled), each by name.
  const teachers = useMemo(
    () =>
      staff
        .filter((s) => (s.role === "teacher" || s.role === "school_admin") && s.is_active)
        .sort((a, b) => {
          if (a.role !== b.role) return a.role === "teacher" ? -1 : 1;
          return a.full_name.localeCompare(b.full_name);
        }),
    [staff]
  );
  const levelName = (id: string) => levels.find((l) => l.id === id)?.name ?? "Unknown level";

  function load() {
    setLoading(true);
    setLoadError(null);
    Promise.all([CloudClassService.list(undefined, profile?.school_id), CloudLevelService.list(profile?.school_id), CloudStaffService.list()])
      .then(([classRows, levelRows, staffRows]) => {
        setClasses(classRows);
        setLevels(levelRows);
        setStaff(staffRows);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Could not load classes."))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!profile?.school_id) return;
    setCreating(true);
    setCreateError(null);
    try {
      await CloudClassService.create({
        schoolId: profile.school_id,
        levelId: form.levelId,
        name: form.name.trim(),
        code: form.code.trim(),
        capacity: form.capacity.trim() === "" ? null : Number(form.capacity),
      });
      setForm(BLANK_FORM);
      setShowForm(false);
      load();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create this class.");
    } finally {
      setCreating(false);
    }
  }

  async function handleAssign(classId: string, teacherUserId: string) {
    setAssigningId(classId);
    setAssignError(null);
    try {
      await CloudClassService.assignTeacher(classId, teacherUserId === "" ? null : teacherUserId);
      load();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : "Could not update the class teacher.");
    } finally {
      setAssigningId(null);
    }
  }

  async function saveSignature(classId: string, dataUrl: string | null) {
    setSigBusyId(classId);
    setSigError(null);
    try {
      await rest.rpc<void>("set_class_teacher_signature", { p_class_id: classId, p_data_url: dataUrl });
      setClasses((prev) => prev.map((c) => (c.id === classId ? { ...c, class_teacher_signature_data_url: dataUrl } : c)));
    } catch (err) {
      setSigError(err instanceof Error ? err.message : "Could not save the signature.");
    } finally {
      setSigBusyId(null);
    }
  }

  // Re-clean every signature saved by the old clean-up (head teacher + all class teachers).
  async function handleCleanAll() {
    if (!window.confirm("Clean up all saved signatures (head teacher and class teachers) and colour them blue? Ones that are already clean and blue are left alone.")) return;
    setCleaning(true);
    setCleanMsg(null);
    setSigError(null);
    let cleaned = 0;
    let already = 0;
    const failed: string[] = [];
    try {
      if (profile?.school_id) {
        const settings = await CloudTemplateSettingsService.get(profile.school_id);
        if (settings.headTeacherSignatureDataUrl) {
          try {
            const fixed = await cleanSavedSignature(settings.headTeacherSignatureDataUrl);
            if (fixed) {
              const { updatedAt: _updatedAt, ...values } = settings;
              await CloudTemplateSettingsService.save(profile.school_id, { ...values, headTeacherSignatureDataUrl: fixed });
              cleaned++;
            } else already++;
          } catch {
            failed.push("Head teacher");
          }
        }
      }
      for (const c of classes) {
        if (!c.class_teacher_signature_data_url) continue;
        try {
          const fixed = await cleanSavedSignature(c.class_teacher_signature_data_url);
          if (fixed) {
            await saveSignature(c.id, fixed);
            cleaned++;
          } else already++;
        } catch {
          failed.push(c.name);
        }
      }
      setCleanMsg(
        `Cleaned ${cleaned}, already clean ${already}` +
          (failed.length ? `. Could not clean: ${failed.join(", ")} - please upload those again from the original photo.` : ".") +
          (cleaned ? " Generate the reports again to see the new signatures on the cards." : "")
      );
    } catch (err) {
      setSigError(err instanceof Error ? err.message : "Could not clean the signatures.");
    } finally {
      setCleaning(false);
    }
  }

  async function handleSignatureFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const classId = sigClassId.current;
    if (!file || !classId) return;
    setSigError(null);
    try {
      await saveSignature(classId, await formatSignatureImage(file));
    } catch (err) {
      setSigError(err instanceof Error ? err.message : "Could not read that image.");
    }
  }

  return (
    <div>
      <input ref={sigInput} type="file" accept="image/*" className="d-none" onChange={handleSignatureFile} />
      <div className="d-flex align-items-center justify-content-between mb-3">
        <h2 className="h6 fw-bold mb-0">Classes</h2>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-outline-secondary btn-sm" disabled={cleaning} onClick={() => void handleCleanAll()}>
            {cleaning ? "Cleaning…" : "Clean up saved signatures"}
          </button>
          <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setShowForm((s) => !s)}>
            {showForm ? "Cancel" : "Add class"}
          </button>
        </div>
      </div>

      {loadError && <div className="alert alert-danger py-2">{loadError}</div>}
      {createError && <div className="alert alert-danger py-2">{createError}</div>}
      {assignError && <div className="alert alert-danger py-2">{assignError}</div>}
      {sigError && <div className="alert alert-danger py-2">{sigError}</div>}
      {cleanMsg && <div className="alert alert-success py-2 small">{cleanMsg}</div>}
      {teachers.length === 0 && !loading && (
        <div className="alert alert-warning py-2 small">
          No staff available to assign yet - add a teacher under Staff before you can assign a class teacher.
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="actrs-card p-3 mb-3">
          <div className="row g-2">
            <div className="col-md-4">
              <label className="form-label small">Level</label>
              <select
                className="form-select form-select-sm"
                value={form.levelId}
                onChange={(e) => setForm((f) => ({ ...f, levelId: e.target.value }))}
                required
              >
                <option value="">Select a level…</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label small">Class name</label>
              <input
                className="form-control form-control-sm"
                placeholder="e.g. KG1 Blue"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div className="col-md-2">
              <label className="form-label small">Code</label>
              <input
                className="form-control form-control-sm"
                placeholder="e.g. KG1B"
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                required
              />
            </div>
            <div className="col-md-2">
              <label className="form-label small">Capacity</label>
              <input
                type="number"
                min={0}
                className="form-control form-control-sm"
                value={form.capacity}
                onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
              />
            </div>
          </div>
          <button className="btn btn-primary btn-sm mt-3" type="submit" disabled={creating}>
            {creating ? "Adding…" : "Add class"}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-muted small mb-0">Loading…</p>
      ) : classes.length === 0 ? (
        <p className="text-muted small mb-0">No classes yet.</p>
      ) : (
        <div className="actrs-card p-0">
          <table className="table mb-0 align-middle">
            <thead>
              <tr>
                <th>Class</th>
                <th>Level</th>
                <th style={{ width: 280 }}>Class teacher</th>
                <th style={{ width: 230 }}>Class teacher's signature</th>
                <th style={{ width: 120 }}></th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="fw-semibold">{c.name}</div>
                    <div className="text-muted small">{c.code}</div>
                  </td>
                  <td>{levelName(c.level_id)}</td>
                  <td>
                    <select
                      className="form-select form-select-sm"
                      value={c.class_teacher_id ?? ""}
                      disabled={assigningId === c.id}
                      onChange={(e) => handleAssign(c.id, e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.full_name}
                          {t.role === "school_admin" ? " (administrator)" : ""}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div className="d-flex align-items-center gap-2">
                      <div
                        className="border rounded d-flex align-items-center justify-content-center bg-white"
                        style={{ width: 90, height: 40, overflow: "hidden" }}
                      >
                        {c.class_teacher_signature_data_url ? (
                          <img
                            src={c.class_teacher_signature_data_url}
                            alt="Class teacher signature"
                            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                          />
                        ) : (
                          <span className="text-muted" style={{ fontSize: 11 }}>
                            None
                          </span>
                        )}
                      </div>
                      <div className="d-flex flex-column">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm py-0"
                          disabled={sigBusyId === c.id}
                          onClick={() => {
                            sigClassId.current = c.id;
                            sigInput.current?.click();
                          }}
                        >
                          {sigBusyId === c.id ? "Saving…" : c.class_teacher_signature_data_url ? "Replace" : "Upload"}
                        </button>
                        {c.class_teacher_signature_data_url && (
                          <button
                            type="button"
                            className="btn btn-link btn-sm text-danger p-0"
                            disabled={sigBusyId === c.id}
                            onClick={() => void saveSignature(c.id, null)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>
                    <Link to={`/classes/${c.id}/promote`} className="btn btn-outline-secondary btn-sm">
                      Promote
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
