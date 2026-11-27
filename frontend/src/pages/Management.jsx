import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resourcesApi } from '../api/resources';
import { api, apiUrl, getToken, API_BASE } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PageHeader, StatCard, EmptyState } from '../components/PageUI';
import { useAutoRefresh, AUTO_REFRESH_MS } from '../hooks/useAutoRefresh';


const ACTION_META = {
  'resource.created':          { icon: '📤', verb: 'Published',                 accent: 'var(--brand)' },
  'resource.approved':         { icon: '✅', verb: 'Approved',                  accent: 'var(--success)' },
  'resource.rejected':         { icon: '❌', verb: 'Rejected',                  accent: 'var(--danger)' },
  'resource.version_uploaded': { icon: '🔄', verb: 'Uploaded a new version of',  accent: 'var(--brand-500)' },
  'member.role_changed':       { icon: '👤', verb: 'Changed role of',           accent: '#7c3aed' },
  'members.csv_imported':      { icon: '📋', verb: 'Imported class list',       accent: 'var(--brand)' },
  'members.passwords_reset':   { icon: '🔐', verb: 'Reset passwords for',       accent: 'var(--warning)' },
  'members.exported':          { icon: '📥', verb: 'Exported members',          accent: 'var(--brand)' },
  'attendance.export_downloaded': { icon: '📥', verb: 'Downloaded attendance report', accent: 'var(--brand)' },
};

function actionMeta(action) {
  return ACTION_META[action] || { icon: '•', verb: action, accent: 'var(--slate-500)' };
}


// ═════════════════════════════════════════════════════════════
// Profile completion helper
// ═════════════════════════════════════════════════════════════
function memberCompletion(m) {
  const hasPhone = !!(m.phone_number && String(m.phone_number).trim());
  const hasIndex = !!(m.index_number && String(m.index_number).trim());
  const missing = [];
  if (!hasPhone) missing.push('phone');
  if (!hasIndex) missing.push('index');
  return {
    complete: hasPhone && hasIndex,
    hasPhone,
    hasIndex,
    missing,
  };
}


// ═════════════════════════════════════════════════════════════
// MAIN PAGE — role-aware tabs
// ═════════════════════════════════════════════════════════════
export default function Management() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState('pending');

  const safeTab = tab === 'audit' && !isAdmin ? 'pending' : tab;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Moderation"
        title="Management"
        subtitle={
          isAdmin
            ? 'Review contributions, inspect the audit trail, and manage the class roster.'
            : 'Review contributions and manage the class roster.'
        }
      />

      <div className="manage-tabs">
        <TabButton active={safeTab === 'pending'} onClick={() => setTab('pending')}>
          Pending approvals
        </TabButton>
        {isAdmin && (
          <TabButton active={safeTab === 'audit'} onClick={() => setTab('audit')}>
            Audit log
          </TabButton>
        )}
        <TabButton active={safeTab === 'members'} onClick={() => setTab('members')}>
          Members
        </TabButton>
      </div>

      {safeTab === 'pending' && <PendingPanel />}
      {safeTab === 'audit' && isAdmin && <AuditPanel />}
      {safeTab === 'members' && <MembersPanel />}
    </div>
  );
}


function TabButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '10px 16px',
        background: 'transparent',
        border: 'none',
        borderBottom: `2px solid ${active ? 'var(--brand)' : 'transparent'}`,
        color: active ? 'var(--brand)' : 'var(--text-muted)',
        fontWeight: 600,
        fontSize: 14,
        cursor: 'pointer',
        marginBottom: -1,
        transition: 'all 140ms ease',
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </button>
  );
}


