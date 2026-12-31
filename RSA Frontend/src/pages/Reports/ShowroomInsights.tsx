// Advanced part of the Showroom Bookings Report: date / district / source / status filters,
// headline figures, daily trend, top showrooms, top service centre users, top service types.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { axiosInstance, BASE_URL } from '../../config/axiosConfig';
import DateInput from '../../components/ui/DateInput';

type Range = '7d' | '30d' | 'month' | 'lastMonth' | '90d' | 'custom';
const RANGE_LABEL: Record<Range, string> = { '7d': '7 days', '30d': '30 days', month: 'This month', lastMonth: 'Last month', '90d': '3 months', custom: 'Custom' };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeDates(r: Range, custom: { from: string; to: string }) {
    const today = new Date();
    const back = (n: number) => { const d = new Date(today); d.setDate(d.getDate() - n + 1); return d; };
    switch (r) {
        case '7d': return { from: ymd(back(7)), to: ymd(today) };
        case '30d': return { from: ymd(back(30)), to: ymd(today) };
        case '90d': return { from: ymd(back(90)), to: ymd(today) };
        case 'month': return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
        case 'lastMonth': return { from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)) };
        default: return custom;
    }
}
const inr = (n: number) => '₹' + (Number(n) || 0).toLocaleString('en-IN');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const fmtDay = (d?: string) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '');

type Data = {
    summary: { bookings: number; completed: number; cancelled: number; amount: number; fromServiceCentre: number; fromShowroom: number; activeShowrooms: number; totalShowrooms: number };
    showrooms: { _id: string; name: string; district?: string; location?: string; bookings: number; completed: number; cancelled: number; amount: number; fromServiceCentre: number; last: string }[];
    serviceCentreUsers: { _id: string; name: string; phone: string; showroom: string; bookings: number; completed: number; last: string; rewardPoints: number }[];
    serviceTypes: { _id: string; name: string; bookings: number }[];
    trend: { day: string; bookings: number }[];
    districts: string[];
};

