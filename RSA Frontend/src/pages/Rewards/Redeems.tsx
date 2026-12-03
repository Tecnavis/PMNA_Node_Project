// Reward redemptions: approve -> send by courier -> delivered (or reject, points returned).
import { useCallback, useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import { axiosInstance, BASE_URL } from '../../config/axiosConfig';
import { getImageUrl } from '../../utils/imageUrl';
import { Pager, useListControls } from '../../components/ui/ListControls';

type Status = 'pending' | 'approved' | 'dispatched' | 'delivered' | 'rejected';
type Filter = Status | 'all';

const STATUS: Record<Status, { label: string; tone: string; hint: string }> = {
    pending: { label: 'New request', tone: 'bg-warning/15 text-warning', hint: 'Check and approve' },
    approved: { label: 'Approved — to send', tone: 'bg-info/15 text-info', hint: 'Pack and courier' },
    dispatched: { label: 'On the way', tone: 'bg-primary/15 text-primary', hint: 'Sent by courier' },
    delivered: { label: 'Delivered', tone: 'bg-success/15 text-success', hint: 'Done' },
    rejected: { label: 'Rejected — points returned', tone: 'bg-[#e5e7eb] text-[#4b5563]', hint: '' },
};
const ORDER: Status[] = ['pending', 'approved', 'dispatched', 'delivered', 'rejected'];
const WHO: Record<string, string> = { ShowroomStaff: 'Service centre', Driver: 'Driver', Executive: 'Marketing executive', Showroom: 'Showroom', Staff: 'Staff' };

const statusOf = (r: any): Status => r.status || (r.rejected ? 'rejected' : r.approval ? 'approved' : 'pending');
const fmt = (d?: string) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const personName = (r: any) => (typeof r.user === 'object' && r.user ? r.user.name : '') || 'Deleted user';
const personPhone = (r: any) => (typeof r.user === 'object' && r.user ? String(r.user.phoneNumber || r.user.phone || r.user.mobile || '') : '');
const personPlace = (r: any) => {
    const u = typeof r.user === 'object' ? r.user : null;
    if (!u) return '';
    if (u.showroomId?.name) return u.showroomId.name;
    if (u.notListedShowroomName) return `${u.notListedShowroomName} (not in list)`;
    return '';
};
const addressText = (a: any) =>
    a ? [a.addressLine1, a.addressLine2, a.city, a.state, a.pinCode].filter(Boolean).join(', ') : '';

const errMsg = (e: any, fallback: string) => e?.response?.data?.message || fallback;

/** Small reward picture; a gift icon when there is none or it cannot load. */
function Thumb({ src }: { src: string }) {
    const [broken, setBroken] = useState(!src);
    useEffect(() => setBroken(!src), [src]);
    if (broken) {
        return (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#f1f2f6] text-[#9aa3b8] dark:bg-[#1b2e4b]">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="8" width="18" height="4" rx="1" />
                    <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                    <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
                </svg>
            </div>
        );
    }
    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            className="h-11 w-11 shrink-0 rounded-md bg-[#f1f2f6] object-cover"
            onError={(e) => {
                const el = e.currentTarget;
                if (el.dataset.fallbackTo && el.dataset.fallbackTo === el.src && !el.dataset.retried) {
                    el.dataset.retried = '1';
                    return;
                }
                setBroken(true);
            }}
        />
    );
}

