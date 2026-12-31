import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useDispatch } from 'react-redux';
import { Link } from 'react-router-dom';
import { setPageTitle } from '../../store/themeConfigSlice';
import { BASE_URL } from '../../config/axiosConfig';
import { Pager, useServerPaging } from '../../components/ui/ListControls';
import TableExportButtons from '../../components/TableExportButtons';
import DateInput from '../../components/ui/DateInput';
import AdminOnly, { PageTitle, authHeader, fmtDateTime } from './AdminOnly';

type Login = { _id: string; kind: string; name?: string; login?: string; success: boolean; reason?: string; ip?: string; device?: string; at: string };
type Activity = {
    _id: string;
    actor: { role: string; id: string; name: string };
    app?: string;
    method: string;
    path: string;
    action: string;
    category: string;
    targetId?: string;
    caseId?: string;
    bookingId?: string;
    subject?: string;
    amount?: number;
    details?: string;
    fields?: string[];
    status: number;
    ok: boolean;
    ip?: string;
    device?: string;
    at: string;
};

const REASON: Record<string, string> = {
    ok: 'Logged in',
    'ok-2fa': 'Logged in (with code)',
    'wrong-password': 'Wrong password',
    'unknown-user': 'Unknown user / number',
    'otp-sent': 'Code sent — waiting',
    'otp-not-sent': 'Code could not be sent',
    'otp-wrong': 'Wrong / expired code',
};
const KINDS: Record<string, string> = {
    admin: 'Admin',
    staff: 'Staff',
    driver: 'Driver app',
    provider: 'Provider app',
    'service-centre': 'Service centre',
    'service-centre-staff': 'Service centre staff',
    executive: 'Executive app',
    customer: 'Customer app',
};
const APPS = ['Admin website', 'Driver app', 'Provider app', 'Service centre app', 'Executive app', 'Customer app', 'WhatsApp'];
const APP_TONE: Record<string, string> = {
    'Admin website': 'bg-[#eef0f3] text-[#3b4153]',
    'Driver app': 'bg-primary-light text-primary',
    'Provider app': 'bg-info/10 text-info',
    'Service centre app': 'bg-warning/15 text-warning',
    'Executive app': 'bg-secondary-light text-secondary',
    'Customer app': 'bg-success/10 text-success',
    WhatsApp: 'bg-success/15 text-success',
};
const CATS: { key: string; label: string; tone: string }[] = [
    { key: '', label: 'All', tone: '' },
    { key: 'money', label: 'Money', tone: 'bg-success/10 text-success' },
    { key: 'delete', label: 'Deletes', tone: 'bg-brand-light text-brand' },
    { key: 'booking', label: 'Bookings', tone: 'bg-primary-light text-primary' },
    { key: 'people', label: 'People', tone: 'bg-warning/15 text-warning' },
    { key: 'settings', label: 'Settings', tone: 'bg-[#eef0f3] text-[#3b4153]' },
    { key: 'other', label: 'Other', tone: 'bg-[#eef0f3] text-[#3b4153]' },
];
const toneOf = (c: string) => CATS.find((x) => x.key === c)?.tone || 'bg-[#eef0f3] text-[#3b4153]';
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const roleText = (a: Activity) => {
    const r = a.actor?.role || '';
    if (r === 'Admin') return 'Admin';
    if (r === 'Staff') return 'Staff';
    if (r === 'ShowroomStaff') return 'Service centre staff';
    if (r === 'Showroom') return 'Service centre';
    if (r === 'executive' || r === 'MarketingExecutive') return 'Executive';
    return r || '—';
};