// ═════════════════════════════════════════════════════════════
// PENDING APPROVALS
// ═════════════════════════════════════════════════════════════
function PendingPanel() {
  const [pending, setPending] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [noteById, setNoteById] = useState({});
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setErr('');
    try {
      const d = await resourcesApi.list({ status: 'pending' });
      setPending(d.results || []);
    } catch (e) {
      if (!silent) setErr(`Failed to load pending: ${e.message}`);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(() => load({ silent: true }), AUTO_REFRESH_MS);

  async function decide(id, decision) {
    setErr('');
    setMsg('');
    setBusyId(id);

    const removed = pending.find((r) => r.id === id);
    setPending((list) => list.filter((r) => r.id !== id));

    try {
      await resourcesApi.review(id, decision, noteById[id] || '');
      setMsg(
        decision === 'approved'
          ? `Approved "${removed?.title}" — now visible to the class.`
          : `Rejected "${removed?.title}".`
      );
      await load({ silent: true });
    } catch (e) {
      if (removed) setPending((list) => [removed, ...list]);
      setErr(`Could not ${decision}: ${e.message}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="stats-row" style={{ marginBottom: 20 }}>
        <StatCard
          icon="⏳"
          label="Awaiting review"
          value={pending.length}
          accent="var(--warning)"
          highlight={pending.length > 0}
        />
        <StatCard
          icon="👥"
          label="Contributors"
          value={new Set(pending.map((r) => r.uploaded_by)).size}
        />
        <StatCard icon="📚" label="Total pending" value={pending.length} />
      </div>

      <div style={{ marginBottom: 12 }}>
        <button onClick={() => load()} disabled={loading} style={{ padding: '7px 14px', fontSize: 13 }}>
          ↻ Refresh
        </button>
      </div>

      {err && (
        <div role="alert" style={{
          padding: '12px 16px', background: 'var(--danger-bg)',
          color: 'var(--danger)', borderRadius: 'var(--radius-sm)',
          fontSize: 14, marginBottom: 16, border: '1px solid #fecaca',
        }}>
          <strong>Error:</strong> {err}
        </div>
      )}

      {msg && (
        <div style={{
          padding: '12px 16px', background: 'var(--success-bg)',
          color: 'var(--success)', borderRadius: 'var(--radius-sm)',
          fontSize: 14, marginBottom: 16, border: '1px solid #bbf7d0',
        }}>{msg}</div>
      )}

      {loading && (
        <div style={{ display: 'grid', placeItems: 'center', padding: 40 }}>
          <span className="spinner spinner-dark" style={{ width: 26, height: 26, borderWidth: 3 }} />
        </div>
      )}

      {!loading && pending.length === 0 && !err && (
        <EmptyState
          icon="✅"
          title="All caught up"
          body="No pending submissions right now."
        />
      )}

      {!loading && pending.length > 0 && (
        <div className="stagger" style={{ display: 'grid', gap: 12 }}>
          {pending.map((r) => (
            <div key={r.id} className="card" style={{ padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: 16 }}>{r.title}</h3>
                <span className="badge badge-warning">pending</span>
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                {r.course_name} · {r.resource_type.replace('_', ' ')} · by {r.uploaded_by_name} · {new Date(r.created_at).toLocaleString()}
              </p>
              {r.description && (
                <p style={{
                  marginTop: 12, fontSize: 14, color: 'var(--slate-700)',
                  padding: '10px 14px', background: 'var(--slate-50)',
                  borderRadius: 'var(--radius-sm)', lineHeight: 1.55,
                }}>{r.description}</p>
              )}
              <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
                <input
                  placeholder="Review note (optional)"
                  value={noteById[r.id] || ''}
                  onChange={(e) => setNoteById({ ...noteById, [r.id]: e.target.value })}
                  disabled={busyId === r.id}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    onClick={() => decide(r.id, 'approved')}
                    className="btn-success"
                    disabled={busyId !== null}
                    style={{ padding: '8px 16px' }}
                  >
                    {busyId === r.id ? 'Approving…' : '✓ Approve'}
                  </button>
                  <button
                    onClick={() => decide(r.id, 'rejected')}
                    className="btn-danger"
                    disabled={busyId !== null}
                    style={{ padding: '8px 16px' }}
                  >
                    ✕ Reject
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


// ═════════════════════════════════════════════════════════════
// AUDIT LOG (admin only)
// ═════════════════════════════════════════════════════════════
function AuditPanel() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) { setLoading(true); setErr(''); }
    try {
      const qs = filter ? `?action=${encodeURIComponent(filter)}` : '';
      const d = await api.get(`/audit-logs/${qs}`);
      setEntries(d.results || []);
    } catch (e) {
      if (!silent) setErr(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(() => load({ silent: true }), AUTO_REFRESH_MS);

  const totals = entries.reduce((acc, e) => {
    acc[e.action] = (acc[e.action] || 0) + 1;
    return acc;
  }, {});

  return (
    <div>
      <div className="stats-row" style={{ marginBottom: 20 }}>
        <StatCard icon="✅" label="Approvals" value={totals['resource.approved'] || 0} accent="var(--success)" />
        <StatCard icon="❌" label="Rejections" value={totals['resource.rejected'] || 0} accent="var(--danger)" />
        <StatCard icon="📤" label="Direct publishes" value={totals['resource.created'] || 0} accent="var(--brand)" />
        <StatCard icon="🔄" label="Version uploads" value={totals['resource.version_uploaded'] || 0} accent="var(--brand-500)" />
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <FilterChip active={!filter} onClick={() => setFilter('')}>All</FilterChip>
        <FilterChip active={filter === 'resource.approved'} onClick={() => setFilter('resource.approved')}>Approved</FilterChip>
        <FilterChip active={filter === 'resource.rejected'} onClick={() => setFilter('resource.rejected')}>Rejected</FilterChip>
        <FilterChip active={filter === 'resource.created'} onClick={() => setFilter('resource.created')}>Published</FilterChip>
        <FilterChip active={filter === 'resource.version_uploaded'} onClick={() => setFilter('resource.version_uploaded')}>Version uploads</FilterChip>
        <FilterChip active={filter === 'member.role_changed'} onClick={() => setFilter('member.role_changed')}>Role changes</FilterChip>
        <FilterChip active={filter === 'members.csv_imported'} onClick={() => setFilter('members.csv_imported')}>CSV imports</FilterChip>
        <FilterChip active={filter === 'members.exported'} onClick={() => setFilter('members.exported')}>Exports</FilterChip>
        <button
          onClick={() => load()}
          disabled={loading}
          style={{ marginLeft: 'auto', padding: '6px 14px', fontSize: 13 }}
        >
          ↻ Refresh
        </button>
      </div>

      {err && (
        <div role="alert" style={{
          padding: '12px 16px', background: 'var(--danger-bg)',
          color: 'var(--danger)', borderRadius: 'var(--radius-sm)',
          fontSize: 14, marginBottom: 16, border: '1px solid #fecaca',
        }}>
          <strong>Error:</strong> {err}
        </div>
      )}

      {loading && (
        <div style={{ display: 'grid', placeItems: 'center', padding: 40 }}>
          <span className="spinner spinner-dark" style={{ width: 26, height: 26, borderWidth: 3 }} />
        </div>
      )}

      {!loading && !err && entries.length === 0 && (
        <EmptyState
          icon="📋"
          title="No activity yet"
          body="Approve, reject, or publish a resource and it will appear here."
        />
      )}

      {!loading && entries.length > 0 && (
        <div className="stagger" style={{ display: 'grid', gap: 8 }}>
          {entries.map((e) => <AuditRow key={e.id} entry={e} />)}
        </div>
      )}
    </div>
  );
}


function AuditRow({ entry }) {
  const meta = actionMeta(entry.action);
  const title = entry.details?.title || `#${entry.target_id}`;
  const note = entry.details?.note;
  const version = entry.details?.version;
  const oldRole = entry.details?.old_role;
  const newRole = entry.details?.new_role;
  const created = entry.details?.created;
  const updated = entry.details?.updated;
  const count = entry.details?.count;
  const fmt = entry.details?.format;

  if (entry.action === 'members.csv_imported') {
    return (
      <div className="card" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: `${meta.accent}15`, display: 'grid', placeItems: 'center', fontSize: 18, flexShrink: 0 }}>
            {meta.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14 }}>
              <strong>{entry.actor_name}</strong>{' '}
              <span style={{ color: 'var(--slate-600)' }}>imported class list</span>{' '}
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                (created {created || 0}, updated {updated || 0})
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
              {new Date(entry.created_at).toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (entry.action === 'members.passwords_reset') {
    return (
      <div className="card" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: `${meta.accent}15`, display: 'grid', placeItems: 'center', fontSize: 18, flexShrink: 0 }}>
            {meta.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14 }}>
              <strong>{entry.actor_name}</strong>{' '}
              <span style={{ color: 'var(--slate-600)' }}>reset passwords for</span>{' '}
              <strong>{count || 0} account(s)</strong>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
              {new Date(entry.created_at).toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (entry.action === 'members.exported') {
    return (
      <div className="card" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: `${meta.accent}15`, display: 'grid', placeItems: 'center', fontSize: 18, flexShrink: 0 }}>
            {meta.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14 }}>
              <strong>{entry.actor_name}</strong>{' '}
              <span style={{ color: 'var(--slate-600)' }}>exported members as</span>{' '}
              <strong>{fmt || 'csv'}</strong>{' '}
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                ({count || 0} records)
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
              {new Date(entry.created_at).toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: `${meta.accent}15`, display: 'grid', placeItems: 'center', fontSize: 18, flexShrink: 0 }}>
          {meta.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, lineHeight: 1.4 }}>
            <strong style={{ color: 'var(--text)' }}>{entry.actor_name}</strong>{' '}
            <span style={{ color: 'var(--slate-600)' }}>{meta.verb}</span>{' '}
            <strong style={{ color: 'var(--text)' }}>{title}</strong>
            {version && (
              <span style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px', borderRadius: 4, background: 'var(--slate-100)', color: 'var(--slate-600)', fontWeight: 600 }}>
                v{version}
              </span>
            )}
            {oldRole && newRole && (
              <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                ({oldRole} → {newRole})
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
            {new Date(entry.created_at).toLocaleString()}
          </div>
          {note && (
            <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--slate-50)', borderLeft: '2px solid var(--slate-300)', borderRadius: 'var(--radius-sm)', fontSize: 13, color: 'var(--slate-700)', lineHeight: 1.55, fontStyle: 'italic' }}>
              "{note}"
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


// ═════════════════════════════════════════════════════════════
// MEMBERS
// ═════════════════════════════════════════════════════════════
function MembersPanel() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [completenessFilter, setCompletenessFilter] = useState('');
  const [faceFilter, setFaceFilter] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [summary, setSummary] = useState(null);

  const [csvFile, setCsvFile] = useState(null);
  const [csvResult, setCsvResult] = useState(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [downloading, setDownloading] = useState(null);

  // qRef holds the last SUBMITTED search term, so background refresh
  // never fires a request based on half-typed input.
  const qRef = useRef('');

  const loadSummary = useCallback(async ({ silent = false } = {}) => {
    try {
      const d = await api.get('/members/summary/');
      setSummary(d);
    } catch {
      // silent — summary is a nice-to-have
    }
  }, []);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) { setLoading(true); setErr(''); }
    try {
      const params = new URLSearchParams();
      if (qRef.current) params.set('q', qRef.current);
      if (roleFilter) params.set('role', roleFilter);
      if (faceFilter) params.set('face', faceFilter);
      const qs = params.toString();
      const d = await api.get(`/members/${qs ? '?' + qs : ''}`);
      const list = Array.isArray(d) ? d : (d.results || []);
      setMembers(list);
    } catch (e) {
      if (!silent) setErr(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [roleFilter, faceFilter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadSummary(); }, [loadSummary]);

  useAutoRefresh(async () => {
    await Promise.all([
      load({ silent: true }),
      loadSummary({ silent: true }),
    ]);
  }, AUTO_REFRESH_MS);

  useEffect(() => {
    if (csvResult) {
      load({ silent: true });
      loadSummary({ silent: true });
    }
  }, [csvResult, load, loadSummary]);

    async function downloadMembers(format) {
    setDownloading(format);
    setErr('');
    try {
      const token = getToken();
      if (!token) {
        throw new Error('You are not signed in. Please log out and log back in.');
      }

      const url = `${API_BASE}/api/members/export/?format=${encodeURIComponent(format)}`;
      const res = await fetch(url, {
        headers: token ? { Authorization: `Token ${token}` } : {},
      });

      if (!res.ok) {
        throw new Error(`Download failed (${res.status} ${res.statusText}).`);
      }

      // Guard against the SPA-fallback gotcha: if the response is HTML,
      // the fetch hit the frontend host instead of the backend. Throw
      // a clear error rather than saving an HTML file as CSV/XLSX.
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new Error(
          'Got an HTML page instead of a file. The export request hit the ' +
          'frontend instead of the backend. Check that VITE_API_BASE_URL is ' +
          'set to https://compeng-portal.onrender.com on Vercel (or rely on ' +
          'the hardcoded fallback in client.js).'
        );
      }

      const blob = await res.blob();
      if (blob.size === 0) {
        throw new Error('Backend returned an empty file. Check Render logs for errors during export.');
      }

      const today = new Date().toISOString().slice(0, 10);
      const ext = format === 'xlsx' ? 'xlsx' : 'csv';
      const filename = `members-${today}.${ext}`;

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();

      // Give the browser time to open the blob before we destroy it.
      setTimeout(() => {
        try {
          a.remove();
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore — best-effort cleanup
        }
      }, 1000);
    } catch (e) {
      setErr(e.message);
    } finally {
      setTimeout(() => setDownloading(null), 1500);
    }
  }

  async function changeRole(member, newRole) {
    setErr('');
    setMsg('');
    setBusyId(member.id);
    try {
      await api.post(`/members/${member.id}/role/`, { role: newRole });
      setMsg(
        newRole === 'rep'
          ? `${member.display_name} is now a Course Rep.`
          : `${member.display_name} is now a Student.`
      );
      await load({ silent: true });
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId(null);
    }
  }

  async function uploadCsv(e) {
    e.preventDefault();
    if (!csvFile) { setErr('Choose a CSV file first.'); return; }
    setErr('');
    setMsg('');
    setCsvResult(null);
    setCsvBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', csvFile);
      const r = await api.post('/members/import-csv/', fd);
      setCsvResult(r);
      setCsvFile(null);
      await load({ silent: true });
    } catch (e) {
      setErr(e.message);
    } finally {
      setCsvBusy(false);
    }
  }

  async function resetPasswords() {
    if (!confirm('Reset ALL non-admin accounts to the general class password? Continue?')) return;
    setErr('');
    setMsg('');
    setResetBusy(true);
    try {
      const r = await api.post('/members/reset-passwords/', {});
      setMsg(`Reset ${r.reset} account(s). Password is now: ${r.password}`);
    } catch (e) {
      setErr(e.message);
    } finally {
      setResetBusy(false);
    }
  }

  const totals = {
    total: members.length,
    students: members.filter((m) => m.role === 'student').length,
    reps: members.filter((m) => m.role === 'rep').length,
    admins: members.filter((m) => m.role === 'admin').length,
  };

  const visibleMembers = useMemo(() => {
    if (!completenessFilter) return members;
    return members.filter((m) => {
      const { complete } = memberCompletion(m);
      return completenessFilter === 'complete' ? complete : !complete;
    });
  }, [members, completenessFilter]);

  const completeCount = summary?.complete ?? members.filter((m) => memberCompletion(m).complete).length;
  const incompleteCount = summary?.incomplete ?? (members.length - completeCount);

  const faceEnrolledCount = summary?.face_enrolled ?? members.filter((m) => m.face_enrolled).length;
  const faceNotEnrolledCount = summary?.face_not_enrolled ?? (members.length - faceEnrolledCount);

  return (
    <div>
      {isAdmin && (
        <div className="card" style={{ padding: 20, marginBottom: 20, borderLeft: '3px solid var(--brand)' }}>
          <div style={{
            display: 'flex', justifyContent: 'space-between',
            alignItems: 'baseline', flexWrap: 'wrap', gap: 12, marginBottom: 12,
          }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>
              Class list management
            </h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => downloadMembers('csv')}
                disabled={downloading !== null}
                style={{ padding: '7px 14px', fontSize: 12, borderRadius: 'var(--radius-sm)' }}
              >
                {downloading === 'csv' ? '⏳ Preparing…' : '📥 Export CSV'}
              </button>
              <button
                type="button"
                onClick={() => downloadMembers('xlsx')}
                disabled={downloading !== null}
                style={{ padding: '7px 14px', fontSize: 12, borderRadius: 'var(--radius-sm)' }}
              >
                {downloading === 'xlsx' ? '⏳ Preparing…' : '📊 Export Excel'}
              </button>
            </div>
          </div>

          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.55 }}>
            Upload a CSV with three columns: <code>Reference number</code>,{' '}
            <code>Name</code>, <code>Number</code>. New students get the general class
            password. Existing students keep their password — only their name and
            number are updated. A header row is optional.
          </p>

          <form onSubmit={uploadCsv} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              disabled={csvBusy}
              style={{ flex: 1, minWidth: 220 }}
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={csvBusy || !csvFile}
              style={{ padding: '9px 16px' }}
            >
              {csvBusy ? 'Importing…' : 'Import'}
            </button>
          </form>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              onClick={resetPasswords}
              disabled={resetBusy}
              style={{
                padding: '7px 14px', fontSize: 12,
                borderRadius: 'var(--radius-sm)',
                background: '#fff', border: '1px solid var(--border-strong)',
                color: 'var(--slate-700)',
              }}
            >
              {resetBusy ? 'Resetting…' : '↺ Reset all passwords to class password'}
            </button>
          </div>

          {csvResult && (
            <div style={{
              marginTop: 14, padding: 14,
              background: csvResult.errors.length ? 'var(--warning-bg)' : 'var(--success-bg)',
              color: csvResult.errors.length ? 'var(--warning)' : 'var(--success)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 13,
              border: `1px solid ${csvResult.errors.length ? '#fde68a' : '#bbf7d0'}`,
              overflowWrap: 'anywhere',
            }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>
                ✅ Created {csvResult.created}, updated {csvResult.updated}
                {csvResult.errors.length > 0 && `, ${csvResult.errors.length} error(s)`}
              </div>
              {csvResult.duplicate_names_created > 0 && (
                <div style={{
                  fontSize: 12,
                  marginBottom: 6,
                  padding: '6px 10px',
                  background: 'rgba(180, 83, 9, 0.08)',
                  borderRadius: 'var(--radius-sm)',
                  color: '#92400e',
                }}>
                  ℹ️ {csvResult.duplicate_names_created} new record
                  {csvResult.duplicate_names_created === 1 ? '' : 's'} created with a name
                  that matches an existing student — different reference numbers, so both
                  are kept separately.
                </div>
              )}
              <div style={{ fontSize: 12, marginBottom: csvResult.errors.length ? 8 : 0 }}>
                General password: <code>{csvResult.password}</code>
              </div>
              {csvResult.errors.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {csvResult.errors.slice(0, 30).map((e, i) => (
                    <li key={i} style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{e}</li>
                  ))}
                  {csvResult.errors.length > 30 && (
                    <li style={{ fontSize: 12 }}>…and {csvResult.errors.length - 30} more</li>
                  )}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <div className="stats-row" style={{ marginBottom: 20 }}>
        <StatCard icon="👥" label="Total members" value={totals.total} accent="var(--brand)" />
        <StatCard icon="🎓" label="Students" value={totals.students} accent="var(--slate-500)" />
        <StatCard icon="🎯" label="Course reps" value={totals.reps} accent="var(--warning)" />
        <StatCard icon="🛡️" label="Admins" value={totals.admins} accent="var(--danger)" />
      </div>

      {summary && summary.total > 0 && (
        <div style={{
          padding: '14px 18px',
          marginBottom: 16,
          background: 'linear-gradient(90deg, #eff6ff 0%, #ffffff 100%)',
          border: '1px solid #bfdbfe',
          borderLeft: '4px solid var(--brand)',
          borderRadius: 'var(--radius)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--brand)',
              fontWeight: 700,
              marginBottom: 2,
            }}>
              Profile completeness
            </div>
            <div style={{ fontSize: 13, color: 'var(--slate-700)' }}>
              <strong style={{ color: 'var(--success)' }}>{summary.complete}</strong> complete
              {' · '}
              <strong style={{ color: 'var(--warning)' }}>{summary.incomplete}</strong> incomplete
              {' · '}
              {summary.missing_phone} missing phone
              {' · '}
              {summary.missing_index} missing index
            </div>
          </div>
          <div style={{
            fontSize: 32,
            fontWeight: 800,
            letterSpacing: '-0.04em',
            color: summary.complete >= summary.total * 0.9 ? 'var(--success)' : 'var(--warning)',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {summary.total > 0 ? Math.round((summary.complete / summary.total) * 100) : 0}%
          </div>
        </div>
      )}

      {summary && summary.face_enrolled !== undefined && summary.total > 0 && (
        <div style={{
          padding: '12px 18px',
          marginBottom: 16,
          background: 'linear-gradient(90deg, #f0fdf4 0%, #ffffff 100%)',
          border: '1px solid #bbf7d0',
          borderLeft: '4px solid var(--success)',
          borderRadius: 'var(--radius)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--success)',
              fontWeight: 700,
              marginBottom: 2,
            }}>
              Face enrollment
            </div>
            <div style={{ fontSize: 13, color: 'var(--slate-700)' }}>
              <strong style={{ color: 'var(--success)' }}>{summary.face_enrolled}</strong> enrolled
              {' · '}
              <strong>{summary.face_not_enrolled}</strong> not enrolled yet
            </div>
          </div>
          <div style={{
            fontSize: 32,
            fontWeight: 800,
            letterSpacing: '-0.04em',
            color: 'var(--success)',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {summary.total > 0 ? Math.round((summary.face_enrolled / summary.total) * 100) : 0}%
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          qRef.current = q;
          load();
        }}
        style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}
      >
        <input
          placeholder="Search by name, reference, index, or phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 200 }}
        />
        <button type="submit" className="btn-primary" style={{ padding: '8px 16px' }}>
          Search
        </button>
      </form>

      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <FilterChip active={!roleFilter} onClick={() => setRoleFilter('')}>All roles</FilterChip>
        <FilterChip active={roleFilter === 'student'} onClick={() => setRoleFilter('student')}>Students</FilterChip>
        <FilterChip active={roleFilter === 'rep'} onClick={() => setRoleFilter('rep')}>Course reps</FilterChip>
        <FilterChip active={roleFilter === 'admin'} onClick={() => setRoleFilter('admin')}>Admins</FilterChip>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{
          fontSize: 11,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--text-muted)',
          fontWeight: 600,
          marginRight: 4,
        }}>
          Profile:
        </span>
        <FilterChip
          active={!completenessFilter}
          onClick={() => setCompletenessFilter('')}
        >
          All ({members.length})
        </FilterChip>
        <FilterChip
          active={completenessFilter === 'complete'}
          onClick={() => setCompletenessFilter('complete')}
        >
          ✓ Complete ({completeCount})
        </FilterChip>
        <FilterChip
          active={completenessFilter === 'incomplete'}
          onClick={() => setCompletenessFilter('incomplete')}
        >
          ⚠ Incomplete ({incompleteCount})
        </FilterChip>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{
          fontSize: 11,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--text-muted)',
          fontWeight: 600,
          marginRight: 4,
        }}>
          Face:
        </span>
        <FilterChip
          active={!faceFilter}
          onClick={() => setFaceFilter('')}
        >
          All
        </FilterChip>
        <FilterChip
          active={faceFilter === 'enrolled'}
          onClick={() => setFaceFilter('enrolled')}
        >
          🧑 Enrolled ({faceEnrolledCount})
        </FilterChip>
        <FilterChip
          active={faceFilter === 'not_enrolled'}
          onClick={() => setFaceFilter('not_enrolled')}
        >
          Not enrolled ({faceNotEnrolledCount})
        </FilterChip>
      </div>

      {err && (
        <div role="alert" style={{
          padding: '12px 16px', background: 'var(--danger-bg)',
          color: 'var(--danger)', borderRadius: 'var(--radius-sm)',
          fontSize: 14, marginBottom: 16, border: '1px solid #fecaca',
          overflowWrap: 'anywhere',
        }}>
          <strong>Error:</strong> {err}
        </div>
      )}

      {msg && (
        <div style={{
          padding: '12px 16px', background: 'var(--success-bg)',
          color: 'var(--success)', borderRadius: 'var(--radius-sm)',
          fontSize: 14, marginBottom: 16, border: '1px solid #bbf7d0',
          overflowWrap: 'anywhere',
        }}>{msg}</div>
      )}

      {loading && (
        <div style={{ display: 'grid', placeItems: 'center', padding: 40 }}>
          <span className="spinner spinner-dark" style={{ width: 26, height: 26, borderWidth: 3 }} />
        </div>
      )}

      {!loading && !err && visibleMembers.length === 0 && (
        <EmptyState
          icon="👥"
          title={
            faceFilter === 'enrolled'
              ? 'No members have enrolled their face yet'
              : faceFilter === 'not_enrolled'
              ? 'Everyone has enrolled their face — impressive!'
              : completenessFilter === 'complete'
              ? 'No members with complete profiles yet'
              : completenessFilter === 'incomplete'
              ? 'Everyone has filled in their details'
              : 'No members match'
          }
          body={
            faceFilter === 'enrolled'
              ? 'Open face enrollment from the dashboard and ask students to enrol from their Profile page.'
              : faceFilter === 'not_enrolled'
              ? 'All students have enrolled. Nice work!'
              : completenessFilter === 'complete'
              ? 'Students need a phone number and index number to be complete.'
              : completenessFilter === 'incomplete'
              ? 'All members have both phone and index number. Nice work!'
              : 'Try clearing the search or filters.'
          }
        />
      )}

      {!loading && visibleMembers.length > 0 && (
        <div className="stagger members-grid">
          {visibleMembers.map((m) => (
            <MemberCard
              key={m.id}
              member={m}
              currentUserId={currentUser?.id}
              canManageRoles={isAdmin}
              onChangeRole={changeRole}
              busy={busyId === m.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}


function MemberCard({ member, currentUserId, canManageRoles, onChangeRole, busy }) {
  const displayName = member.display_name || member.username;
  const initials = displayName.slice(0, 2).toUpperCase();
  const avatarSrc = member.avatar_url
    ? `${apiUrl(member.avatar_url)}?token=${getToken()}`
    : null;

  const completion = memberCompletion(member);

  const roleBadge =
    member.role === 'admin' ? 'badge-danger'
    : member.role === 'rep' ? 'badge-warning'
    : 'badge-neutral';

  const roleLabel =
    member.role === 'admin' ? 'Administrator'
    : member.role === 'rep' ? 'Course Rep'
    : 'Student';

  const isSelf = member.id === currentUserId;
  const isSuperuser = member.role === 'admin';
  const actionable = canManageRoles && !isSelf && !isSuperuser;

  const missingLabel = completion.missing.length === 0
    ? null
    : completion.missing.length === 1
    ? `Missing ${completion.missing[0]}`
    : `Missing ${completion.missing.join(' + ')}`;

  return (
    <div className="card member-card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minWidth: 0 }}>
        <div style={{
          width: 52, height: 52, borderRadius: '50%',
          background: avatarSrc ? 'var(--slate-100)' : 'var(--brand)',
          color: '#fff',
          display: 'grid', placeItems: 'center',
          fontSize: 18, fontWeight: 700, textTransform: 'uppercase',
          overflow: 'hidden', flexShrink: 0,
        }}>
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt=""
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : initials}
        </div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            className="member-title"
            style={{
              fontWeight: 700, fontSize: 15,
              overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: 'nowrap', maxWidth: '100%',
            }}
          >
            {displayName}
            {isSelf && (
              <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6, fontWeight: 400 }}>
                (you)
              </span>
            )}
          </div>
          {member.reference_number ? (
            <div style={{
              fontSize: 12, color: 'var(--text-muted)', marginTop: 1,
              fontFamily: 'var(--font-mono)', letterSpacing: '0.01em',
              overflowWrap: 'anywhere',
            }}>
              {member.reference_number}
            </div>
          ) : (
            <div style={{
              fontSize: 12, color: 'var(--text-muted)', marginTop: 1,
              overflowWrap: 'anywhere',
            }}>
              @{member.username}
            </div>
          )}
          {member.index_number && (
            <div style={{
              fontSize: 11, color: 'var(--slate-500)', marginTop: 2,
              fontFamily: 'var(--font-mono)', overflowWrap: 'anywhere',
            }}>
              🎓 {member.index_number}
            </div>
          )}
          <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`badge ${roleBadge}`} style={{ fontSize: 10 }}>
              {roleLabel}
            </span>
            {member.level && (
              <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                Level {member.level}
              </span>
            )}
            {completion.complete ? (
              <span className="badge badge-success" style={{ fontSize: 10 }}>
                ✓ Complete
              </span>
            ) : (
              <span className="badge badge-warning" style={{ fontSize: 10 }}>
                ⚠ {missingLabel}
              </span>
            )}
            {member.face_enrolled ? (
              <span className="badge badge-success" style={{ fontSize: 10 }}>
                🧑 Face ✓
              </span>
            ) : (
              <span
                className="badge"
                style={{
                  fontSize: 10,
                  background: 'var(--slate-100)',
                  color: 'var(--slate-500)',
                  fontWeight: 600,
                }}
              >
                🧑 —
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{
        marginTop: 14, paddingTop: 12,
        borderTop: '1px solid var(--border)',
        display: 'grid', gap: 6, fontSize: 12,
      }}>
        {member.phone_number && (
          <div style={{
            display: 'flex', gap: 6, alignItems: 'center',
            color: 'var(--slate-600)', minWidth: 0,
          }}>
            <span style={{ flexShrink: 0 }}>📞</span>
            <span style={{
              overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: 'nowrap', minWidth: 0, flex: 1,
            }}>
              {member.phone_number}
            </span>
          </div>
        )}
        {member.email && (
          <div
            className="member-email"
            style={{
              display: 'flex', gap: 6, alignItems: 'center',
              color: 'var(--slate-600)', minWidth: 0,
            }}
          >
            <span style={{ flexShrink: 0 }}>✉</span>
            <span style={{
              overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: 'nowrap', minWidth: 0, flex: 1,
            }}>
              {member.email}
            </span>
          </div>
        )}
        {member.face_enrolled && member.face_enrolled_at && (
          <div style={{
            display: 'flex', gap: 6, alignItems: 'center',
            color: 'var(--slate-600)', minWidth: 0,
          }}>
            <span style={{ flexShrink: 0 }}>🧑</span>
            <span style={{
              overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: 'nowrap', minWidth: 0, flex: 1,
            }}>
              Face enrolled {new Date(member.face_enrolled_at).toLocaleDateString()}
            </span>
          </div>
        )}
        <div style={{
          display: 'flex', justifyContent: 'space-between',
          alignItems: 'center', gap: 8, color: 'var(--text-muted)',
          flexWrap: 'wrap',
        }}>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span>📤</span>
            <span>{member.uploads_count} uploaded</span>
          </span>
          {member.pending_count > 0 && (
            <span style={{
              fontSize: 10, padding: '1px 6px', borderRadius: 4,
              background: 'var(--warning-bg)', color: 'var(--warning)',
              fontWeight: 600,
            }}>
              {member.pending_count} pending
            </span>
          )}
        </div>
        {member.joined_at && (
          <div style={{ color: 'var(--text-muted)' }}>
            🕐 Joined {new Date(member.joined_at).toLocaleDateString()}
          </div>
        )}
      </div>

      {actionable && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          {member.role === 'student' ? (
            <button
              onClick={() => onChangeRole(member, 'rep')}
              disabled={busy}
              className="btn-primary"
              style={{ width: '100%', padding: '8px 12px', fontSize: 13 }}
            >
              {busy ? 'Promoting…' : '🎯 Promote to Course Rep'}
            </button>
          ) : member.role === 'rep' ? (
            <button
              onClick={() => onChangeRole(member, 'student')}
              disabled={busy}
              style={{
                width: '100%', padding: '8px 12px', fontSize: 13,
                background: '#fff', border: '1px solid var(--border-strong)',
                color: 'var(--slate-700)',
              }}
            >
              {busy ? 'Demoting…' : '↩ Demote to Student'}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}


function FilterChip({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '5px 12px',
        borderRadius: 'var(--radius-pill)',
        background: active ? 'var(--brand)' : 'var(--slate-100)',
        color: active ? '#fff' : 'var(--slate-700)',
        border: '1px solid',
        borderColor: active ? 'var(--brand)' : 'var(--border)',
        fontSize: 12,
        fontWeight: 500,
        cursor: 'pointer',
        transition: 'all 140ms ease',
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </button>
  );
} 