export default function Redeems() {
    const [rows, setRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState<Filter>('pending');
    const [who, setWho] = useState('');
    const [open, setOpen] = useState<any | null>(null);
    const [busy, setBusy] = useState(false);
    const [courier, setCourier] = useState({ courierName: '', trackingNumber: '' });
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const isAdmin = String(localStorage.getItem('role') || '').toLowerCase() === 'admin';

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const r = await axiosInstance.get(`${BASE_URL}/reward/redeems`, { timeout: 30000 });
            const list = Array.isArray(r.data?.data) ? r.data.data : [];
            setRows(list);
            setPicked((p) => new Set([...p].filter((id) => list.some((x: any) => x._id === id))));
            setOpen((o: any) => (o ? list.find((x: any) => x._id === o._id) || null : null));
        } catch (e) {
            setError(errMsg(e, 'Could not load redemptions.'));
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    const counts = useMemo(() => {
        const c: Record<string, number> = { all: rows.length };
        ORDER.forEach((s) => (c[s] = 0));
        rows.forEach((r) => (c[statusOf(r)] += 1));
        return c;
    }, [rows]);

    const filtered = useMemo(
        () => rows.filter((r) => (filter === 'all' || statusOf(r) === filter) && (!who || r.redeemByModel === who)),
        [rows, filter, who]
    );
    const lc = useListControls(filtered, {
        search: (r: any) => [personName(r), personPhone(r), personPlace(r), r.reward?.name, r.address?.city, r.address?.pinCode, r.trackingNumber],
        pageSize: 20,
        storageKey: 'redeems-v2',
    });

    const act = async (path: string, body: any, okText: string) => {
        if (!open) return;
        setBusy(true);
        try {
            await axiosInstance.patch(`${BASE_URL}/reward/${path}/${open._id}`, body);
            Swal.fire({ icon: 'success', title: okText, timer: 1600, showConfirmButton: false });
            await load();
        } catch (e) {
            Swal.fire({ icon: 'error', title: 'Not saved', text: errMsg(e, 'Please try again.') });
        } finally {
            setBusy(false);
        }
    };

    const reject = async () => {
        const res = await Swal.fire({
            title: 'Reject this redemption?',
            text: `${open?.pointsUsed || open?.reward?.pointsRequired || 0} points go back to ${personName(open)} and the item goes back to stock.`,
            input: 'text',
            inputPlaceholder: 'Reason (shown in their points history)',
            showCancelButton: true,
            confirmButtonText: 'Reject',
            confirmButtonColor: '#e7515a',
        });
        if (res.isConfirmed) await act('reject-redeem', { adminNote: res.value || '' }, 'Rejected — points returned');
    };

    const dispatch = async () => {
        if (!courier.courierName.trim()) {
            Swal.fire({ icon: 'warning', title: 'Courier name is not filled' });
            return;
        }
        await act('dispatch-redeem', courier, 'Marked as sent');
        setCourier({ courierName: '', trackingNumber: '' });
    };

    /** Deletes requests. New / approved ones give the points back and return the item to stock. */
    const removeRequests = async (ids: string[]) => {
        if (!ids.length) return;
        const list = rows.filter((r) => ids.includes(r._id));
        const giveBack = list.filter((r) => ['pending', 'approved'].includes(statusOf(r)));
        const pts = giveBack.reduce((t, r) => t + Number(r.pointsUsed || r.reward?.pointsRequired || 0), 0);
        const res = await Swal.fire({
            icon: 'warning',
            title: ids.length === 1 ? 'Delete this request?' : `Delete ${ids.length} requests?`,
            html: giveBack.length
                ? `${pts.toLocaleString('en-IN')} points go back to ${giveBack.length === 1 ? personName(giveBack[0]) : `${giveBack.length} people`} and the items go back to stock.<br/>This cannot be undone.`
                : 'This cannot be undone.',
            showCancelButton: true,
            confirmButtonText: 'Delete',
            confirmButtonColor: '#e7515a',
        });
        if (!res.isConfirmed) return;
        setBusy(true);
        try {
            const r = await axiosInstance.post(`${BASE_URL}/reward/redeems/delete`, { ids }, { timeout: 60000 });
            Swal.fire({ icon: 'success', title: r.data?.message || 'Deleted', timer: 2200, showConfirmButton: false });
            setPicked(new Set());
            setOpen(null);
            await load();
        } catch (e) {
            Swal.fire({ icon: 'error', title: 'Not deleted', text: errMsg(e, 'Please try again.') });
        } finally {
            setBusy(false);
        }
    };

    const printLabel = (r: any) => {
        const a = r.address;
        if (!a) return;
        const w = window.open('', '', 'width=480,height=640');
        if (!w) return;
        const e = (v: any) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
        w.document.write(`<!doctype html><html><head><title>Courier label</title><style>
            body{font-family:Arial,sans-serif;margin:24px}.box{border:2px solid #111;border-radius:8px;padding:18px;max-width:380px}
            h2{margin:0 0 6px;font-size:13px;letter-spacing:.08em;color:#666}.to{font-size:20px;font-weight:bold;margin:4px 0}
            p{margin:2px 0;font-size:15px}.from{margin-top:18px;border-top:1px dashed #999;padding-top:10px;font-size:12px;color:#444}
        </style></head><body><div class="box">
            <h2>DELIVER TO</h2><div class="to">${e(a.fullName)}</div>
            <p>${e(a.addressLine1)}</p>${a.addressLine2 ? `<p>${e(a.addressLine2)}</p>` : ''}
            <p>${e(a.city)}, ${e(a.state)} — <b>${e(a.pinCode)}</b></p>
            <p>Phone: <b>${e(a.phone)}</b>${a.whatsappNumber && a.whatsappNumber !== a.phone ? ` · WhatsApp ${e(a.whatsappNumber)}` : ''}</p>
            <p style="margin-top:8px">Item: ${e(r.reward?.name)}</p>
            <div class="from">FROM: RSA Kerala (PMNA Cranes), Perinthalmanna</div>
        </div></body></html>`);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 250);
    };

    const tabs: Filter[] = ['pending', 'approved', 'dispatched', 'delivered', 'rejected', 'all'];

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold dark:text-white-light">Reward redemptions</h2>
                    <p className="text-sm text-white-dark">Approve requests, courier the item to the address given, then mark it delivered.</p>
                </div>
                <button type="button" className="btn btn-outline-primary btn-sm" onClick={load} disabled={loading}>
                    {loading ? 'Loading…' : 'Refresh'}
                </button>
            </div>

            {/* status cards double as filters */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {tabs.map((t) => (
                    <button
                        key={t}
                        type="button"
                        onClick={() => setFilter(t)}
                        aria-pressed={filter === t}
                        className={`panel !p-3 text-left transition ${filter === t ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-primary/40'}`}
                    >
                        <div className="text-xs text-white-dark">{t === 'all' ? 'All' : STATUS[t].label}</div>
                        <div className={`text-2xl font-bold ${t === 'pending' && counts.pending ? 'text-warning' : ''}`}>{counts[t] ?? 0}</div>
                        {t !== 'all' && STATUS[t].hint && <div className="text-[11px] text-white-dark">{STATUS[t].hint}</div>}
                    </button>
                ))}
            </div>

            <div className="panel">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                    <input
                        className="form-input w-full sm:w-72"
                        placeholder="Search name, phone, reward, city, PIN, tracking…"
                        value={lc.query}
                        onChange={(e) => lc.setQuery(e.target.value)}
                    />
                    <select className="form-select w-auto" value={who} onChange={(e) => setWho(e.target.value)}>
                        <option value="">Everyone</option>
                        {Object.entries(WHO).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                        ))}
                    </select>
                    {isAdmin && picked.size > 0 && (
                        <button type="button" className="btn btn-danger btn-sm ltr:ml-auto rtl:mr-auto" disabled={busy} onClick={() => removeRequests([...picked])}>
                            Delete selected ({picked.size})
                        </button>
                    )}
                </div>

                {error && <p className="mb-3 text-danger">{error} <button type="button" className="underline" onClick={load}>Try again</button></p>}

                <div className="table-responsive">
                    <table className="table-hover">
                        <thead>
                            <tr>
                                {isAdmin && (
                                    <th className="w-10">
                                        <input
                                            type="checkbox"
                                            className="form-checkbox"
                                            title="Select all shown"
                                            checked={lc.pageRows.length > 0 && lc.pageRows.every((r: any) => picked.has(r._id))}
                                            onChange={(e) => {
                                                const next = new Set(picked);
                                                lc.pageRows.forEach((r: any) => (e.target.checked ? next.add(r._id) : next.delete(r._id)));
                                                setPicked(next);
                                            }}
                                        />
                                    </th>
                                )}
                                <th>Reward</th>
                                <th>Redeemed by</th>
                                <th>Courier address</th>
                                <th>Requested</th>
                                <th>Status</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {loading && rows.length === 0 ? (
                                <tr><td colSpan={isAdmin ? 7 : 6} className="py-8 text-center text-white-dark">Loading…</td></tr>
                            ) : lc.pageRows.length === 0 ? (
                                <tr><td colSpan={isAdmin ? 7 : 6} className="py-8 text-center text-white-dark">Nothing here</td></tr>
                            ) : (
                                lc.pageRows.map((r: any) => {
                                    const st = statusOf(r);
                                    return (
                                        <tr key={r._id} className="cursor-pointer" onClick={() => setOpen(r)}>
                                            {isAdmin && (
                                                <td onClick={(e) => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        className="form-checkbox"
                                                        checked={picked.has(r._id)}
                                                        onChange={(e) => {
                                                            const next = new Set(picked);
                                                            if (e.target.checked) next.add(r._id);
                                                            else next.delete(r._id);
                                                            setPicked(next);
                                                        }}
                                                    />
                                                </td>
                                            )}
                                            <td>
                                                <div className="flex items-center gap-3">
                                                    <Thumb src={r.reward?.image ? getImageUrl(r.reward.image) : ''} />
                                                    <div>
                                                        <div className="font-semibold">{r.reward?.name || 'Deleted reward'}</div>
                                                        <div className="text-xs text-white-dark">{(r.pointsUsed || r.reward?.pointsRequired || 0).toLocaleString('en-IN')} points</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <div className="font-medium">{personName(r)}</div>
                                                <div className="text-xs text-white-dark">{[WHO[r.redeemByModel] || r.redeemByModel, personPlace(r), personPhone(r)].filter(Boolean).join(' · ')}</div>
                                            </td>
                                            <td className="max-w-[260px]">
                                                {r.address ? (
                                                    <span className="text-xs">{r.address.fullName} — {r.address.city}, {r.address.pinCode}</span>
                                                ) : (
                                                    <span className="rounded bg-danger/10 px-2 py-0.5 text-xs font-semibold text-danger">Address missing — call them</span>
                                                )}
                                            </td>
                                            <td className="whitespace-nowrap text-xs">{fmt(r.createdAt)}</td>
                                            <td>
                                                <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[st].tone}`}>{STATUS[st].label}</span>
                                                {st === 'dispatched' && r.trackingNumber && <div className="mt-1 text-[11px] text-white-dark">{r.courierName} · {r.trackingNumber}</div>}
                                            </td>
                                            <td className="text-right">
                                                <button type="button" className="btn btn-sm btn-outline-primary" onClick={(e) => { e.stopPropagation(); setOpen(r); }}>Open</button>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
                <Pager {...lc.pager} />
            </div>

            {open && (() => {
                const st = statusOf(open);
                const a = open.address;
                const steps: { label: string; at?: string; done: boolean; extra?: string }[] = [
                    { label: 'Requested', at: open.createdAt, done: true },
                    { label: 'Approved', at: open.approvedAt, done: ['approved', 'dispatched', 'delivered'].includes(st) },
                    { label: 'Sent by courier', at: open.dispatchedAt, done: ['dispatched', 'delivered'].includes(st), extra: open.courierName ? `${open.courierName}${open.trackingNumber ? ` · ${open.trackingNumber}` : ''}` : '' },
                    { label: 'Delivered', at: open.deliveredAt, done: st === 'delivered' },
                ];
                return (
                    <div className="fixed inset-0 z-[999] flex justify-end bg-black/40" onMouseDown={() => setOpen(null)}>
                        <aside className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl dark:bg-[#0e1726]" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Redemption">
                            <div className="mb-4 flex items-start justify-between gap-3">
                                <div>
                                    <h3 className="text-lg font-semibold">{open.reward?.name || 'Deleted reward'}</h3>
                                    <span className={`mt-1 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[st].tone}`}>{STATUS[st].label}</span>
                                </div>
                                <button type="button" aria-label="Close" className="text-2xl leading-none text-white-dark hover:text-danger" onClick={() => setOpen(null)}>×</button>
                            </div>

                            <div className="mb-5 flex gap-4 rounded-lg bg-[#f5f6fa] p-4 dark:bg-[#1b2e4b]">
                                {open.reward?.image && <img src={getImageUrl(open.reward.image)} alt="" className="h-20 w-20 rounded-lg object-cover" />}
                                <div className="text-sm">
                                    <div><b>{(open.pointsUsed || open.reward?.pointsRequired || 0).toLocaleString('en-IN')}</b> points used</div>
                                    {open.reward?.price ? <div className="text-white-dark">Value ₹{Number(open.reward.price).toLocaleString('en-IN')}</div> : null}
                                    {typeof open.reward?.stock === 'number' && <div className="text-white-dark">{open.reward.stock} left in stock</div>}
                                </div>
                            </div>

                            <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-white-dark">Redeemed by</h4>
                            <div className="mb-5 text-sm">
                                <div className="font-semibold">{personName(open)}</div>
                                <div className="text-white-dark">{[WHO[open.redeemByModel] || open.redeemByModel, personPlace(open)].filter(Boolean).join(' · ')}</div>
                                {personPhone(open) && <a className="text-primary" href={`tel:${personPhone(open)}`}>{personPhone(open)}</a>}
                            </div>

                            <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-white-dark">Courier address</h4>
                            {a ? (
                                <div className="mb-5 rounded-lg border border-[#e0e6ed] p-4 text-sm dark:border-[#1b2e4b]">
                                    <div className="font-semibold">{a.fullName}</div>
                                    <div>{addressText(a)}</div>
                                    <div className="mt-1">Phone <a className="text-primary" href={`tel:${a.phone}`}>{a.phone}</a>{a.whatsappNumber && a.whatsappNumber !== a.phone ? <> · WhatsApp {a.whatsappNumber}</> : null}</div>
                                    <div className="mt-3 flex gap-2">
                                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => { navigator.clipboard?.writeText(`${a.fullName}\n${addressText(a)}\nPhone: ${a.phone}`); Swal.fire({ icon: 'success', title: 'Address copied', timer: 1000, showConfirmButton: false }); }}>Copy address</button>
                                        <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => printLabel(open)}>Print courier label</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="mb-5 rounded-lg bg-danger/10 p-4 text-sm text-danger">
                                    No address was given (older app). Call {personName(open)}{personPhone(open) ? ` on ${personPhone(open)}` : ''} to get the courier address.
                                </div>
                            )}

                            <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-white-dark">Progress</h4>
                            {st === 'rejected' ? (
                                <div className="mb-5 text-sm">Rejected {fmt(open.rejectedAt)}{open.adminNote ? ` — ${open.adminNote}` : ''}. Points were returned.</div>
                            ) : (
                                <ol className="mb-5 space-y-3">
                                    {steps.map((s) => (
                                        <li key={s.label} className="flex items-start gap-3">
                                            <span className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${s.done ? 'bg-success text-white' : 'border border-[#cfd4de] text-transparent'}`}>✓</span>
                                            <div className="text-sm">
                                                <div className={s.done ? 'font-semibold' : 'text-white-dark'}>{s.label}</div>
                                                {(s.at || s.extra) && <div className="text-xs text-white-dark">{[fmt(s.at), s.extra].filter(Boolean).join(' · ')}</div>}
                                            </div>
                                        </li>
                                    ))}
                                </ol>
                            )}

                            {/* actions for the current step */}
                            {st === 'pending' && (
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" className="btn btn-success" disabled={busy} onClick={() => act('approve-redeem', {}, 'Approved')}>Approve</button>
                                    <button type="button" className="btn btn-outline-danger" disabled={busy} onClick={reject}>Reject & return points</button>
                                </div>
                            )}
                            {(st === 'approved' || st === 'pending') && (
                                <div className="mt-4 rounded-lg border border-[#e0e6ed] p-4 dark:border-[#1b2e4b]">
                                    <div className="mb-2 text-sm font-semibold">Send by courier</div>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <input className="form-input" placeholder="Courier name (e.g. DTDC)" value={courier.courierName} onChange={(e) => setCourier((c) => ({ ...c, courierName: e.target.value }))} />
                                        <input className="form-input" placeholder="Tracking number" value={courier.trackingNumber} onChange={(e) => setCourier((c) => ({ ...c, trackingNumber: e.target.value }))} />
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={dispatch}>Mark as sent</button>
                                        {st === 'approved' && <button type="button" className="btn btn-outline-danger btn-sm" disabled={busy} onClick={reject}>Reject & return points</button>}
                                    </div>
                                </div>
                            )}
                            {(st === 'dispatched' || st === 'approved') && (
                                <button type="button" className="btn btn-success mt-4" disabled={busy} onClick={() => act('deliver-redeem', {}, 'Marked as delivered')}>Mark as delivered</button>
                            )}
                            {isAdmin && (
                                <div className="mt-8 border-t border-[#e0e6ed] pt-4 dark:border-[#1b2e4b]">
                                    <button type="button" className="btn btn-outline-danger btn-sm" disabled={busy} onClick={() => removeRequests([open._id])}>
                                        Delete this request
                                    </button>
                                    <p className="mt-1 text-[11px] text-white-dark">
                                        {['pending', 'approved'].includes(st) ? 'Points go back to them and the item goes back to stock.' : 'No points are changed.'}
                                    </p>
                                </div>
                            )}
                        </aside>
                    </div>
                );
            })()}
        </div>
    );
}