function TrendChart({ trend, from, to }: { trend: Data['trend']; from: string; to: string }) {
    const [hover, setHover] = useState<number | null>(null);
    // one bar per day, days with no bookings shown as 0
    const days = useMemo(() => {
        const out: { day: string; bookings: number }[] = [];
        const map = Object.fromEntries(trend.map((t) => [t.day, t.bookings]));
        const d = new Date(`${from}T00:00:00`);
        const end = new Date(`${to}T00:00:00`);
        let guard = 0;
        while (d <= end && guard++ < 400) {
            const k = ymd(d);
            out.push({ day: k, bookings: map[k] || 0 });
            d.setDate(d.getDate() + 1);
        }
        return out;
    }, [trend, from, to]);
    const max = Math.max(1, ...days.map((d) => d.bookings));
    const W = 720, H = 160, padL = 28, padB = 20, plotH = H - padB - 8;
    const slot = (W - padL) / Math.max(1, days.length);
    const barW = Math.max(2, Math.min(18, slot - 2));
    const ticks = [0, Math.ceil(max / 2), max];
    return (
        <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40" role="img" aria-label={`Bookings per day, ${days.length} days, highest ${max}`}>
                {ticks.map((t) => {
                    const y = 8 + plotH - (t / max) * plotH;
                    return (
                        <g key={t}>
                            <line x1={padL} x2={W} y1={y} y2={y} stroke="currentColor" className="text-[#e0e6ed] dark:text-[#1b2e4b]" strokeWidth={1} />
                            <text x={padL - 6} y={y + 3} textAnchor="end" className="fill-[#888ea8] text-[10px]">{t}</text>
                        </g>
                    );
                })}
                {days.map((d, i) => {
                    const h = (d.bookings / max) * plotH;
                    const x = padL + i * slot + (slot - barW) / 2;
                    const y = 8 + plotH - h;
                    return (
                        <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                            <rect x={padL + i * slot} y={0} width={slot} height={H - padB} fill="transparent" />
                            {h > 0 && <path d={`M${x},${y + h} V${y + Math.min(4, h)} Q${x},${y} ${x + Math.min(4, barW / 2)},${y} H${x + barW - Math.min(4, barW / 2)} Q${x + barW},${y} ${x + barW},${y + Math.min(4, h)} V${y + h} Z`} className={hover === i ? 'fill-[#2f47c9]' : 'fill-primary'} />}
                        </g>
                    );
                })}
                {days.length > 0 && [0, Math.floor(days.length / 2), days.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => (
                    <text key={i} x={padL + i * slot + slot / 2} y={H - 4} textAnchor="middle" className="fill-[#888ea8] text-[10px]">{fmtDay(days[i].day)}</text>
                ))}
            </svg>
            {hover !== null && days[hover] && (
                <div className="pointer-events-none absolute -top-2 rounded-md bg-[#0e1726] px-2 py-1 text-xs text-white shadow" style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%`, transform: 'translateX(-50%)' }}>
                    {fmtDay(days[hover].day)}: <b>{days[hover].bookings}</b> booking{days[hover].bookings === 1 ? '' : 's'}
                </div>
            )}
        </div>
    );
}

export default function ShowroomInsights() {
    const navigate = useNavigate();
    const [range, setRange] = useState<Range>('30d');
    const [custom, setCustom] = useState({ from: ymd(new Date(Date.now() - 29 * 864e5)), to: ymd(new Date()) });
    const [district, setDistrict] = useState('');
    const [source, setSource] = useState('all');
    const [status, setStatus] = useState('all');
    const [data, setData] = useState<Data | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showAll, setShowAll] = useState(false);

    const { from, to } = rangeDates(range, custom);

    useEffect(() => {
        if (!from || !to || from > to) { setError('"From" date must be before "To" date.'); return; }
        let cancelled = false;
        setLoading(true);
        setError('');
        axiosInstance
            .get(`${BASE_URL}/reports/showroom-insights`, { params: { from, to, district: district || undefined, source, status }, timeout: 45000 })
            .then((r) => { if (!cancelled) setData(r.data); })
            .catch((e) => { if (!cancelled) setError(e?.response?.data?.message || 'Could not load the report.'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [from, to, district, source, status]);

    const s = data?.summary;
    const top = data?.showrooms || [];
    const maxTop = Math.max(1, ...top.map((x) => x.bookings));
    const shown = showAll ? top : top.slice(0, 10);

    const exportCsv = () => {
        const head = ['Rank', 'Showroom', 'District', 'Bookings', 'Completed', 'Cancelled', 'From service centre app', 'Amount', 'Last booking'];
        const lines = top.map((x, i) => [i + 1, x.name, x.district || '', x.bookings, x.completed, x.cancelled, x.fromServiceCentre, x.amount || 0, x.last ? new Date(x.last).toLocaleDateString('en-GB') : '']);
        const csv = [head, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `top-showrooms_${from}_to_${to}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    const chip = (active: boolean) => `px-3 h-9 text-xs font-semibold whitespace-nowrap ${active ? 'bg-primary text-white' : 'bg-white dark:bg-[#1b2e4b] text-[#515365] dark:text-white-dark'}`;

    return (
        <div className="panel mt-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h5 className="text-lg font-semibold dark:text-white-light">Showroom performance</h5>
                    <p className="text-xs text-white-dark">{from} to {to}{district ? ` · ${district}` : ''} · bookings linked to a showroom</p>
                </div>
                <button type="button" className="btn btn-sm btn-outline-success" onClick={exportCsv} disabled={!top.length}>Export top showrooms (CSV)</button>
            </div>

            {/* filters: one row */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex overflow-hidden rounded-full border border-[#e0e6ed] dark:border-[#253b5c]">
                    {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                        <button key={r} type="button" className={chip(range === r)} onClick={() => setRange(r)}>{RANGE_LABEL[r]}</button>
                    ))}
                </div>
                {range === 'custom' && (
                    <>
                        <DateInput className="form-input h-9 w-40 py-0" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="From date" />
                        <DateInput className="form-input h-9 w-40 py-0" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="To date" />
                    </>
                )}
                <select className="form-select h-9 w-auto py-0" value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District">
                    <option value="">All districts</option>
                    {(data?.districts || []).map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <select className="form-select h-9 w-auto py-0" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Booked from">
                    <option value="all">Booked from: all</option>
                    <option value="service-centre">Service centre app</option>
                    <option value="showroom">Showroom login</option>
                    <option value="office">Office / other</option>
                </select>
                <select className="form-select h-9 w-auto py-0" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                    <option value="all">Status: all</option>
                    <option value="completed">Completed</option>
                    <option value="open">Open</option>
                    <option value="cancelled">Cancelled / rejected</option>
                </select>
                {loading && <span className="text-xs text-white-dark">Loading…</span>}
            </div>

            {error && <p className="text-danger">{error}</p>}

            {s && (
                <>
                    {/* headline figures */}
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                        {[
                            { label: 'Bookings', value: s.bookings.toLocaleString('en-IN') },
                            { label: 'Completed', value: `${s.completed.toLocaleString('en-IN')}`, sub: `${pct(s.completed, s.bookings)}% of bookings` },
                            { label: 'Cancelled / rejected', value: s.cancelled.toLocaleString('en-IN'), sub: `${pct(s.cancelled, s.bookings)}%` },
                            { label: 'Active showrooms', value: `${s.activeShowrooms} / ${s.totalShowrooms}`, sub: `${s.totalShowrooms - s.activeShowrooms} with no booking` },
                            { label: 'From service centre app', value: s.fromServiceCentre.toLocaleString('en-IN'), sub: `${pct(s.fromServiceCentre, s.bookings)}% of bookings` },
                            { label: 'Billed amount', value: inr(s.amount) },
                        ].map((k) => (
                            <div key={k.label} className="rounded-lg border border-[#ebedf2] p-3 dark:border-[#1b2e4b]">
                                <div className="text-xs text-white-dark">{k.label}</div>
                                <div className="text-xl font-bold">{k.value}</div>
                                {k.sub && <div className="text-[11px] text-white-dark">{k.sub}</div>}
                            </div>
                        ))}
                    </div>

                    <div>
                        <div className="mb-1 text-sm font-semibold">Bookings per day</div>
                        <TrendChart trend={data!.trend} from={from} to={to} />
                    </div>

                    <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                        {/* top showrooms */}
                        <div className="xl:col-span-2">
                            <div className="mb-2 flex items-center justify-between">
                                <div className="text-sm font-semibold">Top showrooms</div>
                                {top.length > 10 && (
                                    <button type="button" className="text-xs text-primary underline" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show top 10' : `Show all ${top.length}`}</button>
                                )}
                            </div>
                            <div className="table-responsive">
                                <table className="table-hover">
                                    <thead>
                                        <tr>
                                            <th className="w-10">#</th>
                                            <th>Showroom</th>
                                            <th className="w-[30%]">Bookings</th>
                                            <th className="text-right">Completed</th>
                                            <th className="text-right">Cancelled</th>
                                            <th className="text-right">Via app</th>
                                            <th>Last</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.length === 0 ? (
                                            <tr><td colSpan={7} className="py-6 text-center text-white-dark">No bookings in this period</td></tr>
                                        ) : shown.map((x, i) => (
                                            <tr key={x._id} className="cursor-pointer" onClick={() => navigate(`/showroom/showroom-details?${new URLSearchParams({ id: x._id, name: x.name || '', location: x.location || '' }).toString()}`)} title="Open showroom">
                                                <td className="font-semibold text-white-dark">{i + 1}</td>
                                                <td>
                                                    <div className="font-medium">{x.name || 'Deleted showroom'}</div>
                                                    <div className="text-[11px] text-white-dark">{x.district || x.location || ''}</div>
                                                </td>
                                                <td>
                                                    <div className="flex items-center gap-2">
                                                        <div className="h-2 flex-1 rounded-full bg-[#eef0f4] dark:bg-[#1b2e4b]">
                                                            <div className="h-2 rounded-full bg-primary" style={{ width: `${(x.bookings / maxTop) * 100}%` }} />
                                                        </div>
                                                        <b className="w-8 text-right">{x.bookings}</b>
                                                    </div>
                                                </td>
                                                <td className="text-right">{x.completed} <span className="text-[11px] text-white-dark">({pct(x.completed, x.bookings)}%)</span></td>
                                                <td className="text-right">{x.cancelled || '—'}</td>
                                                <td className="text-right">{x.fromServiceCentre || '—'}</td>
                                                <td className="whitespace-nowrap text-xs">{fmtDay(x.last)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="space-y-5">
                            {/* top service centre users */}
                            <div>
                                <div className="mb-2 text-sm font-semibold">Top service centre users</div>
                                {data!.serviceCentreUsers.length === 0 ? (
                                    <p className="text-xs text-white-dark">No bookings from the RSA Service Centre app in this period.</p>
                                ) : (
                                    <ol className="space-y-2">
                                        {data!.serviceCentreUsers.slice(0, 8).map((u, i) => (
                                            <li key={u._id} className="flex items-center justify-between gap-2 text-sm">
                                                <div className="min-w-0">
                                                    <div className="truncate font-medium">{i + 1}. {u.name}</div>
                                                    <div className="truncate text-[11px] text-white-dark">{[u.showroom, u.phone].filter(Boolean).join(' · ')}</div>
                                                </div>
                                                <div className="text-right">
                                                    <b>{u.bookings}</b>
                                                    <div className="text-[11px] text-white-dark">{u.rewardPoints} pts</div>
                                                </div>
                                            </li>
                                        ))}
                                    </ol>
                                )}
                            </div>
                            {/* service types */}
                            <div>
                                <div className="mb-2 text-sm font-semibold">Top service types</div>
                                <ul className="space-y-1.5">
                                    {data!.serviceTypes.map((t) => (
                                        <li key={String(t._id)} className="text-sm">
                                            <div className="flex justify-between"><span>{t.name}</span><b>{t.bookings}</b></div>
                                            <div className="h-1.5 rounded-full bg-[#eef0f4] dark:bg-[#1b2e4b]">
                                                <div className="h-1.5 rounded-full bg-primary" style={{ width: `${pct(t.bookings, s.bookings)}%` }} />
                                            </div>
                                        </li>
                                    ))}
                                    {data!.serviceTypes.length === 0 && <li className="text-xs text-white-dark">—</li>}
                                </ul>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