const ActivityLog: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
    const dispatch = useDispatch();
    const [tab, setTab] = useState<'activity' | 'logins'>('activity');
    useEffect(() => {
        dispatch(setPageTitle('Activity & logins'));
    }, [dispatch]);

    // shared filters
    const sp = useServerPaging({ storageKey: `audit-${tab}`, pageSize: standalone ? 50 : 25 });
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [category, setCategory] = useState('');
    const [actor, setActor] = useState('');
    const [app, setApp] = useState('');
    const [caseId, setCaseId] = useState('');
    const [caseIdQ, setCaseIdQ] = useState('');
    const [result, setResult] = useState('');
    const [kind, setKind] = useState('');
    const [live, setLive] = useState(standalone);
    const [tick, setTick] = useState(0);
    const [rows, setRows] = useState<any[]>([]);
    const [people, setPeople] = useState<{ id: string; name: string; count: number }[]>([]);
    const [failed24h, setFailed24h] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [updated, setUpdated] = useState<Date | null>(null);
    const seq = useRef(0);

    // case ID box: search after typing stops
    useEffect(() => {
        const t = setTimeout(() => { setCaseIdQ(caseId.trim()); sp.setPage(1); }, 400);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [caseId]);

    // live: refresh every 20 seconds (first page only, so reading older pages is not disturbed)
    useEffect(() => {
        if (!live) return;
        const t = setInterval(() => { if (sp.page === 1 && document.visibilityState === 'visible') setTick((x) => x + 1); }, 20000);
        return () => clearInterval(t);
    }, [live, sp.page]);

    useEffect(() => {
        const my = ++seq.current;
        setLoading(true);
        const params: any = { page: sp.page, limit: sp.pageSize, search: sp.search || undefined, from: from || undefined, to: to || undefined };
        if (tab === 'activity') Object.assign(params, { category: category || undefined, actor: actor || undefined, app: app || undefined, caseId: caseIdQ || undefined });
        else Object.assign(params, { result: result || undefined, kind: kind || undefined });
        axios
            .get(`${BASE_URL}/audit/${tab}`, { ...authHeader(), params })
            .then((r) => {
                if (my !== seq.current) return;
                setRows(r.data?.rows || []);
                sp.setTotal(Number(r.data?.total) || 0);
                if (tab === 'activity') setPeople(r.data?.people || []);
                else setFailed24h(Number(r.data?.failed24h) || 0);
                setError('');
                setUpdated(new Date());
            })
            .catch(() => my === seq.current && setError('Could not load the log'))
            .finally(() => my === seq.current && setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab, sp.page, sp.pageSize, sp.search, from, to, category, actor, app, caseIdQ, result, kind, tick]);

    const resetFilters = () => {
        setFrom('');
        setTo('');
        setCategory('');
        setActor('');
        setApp('');
        setCaseId('');
        setResult('');
        setKind('');
        sp.resetSearch();
    };

    const openWindow = () => {
        const url = `${window.location.origin}${window.location.pathname}#/activity-window`;
        window.open(url, 'rsa-activity', 'width=1500,height=900,menubar=no,toolbar=no');
    };

    const tableId = `audit-${tab}-table`;

    return (
        <AdminOnly>
            <div className={`space-y-5 ${standalone ? 'min-h-screen bg-[#f6f7fb] p-4 dark:bg-[#060818] sm:p-6' : ''}`}>
                <PageTitle
                    eyebrow={standalone ? 'RSA Kerala · live view' : 'Admin tools / Activity'}
                    title="Activity & logins"
                    sub="Who logged in, and what was changed — on the admin website, the apps and from WhatsApp. Kept for one year."
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-full border border-[#e3e6ec] bg-white p-1 dark:border-[#253b5c] dark:bg-black">
                                {(['activity', 'logins'] as const).map((t) => (
                                    <button key={t} type="button" onClick={() => { setTab(t); sp.setPage(1); }} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === t ? 'ui-tab-active' : 'text-[#5d6375] hover:text-brand'}`}>
                                        {t === 'activity' ? 'Activity' : 'Logins'}
                                    </button>
                                ))}
                            </div>
                            <label className="flex items-center gap-1.5 rounded-full border border-[#e3e6ec] bg-white px-3 py-1.5 text-xs font-semibold text-[#5d6375] dark:border-[#253b5c] dark:bg-black">
                                <input type="checkbox" className="form-checkbox h-3.5 w-3.5" checked={live} onChange={(e) => setLive(e.target.checked)} />
                                Auto refresh
                            </label>
                            {!standalone && (
                                <button type="button" className="btn btn-outline-primary btn-sm rounded-full" onClick={openWindow} title="Open this log in its own window">
                                    Open in new window ↗
                                </button>
                            )}
                        </div>
                    }
                />

                {tab === 'logins' && failed24h >= 5 && (
                    <div className="rounded-2xl border border-brand/30 bg-brand-soft px-4 py-3 text-sm text-brand">
                        ⚠ {failed24h} failed login attempts in the last 24 hours. Check the list below for unknown user names or places.
                    </div>
                )}

                <div className="panel !p-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <input className="form-input w-full sm:w-64" placeholder={tab === 'activity' ? 'Search person, action, vehicle, details…' : 'Search name, user name, number, IP…'} value={sp.searchInput} onChange={(e) => sp.setSearchInput(e.target.value)} />
                        {tab === 'activity' ? (
                            <>
                                <input className="form-input w-full uppercase sm:w-44" placeholder="Case ID" value={caseId} onChange={(e) => setCaseId(e.target.value)} aria-label="Case ID" />
                                <select className="form-select w-auto" value={app} onChange={(e) => { setApp(e.target.value); sp.setPage(1); }} aria-label="App">
                                    <option value="">All apps</option>
                                    {APPS.map((a) => <option key={a} value={a}>{a}</option>)}
                                </select>
                                <select className="form-select w-auto" value={actor} onChange={(e) => { setActor(e.target.value); sp.setPage(1); }} aria-label="Person">
                                    <option value="">Everyone</option>
                                    {people.map((p) => (
                                        <option key={p.id || p.name} value={p.id}>{p.name} ({p.count})</option>
                                    ))}
                                </select>
                            </>
                        ) : (
                            <>
                                <select className="form-select w-auto" value={kind} onChange={(e) => { setKind(e.target.value); sp.setPage(1); }} aria-label="Login type">
                                    <option value="">All logins</option>
                                    {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                                <select className="form-select w-auto" value={result} onChange={(e) => { setResult(e.target.value); sp.setPage(1); }} aria-label="Result">
                                    <option value="">All attempts</option>
                                    <option value="ok">Successful</option>
                                    <option value="failed">Failed</option>
                                </select>
                            </>
                        )}
                        <label className="flex items-center gap-1 text-xs text-[#8a90a2]">From <DateInput className="form-input form-input-sm w-36" value={from} onChange={(e) => { setFrom(e.target.value); sp.setPage(1); }} /></label>
                        <label className="flex items-center gap-1 text-xs text-[#8a90a2]">To <DateInput className="form-input form-input-sm w-36" value={to} onChange={(e) => { setTo(e.target.value); sp.setPage(1); }} /></label>
                        <button type="button" className="ml-auto text-xs font-semibold text-[#8a90a2] hover:text-brand" onClick={resetFilters}>Clear</button>
                    </div>
                    {tab === 'activity' && (
                        <div className="mt-3 flex flex-wrap gap-1">
                            {CATS.map((c) => (
                                <button key={c.key} type="button" onClick={() => { setCategory(c.key); sp.setPage(1); }} className={`ui-chip ${category === c.key ? 'ui-chip-active' : ''}`}>{c.label}</button>
                            ))}
                        </div>
                    )}
                </div>

                {error && <p className="text-sm text-danger">{error}</p>}

                <div className="panel !p-0 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-[#eceef2] px-4 py-2 text-xs text-[#8a90a2] dark:border-[#1b2e4b]">
                        <span>{loading ? 'Loading…' : updated ? `Updated ${fmtDateTime(updated)}` : ''}</span>
                        <TableExportButtons containerId={tableId} title={tab === 'activity' ? 'Activity log' : 'Login history'} />
                    </div>
                    <div className="table-responsive" id={tableId}>
                        <table className="w-full text-sm">
                            <thead>
                                {tab === 'activity' ? (
                                    <tr className="border-b border-[#eceef2] text-left dark:border-[#1b2e4b]">
                                        <th className="px-4 py-3">When</th>
                                        <th className="px-4 py-3">Who</th>
                                        <th className="px-4 py-3">App</th>
                                        <th className="px-4 py-3">What</th>
                                        <th className="px-4 py-3">Case ID</th>
                                        <th className="px-4 py-3">Vehicle / customer / person</th>
                                        <th className="px-4 py-3 text-right">Amount</th>
                                        <th className="px-4 py-3">Details</th>
                                        <th className="px-4 py-3">Result</th>
                                        <th className="px-4 py-3">Device</th>
                                    </tr>
                                ) : (
                                    <tr className="border-b border-[#eceef2] text-left dark:border-[#1b2e4b]">
                                        <th className="px-4 py-3">When</th>
                                        <th className="px-4 py-3">Who</th>
                                        <th className="px-4 py-3">Login type</th>
                                        <th className="px-4 py-3">Typed</th>
                                        <th className="px-4 py-3">Result</th>
                                        <th className="px-4 py-3">IP address</th>
                                        <th className="px-4 py-3">Device</th>
                                    </tr>
                                )}
                            </thead>
                            <tbody>
                                {!loading && rows.length === 0 && (
                                    <tr><td colSpan={10} className="px-4 py-10 text-center text-white-dark">Nothing recorded for these filters yet.</td></tr>
                                )}
                                {tab === 'activity' &&
                                    (rows as Activity[]).map((r) => {
                                        const bookingId = r.bookingId || (r.targetId && /^\/booking/.test(r.path) ? r.targetId : '');
                                        return (
                                            <tr key={r._id} className="border-b border-[#f1f2f5] align-top dark:border-[#1b2e4b]">
                                                <td className="whitespace-nowrap px-4 py-3 text-xs text-[#5d6375]">{fmtDateTime(r.at)}</td>
                                                <td className="px-4 py-3"><b>{r.actor?.name || (r.actor?.role === 'Admin' ? 'Admin' : '—')}</b><div className="text-[11px] text-[#8a90a2]">{roleText(r)}</div></td>
                                                <td className="whitespace-nowrap px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${APP_TONE[r.app || 'Admin website'] || APP_TONE['Admin website']}`}>{r.app || 'Admin website'}</span></td>
                                                <td className="px-4 py-3">
                                                    <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${toneOf(r.category)}`}>{CATS.find((c) => c.key === r.category)?.label || r.category}</span>
                                                    {r.action}
                                                    <div className="font-mono text-[11px] text-[#b0b5c2]">{r.method} {r.path}</div>
                                                </td>
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    {r.caseId ? (
                                                        bookingId ? (
                                                            <Link to={`/openbooking/${bookingId}`} target={standalone ? '_blank' : undefined} className="font-semibold text-primary hover:underline">{r.caseId}</Link>
                                                        ) : (
                                                            <span className="font-semibold">{r.caseId}</span>
                                                        )
                                                    ) : bookingId ? (
                                                        <Link to={`/openbooking/${bookingId}`} target={standalone ? '_blank' : undefined} className="text-xs font-semibold text-primary">open case</Link>
                                                    ) : (
                                                        <span className="text-[#b0b5c2]">—</span>
                                                    )}
                                                </td>
                                                <td className="max-w-[16rem] px-4 py-3 text-xs">{r.subject || <span className="text-[#b0b5c2]">—</span>}</td>
                                                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">{typeof r.amount === 'number' ? inr(r.amount) : <span className="font-normal text-[#b0b5c2]">—</span>}</td>
                                                <td className="max-w-[20rem] px-4 py-3 text-xs">
                                                    {r.details || null}
                                                    {r.fields && r.fields.length > 0 && <div className="mt-0.5 text-[11px] text-[#8a90a2]">Fields: {r.fields.join(', ')}</div>}
                                                    {!r.details && !(r.fields && r.fields.length) && <span className="text-[#b0b5c2]">—</span>}
                                                </td>
                                                <td className="whitespace-nowrap px-4 py-3">{r.ok ? <span className="text-success">Done</span> : <span className="text-danger">Refused ({r.status})</span>}</td>
                                                <td className="px-4 py-3 text-xs text-[#5d6375]">{r.device || '—'}<div className="text-[11px] text-[#b0b5c2]">{r.ip}</div></td>
                                            </tr>
                                        );
                                    })}
                                {tab === 'logins' &&
                                    (rows as Login[]).map((r) => (
                                        <tr key={r._id} className="border-b border-[#f1f2f5] dark:border-[#1b2e4b]">
                                            <td className="whitespace-nowrap px-4 py-3 text-xs text-[#5d6375]">{fmtDateTime(r.at)}</td>
                                            <td className="px-4 py-3"><b>{r.name || r.login || '—'}</b></td>
                                            <td className="whitespace-nowrap px-4 py-3 text-xs">{KINDS[r.kind] || r.kind}</td>
                                            <td className="px-4 py-3 font-mono text-xs">{r.login || '—'}</td>
                                            <td className="px-4 py-3">
                                                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.success ? 'bg-success/10 text-success' : r.reason === 'otp-sent' ? 'bg-[#eef0f3] text-[#3b4153]' : 'bg-brand-light text-brand'}`}>{REASON[r.reason || ''] || (r.success ? 'Logged in' : 'Failed')}</span>
                                            </td>
                                            <td className="px-4 py-3 font-mono text-xs">{r.ip || '—'}</td>
                                            <td className="px-4 py-3 text-xs text-[#5d6375]">{r.device || '—'}</td>
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>
                </div>
                <Pager {...sp.pager} loading={loading} sizes={[25, 50, 100, 200]} />
            </div>
        </AdminOnly>
    );
};

export default ActivityLog;

/** Full-screen version for its own browser window (no side menu). */
export const ActivityWindow: React.FC = () => <ActivityLog standalone />;
