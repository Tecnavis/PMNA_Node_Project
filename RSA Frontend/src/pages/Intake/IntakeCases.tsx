// WhatsApp case intake: company case messages (Europ Assistance, TVS, ...) arrive here.
// The office checks each one and approves it -> a normal "Booking Added" booking under that company.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { axiosInstance, BASE_URL } from '../../config/axiosConfig';
import { setPageTitle } from '../../store/themeConfigSlice';
import { getSocket, connectSocket } from '../../utils/socket';

type Fields = Record<string, string>;
type Intake = {
    _id: string; source: 'whatsapp' | 'pasted'; from: string; senderName: string; text: string;
    rule?: { _id: string; name: string; serviceType?: string } | null;
    company?: { _id: string; name: string } | null;
    fields: Fields; secondaryIds: string[]; extraLines: string[]; missing: string[]; workType?: 'RSAWork' | 'PaymentWork';
    status: 'review' | 'booked' | 'duplicate' | 'rejected' | 'ignored' | 'deleted'; reason: string;
    booking?: string | null; fileNumber: string; handledByName: string; createdAt: string; handledAt?: string;
};
type Rule = {
    _id?: string; name: string; company?: any; active: boolean; casePrefixes: string[]; keywords: string[];
    senders: string[]; serviceType?: any; notes: string; extraLabels?: Record<string, string[]>;
};
type Option = { _id: string; name: string };

const FIELD_LABELS: [string, string][] = [
    ['caseId', 'Case ID (file number)'], ['customerName', 'Customer name'], ['phone', 'Customer mobile'],
    ['vehicleNumber', 'Vehicle number'], ['make', 'Make'], ['model', 'Model'], ['problem', 'Problem'],
    ['pickup', 'Pickup (breakdown) location'], ['dropName', 'Drop: workshop / dealer'], ['drop', 'Drop address'],
    ['service', 'Service asked'], ['fleetType', 'Fleet type'], ['eta', 'Company ETA'],
    ['variant', 'Variant / segment'], ['vin', 'VIN'], ['clientName', 'Client'], ['amount', 'Amount (₹)'],
];
const MISSING_TEXT: Record<string, string> = { company: 'company', caseId: 'case ID', phone: 'mobile', pickup: 'pickup', amount: 'amount' };
const STATUS: Record<Intake['status'], { label: string; tone: string }> = {
    review: { label: 'To approve', tone: 'bg-warning/15 text-warning' },
    booked: { label: 'Booked', tone: 'bg-success/15 text-success' },
    duplicate: { label: 'Duplicate', tone: 'bg-danger/10 text-danger' },
    rejected: { label: 'Rejected', tone: 'bg-[#e5e7eb] text-[#4b5563]' },
    ignored: { label: 'Ignored', tone: 'bg-[#e5e7eb] text-[#4b5563]' },
    deleted: { label: 'Deleted', tone: 'bg-danger/10 text-danger' },
};
const TABS: { key: string; label: string }[] = [
    { key: 'review', label: 'To approve' }, { key: 'booked', label: 'Booked' }, { key: 'duplicate', label: 'Duplicates' },
    { key: 'rejected', label: 'Rejected' }, { key: 'deleted', label: 'Deleted' }, { key: 'all', label: 'All' },
];
const fmt = (d?: string) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const errMsg = (e: any, f: string) => e?.response?.data?.message || f;
const mapsLink = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
// keep the case's own company in the list even if the company list could not load
const withCurrent = (list: Option[], cur: any): Option[] => (cur && cur._id && cur.name && !list.some((c) => c._id === cur._id) ? [{ _id: cur._id, name: cur.name }, ...list] : list);
const LATLNG = /^\s*-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?\s*$/;

export default function IntakeCases() {
    const dispatch = useDispatch();
    const [view, setView] = useState<'cases' | 'rules' | 'settings'>('cases');
    const [pending, setPending] = useState(0);
    useEffect(() => { dispatch(setPageTitle('WhatsApp cases')); }, [dispatch]);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl font-semibold text-[#1f2937] dark:text-white">WhatsApp cases</h1>
                    <p className="text-sm text-[#6b7280]">Company cases sent to the RSA WhatsApp number. Check each one and approve it to make the booking.</p>
                </div>
                <div className="flex rounded-lg border border-[#e0e6ed] bg-white p-1 dark:border-[#1b2e4b] dark:bg-[#0e1726]">
                    {([['cases', `Cases${pending ? ` (${pending})` : ''}`], ['rules', 'Company rules'], ['settings', 'Numbers & connection']] as const).map(([k, l]) => (
                        <button key={k} type="button" onClick={() => setView(k)}
                            className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === k ? 'bg-primary text-white' : 'text-[#4b5563] hover:bg-[#f1f2f6] dark:text-white-dark dark:hover:bg-[#1b2e4b]'}`}>
                            {l}
                        </button>
                    ))}
                </div>
            </div>
            {view === 'cases' && <Cases onPending={setPending} />}
            {view === 'rules' && <Rules />}
            {view === 'settings' && <Settings />}
        </div>
    );
}

// ------------------------------------------------------------------------------------------------
function Cases({ onPending }: { onPending: (n: number) => void }) {
    const navigate = useNavigate();
    const [tab, setTab] = useState('review');
    const [search, setSearch] = useState('');
    const [rows, setRows] = useState<Intake[]>([]);
    const [canDelete, setCanDelete] = useState(false);
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState<string | null>(null);
    const [companies, setCompanies] = useState<Option[]>([]);
    const [serviceTypes, setServiceTypes] = useState<Option[]>([]);
    const [paste, setPaste] = useState('');
    const [pasting, setPasting] = useState(false);
    const [showPaste, setShowPaste] = useState(false);

    const load = useCallback(async () => {
        try {
            const [list, count] = await Promise.all([
                axiosInstance.get(`${BASE_URL}/intake`, { params: { status: tab, search: search || undefined, limit: 100 } }),
                axiosInstance.get(`${BASE_URL}/intake/pending-count`),
            ]);
            setRows(list.data?.data || []);
            setCanDelete(!!list.data?.canDelete);
            onPending(Number(count.data?.count) || 0);
        } catch (e) {
            setRows([]);
        } finally { setLoading(false); }
    }, [tab, search, onPending]);

    useEffect(() => { setLoading(true); const t = setTimeout(load, search ? 300 : 0); return () => clearTimeout(t); }, [load, search]);

    // live: refresh when a case arrives or is handled by someone else; also every 30 s
    useEffect(() => {
        const s = getSocket() || connectSocket(localStorage.getItem('email') || '');
        const join = () => s.emit('join-ops', localStorage.getItem('token') || '');
        if (s.connected) join();
        s.on('connect', join);
        const onIntake = () => load();
        s.on('ops:intake', onIntake);
        const t = setInterval(load, 30000);
        return () => { s.off('connect', join); s.off('ops:intake', onIntake); clearInterval(t); };
    }, [load]);

    useEffect(() => {
        axiosInstance.get(`${BASE_URL}/company`).then((r) => setCompanies((r.data || []).map((c: any) => ({ _id: c._id, name: c.name })))).catch(() => undefined);
        axiosInstance.get(`${BASE_URL}/servicetype`).then((r) => setServiceTypes(toServiceOptions(r.data))).catch(() => undefined);
    }, []);

    const addPasted = async () => {
        if (paste.trim().length < 10) return;
        setPasting(true);
        try {
            const r = await axiosInstance.post(`${BASE_URL}/intake/paste`, { text: paste });
            setPaste(''); setShowPaste(false);
            setTab(r.data?.data?.status === 'duplicate' ? 'duplicate' : 'review');
            setOpenId(r.data?.data?._id || null);
            load();
        } catch (e) {
            Swal.fire({ icon: 'error', title: errMsg(e, 'Could not read the message') });
        } finally { setPasting(false); }
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-1">
                    {TABS.map((t) => (
                        <button key={t.key} type="button" onClick={() => { setTab(t.key); setOpenId(null); }}
                            className={`rounded-full px-3 py-1 text-sm ${tab === t.key ? 'bg-[#1f2937] text-white dark:bg-white dark:text-[#1f2937]' : 'bg-white text-[#4b5563] ring-1 ring-[#e0e6ed] dark:bg-[#0e1726] dark:text-white-dark dark:ring-[#1b2e4b]'}`}>
                            {t.label}
                        </button>
                    ))}
                </div>
                <input className="form-input ltr:ml-auto w-full sm:w-64" placeholder="Search case ID, vehicle, mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
                <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setShowPaste((x) => !x)}>Paste a case</button>
            </div>

            {showPaste && (
                <div className="panel space-y-2">
                    <div className="text-sm font-medium">Paste a case message (when it came by phone or another number)</div>
                    <textarea className="form-textarea min-h-[160px] font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Case Id: TI03765321\nContact No: 98xxxxxxxx\nBreakdown Location: ...'} />
                    <div className="flex justify-end gap-2">
                        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setShowPaste(false)}>Cancel</button>
                        <button type="button" className="btn btn-primary btn-sm" disabled={pasting || paste.trim().length < 10} onClick={addPasted}>{pasting ? 'Reading…' : 'Read message'}</button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="panel text-center text-sm text-[#6b7280]">Loading…</div>
            ) : rows.length === 0 ? (
                <div className="panel py-10 text-center text-sm text-[#6b7280]">
                    {tab === 'review' ? 'No cases waiting. New WhatsApp cases appear here straight away.' : 'Nothing here.'}
                </div>
            ) : (
                <div className="space-y-2">
                    {rows.map((r) => (
                        <div key={r._id} className="panel p-0 overflow-hidden">
                            <button type="button" onClick={() => setOpenId(openId === r._id ? null : r._id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-[#f8f9fb] dark:hover:bg-[#1b2e4b]/40">
                                <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span>
                                <span className="font-semibold tracking-wide">{r.fields.caseId || (r.workType === 'PaymentWork' ? `${r.fields.pickup || '?'} → ${r.fields.drop || '?'}` : 'No case ID')}</span>
                                {r.workType === 'PaymentWork' ? (
                                    <span className="rounded bg-info/10 px-2 py-0.5 text-xs font-semibold text-info">Payment work{r.fields.amount ? ` · ₹${r.fields.amount}` : ''}</span>
                                ) : (
                                    <span className="text-sm text-[#4b5563] dark:text-white-dark">{r.company?.name || r.rule?.name || <em className="text-danger">Company not known</em>}</span>
                                )}
                                <span className="text-sm">{[r.fields.vehicleNumber, [r.fields.make, r.fields.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span>
                                <span className="truncate text-sm text-[#6b7280] max-w-[22rem]">{r.fields.pickup}</span>
                                <span className="ltr:ml-auto text-xs text-[#6b7280]">
                                    {r.source === 'pasted' ? 'Pasted' : 'WhatsApp'}{r.from ? ` · ${r.from}` : ''} · {fmt(r.createdAt)}
                                </span>
                                {r.status === 'review' && r.missing.length > 0 && (
                                    <span className="w-full text-xs text-danger">Missing: {r.missing.map((m) => MISSING_TEXT[m] || m).join(', ')}</span>
                                )}
                                {r.reason && <span className="w-full text-xs text-[#6b7280]">{r.reason}</span>}
                                {r.status === 'booked' && <span className="w-full text-xs text-success">Booked as {r.fileNumber}{r.handledByName ? ` by ${r.handledByName}` : ''} · {fmt(r.handledAt)}</span>}
                            </button>
                            {openId === r._id && (
                                <CaseForm key={r._id} item={r} companies={companies} serviceTypes={serviceTypes} canDelete={canDelete}
                                    onDone={(bookingId) => { load(); if (bookingId) setOpenId(null); }}
                                    onOpenBooking={(id) => navigate(`/add-booking/${id}`)} />
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

function CaseForm({ item, companies, serviceTypes, canDelete, onDone, onOpenBooking }: {
    item: Intake; companies: Option[]; serviceTypes: Option[]; canDelete: boolean;
    onDone: (bookingId?: string) => void; onOpenBooking: (id: string) => void;
}) {
    const [f, setF] = useState<Fields>({ ...item.fields });
    const [company, setCompany] = useState(item.company?._id || '');
    const [workType, setWorkType] = useState<'RSAWork' | 'PaymentWork'>(item.workType === 'PaymentWork' ? 'PaymentWork' : 'RSAWork');
    const payment = workType === 'PaymentWork';
    const [serviceType, setServiceType] = useState(item.rule?.serviceType || '');
    const [pickupLatLng, setPickupLatLng] = useState('');
    const [dropLatLng, setDropLatLng] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const editable = item.status !== 'booked' && item.status !== 'deleted';
    const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

    const problems = useMemo(() => {
        const p: string[] = [];
        if (!payment && !company) p.push('choose the company');
        if (!payment && !f.caseId) p.push('enter the case ID');
        if (payment && !(Number(String(f.amount || '').replace(/[^\d.]/g, '')) > 0)) p.push('enter the amount');
        if (String(f.phone || '').replace(/\D/g, '').length < 10) p.push('enter a 10-digit mobile');
        if (!f.pickup) p.push('enter the pickup location');
        if (pickupLatLng && !LATLNG.test(pickupLatLng)) p.push('pickup lat, long looks wrong');
        if (dropLatLng && !LATLNG.test(dropLatLng)) p.push('drop lat, long looks wrong');
        return p;
    }, [company, f, pickupLatLng, dropLatLng, payment]);

    const save = async () => {
        setBusy(true);
        try {
            await axiosInstance.put(`${BASE_URL}/intake/${item._id}`, { fields: f, company: company || null, workType });
            Swal.fire({ toast: true, position: 'top-end', timer: 1800, showConfirmButton: false, icon: 'success', title: 'Saved' });
            onDone();
        } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not save') }); } finally { setBusy(false); }
    };

    const book = async () => {
        if (problems.length) return;
        setBusy(true);
        try {
            const r = await axiosInstance.post(`${BASE_URL}/intake/${item._id}/book`, { fields: f, company: payment ? undefined : company, workType, serviceType: serviceType || undefined, pickupLatLng, dropLatLng, note });
            const b = r.data?.data?.booking;
            const go = await Swal.fire({
                icon: 'success', title: `Booked: ${b?.fileNumber}`,
                text: 'The booking is in "Booking Added". Open it to set the amount and assign a driver.',
                showCancelButton: true, confirmButtonText: 'Open booking', cancelButtonText: 'Next case',
            });
            onDone(b?._id);
            if (go.isConfirmed && b?._id) onOpenBooking(b._id);
        } catch (e) {
            Swal.fire({ icon: 'error', title: errMsg(e, 'Could not make the booking') });
            onDone();
        } finally { setBusy(false); }
    };

    const reject = async () => {
        const r = await Swal.fire({ title: 'Reject this case?', input: 'text', inputPlaceholder: 'Reason (optional)', showCancelButton: true, confirmButtonText: 'Reject' });
        if (!r.isConfirmed) return;
        try { await axiosInstance.post(`${BASE_URL}/intake/${item._id}/reject`, { reason: r.value || '' }); onDone(); } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not reject') }); }
    };
    const remove = async () => {
        const r = await Swal.fire({
            icon: 'warning', title: `Delete case ${item.fields.caseId || ''}?`,
            text: 'It moves to the Deleted list. No booking is made.',
            input: 'text', inputPlaceholder: 'Reason (optional)',
            showCancelButton: true, confirmButtonText: 'Delete', confirmButtonColor: '#e7515a',
        });
        if (!r.isConfirmed) return;
        try { await axiosInstance.delete(`${BASE_URL}/intake/${item._id}`, { data: { reason: r.value || '' } }); onDone(); } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not delete') }); }
    };
    const reopen = async () => {
        try { await axiosInstance.post(`${BASE_URL}/intake/${item._id}/reopen`); onDone(); } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not reopen') }); }
    };

    return (
        <div className="grid gap-4 border-t border-[#e0e6ed] p-4 dark:border-[#1b2e4b] lg:grid-cols-[1fr_340px]">
            <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="text-sm sm:col-span-2">
                        <span className="mb-1 block font-medium">Type of work</span>
                        <div className="inline-flex rounded-lg border border-[#e0e6ed] p-1 dark:border-[#1b2e4b]">
                            {([['RSAWork', 'Company case'], ['PaymentWork', 'Payment work']] as const).map(([k, l]) => (
                                <button key={k} type="button" disabled={!editable} onClick={() => setWorkType(k)}
                                    className={`rounded-md px-3 py-1 text-sm font-medium ${workType === k ? 'bg-primary text-white' : 'text-[#4b5563] dark:text-white-dark'}`}>{l}</button>
                            ))}
                        </div>
                        {payment && <span className="ltr:ml-3 text-xs text-[#6b7280]">No company. The file number is made automatically (PMNA-…) and the amount is saved as the total.</span>}
                    </div>
                    {!payment && (
                        <label className="text-sm">
                            <span className="mb-1 block font-medium">Company</span>
                            <select className="form-select" value={company} disabled={!editable} onChange={(e) => setCompany(e.target.value)}>
                                <option value="">— choose —</option>
                                {withCurrent(companies, item.company).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                            </select>
                        </label>
                    )}
                    <label className="text-sm">
                        <span className="mb-1 block font-medium">Service type</span>
                        <select className="form-select" value={serviceType} disabled={!editable} onChange={(e) => setServiceType(e.target.value)}>
                            <option value="">— set later in the booking —</option>
                            {serviceTypes.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                        </select>
                    </label>
                    {FIELD_LABELS.filter(([k]) => (payment ? !['clientName', 'variant', 'fleetType', 'eta', 'service'].includes(k) : k !== 'amount')).map(([k, label0]) => { const label = payment && k === 'caseId' ? 'File number (leave empty: made automatically)' : label0; return (
                        <label key={k} className={`text-sm ${['pickup', 'drop', 'problem'].includes(k) ? 'sm:col-span-2' : ''}`}>
                            <span className="mb-1 block font-medium">{label}{item.missing.includes(k) && !(payment && k === 'caseId') && <span className="text-danger"> · not found</span>}</span>
                            {['pickup', 'drop'].includes(k) ? (
                                <textarea className="form-textarea min-h-[60px]" value={f[k] || ''} disabled={!editable} onChange={(e) => set(k, e.target.value)} />
                            ) : (
                                <input className="form-input" value={f[k] || ''} disabled={!editable} onChange={(e) => set(k, e.target.value)} />
                            )}
                            {k === 'pickup' && editable && (
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <a className="text-xs text-primary underline" href={mapsLink(f.pickup || '')} target="_blank" rel="noopener noreferrer">Find on Google Maps</a>
                                    <input className="form-input form-input-sm w-56 text-xs" placeholder="Pickup lat, long (optional)" value={pickupLatLng} onChange={(e) => setPickupLatLng(e.target.value)} />
                                </div>
                            )}
                            {k === 'drop' && editable && (
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <a className="text-xs text-primary underline" href={mapsLink([f.dropName, f.drop].filter(Boolean).join(', '))} target="_blank" rel="noopener noreferrer">Find on Google Maps</a>
                                    <input className="form-input form-input-sm w-56 text-xs" placeholder="Drop lat, long (optional)" value={dropLatLng} onChange={(e) => setDropLatLng(e.target.value)} />
                                </div>
                            )}
                        </label>
                    ); })}
                    {editable && (
                        <label className="text-sm sm:col-span-2">
                            <span className="mb-1 block font-medium">Note for the booking (optional)</span>
                            <input className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />
                        </label>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'booked' && item.booking && (
                        <button type="button" className="btn btn-primary" onClick={() => onOpenBooking(String(item.booking))}>Open booking {item.fileNumber}</button>
                    )}
                    {editable && item.status !== 'rejected' && (
                        <>
                            <button type="button" className="btn btn-success" disabled={busy || problems.length > 0} onClick={book}>{busy ? 'Please wait…' : 'Approve & make booking'}</button>
                            <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={save}>Save changes</button>
                            <button type="button" className="btn btn-outline-danger" disabled={busy} onClick={reject}>Reject</button>
                        </>
                    )}
                    {canDelete && item.status !== 'booked' && item.status !== 'deleted' && (
                        <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>Delete case</button>
                    )}
                    {(['rejected', 'duplicate'].includes(item.status) || (item.status === 'deleted' && canDelete)) && (
                        <button type="button" className="btn btn-outline-secondary" onClick={reopen}>Move back to “To approve”</button>
                    )}
                    {editable && problems.length > 0 && <span className="text-xs text-danger">To approve: {problems.join(', ')}</span>}
                </div>
            </div>
            <div className="space-y-2">
                <div className="text-sm font-medium">Message as received</div>
                <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-md bg-[#f6f7fb] p-3 text-xs leading-relaxed text-[#374151] dark:bg-[#060818] dark:text-white-dark">{item.text}</pre>
                {item.secondaryIds?.length > 0 && <div className="text-xs text-[#6b7280]">Other ID in message: {item.secondaryIds.join(', ')} (saved in the booking comments)</div>}
                {item.extraLines?.length > 0 && <div className="text-xs text-[#6b7280]">Other lines: {item.extraLines.join(' · ')}</div>}
            </div>
        </div>
    );
}

// ------------------------------------------------------------------------------------------------
const emptyRule = (): Rule => ({ name: '', company: '', active: true, casePrefixes: [], keywords: [], senders: [], serviceType: '', notes: '' });
const listText = (v?: string[]) => (v || []).join(', ');
// items can be separated by commas, slashes, semicolons or new lines
const toList = (s: string) => s.split(/[,/;\n]+/).map((x) => x.trim()).filter(Boolean);
const toServiceOptions = (data: any): Option[] => (Array.isArray(data) ? data : data?.data || []).map((c: any) => ({ _id: c._id, name: c.serviceName || c.name || '' })).filter((c: Option) => c._id && c.name);

function Rules() {
    const [rules, setRules] = useState<Rule[]>([]);
    const [companies, setCompanies] = useState<Option[]>([]);
    const [serviceTypes, setServiceTypes] = useState<Option[]>([]);
    const [edit, setEdit] = useState<Rule | null>(null);
    const [texts, setTexts] = useState({ prefixes: '', keywords: '', senders: '' });
    const openEdit = (r: Rule) => { setEdit(r); setTexts({ prefixes: listText(r.casePrefixes), keywords: listText(r.keywords), senders: listText(r.senders) }); };
    const [testText, setTestText] = useState('');
    const [testResult, setTestResult] = useState<any>(null);

    const load = useCallback(() => {
        axiosInstance.get(`${BASE_URL}/intake/rules`).then((r) => setRules(r.data?.data || [])).catch(() => setRules([]));
    }, []);
    useEffect(() => {
        load();
        axiosInstance.get(`${BASE_URL}/company`).then((r) => setCompanies((r.data || []).map((c: any) => ({ _id: c._id, name: c.name })))).catch(() => undefined);
        axiosInstance.get(`${BASE_URL}/servicetype`).then((r) => setServiceTypes(toServiceOptions(r.data))).catch(() => undefined);
    }, [load]);

    const save = async () => {
        if (!edit) return;
        const body = {
            ...edit,
            casePrefixes: toList(texts.prefixes.replace(/\s+/g, ',')),
            keywords: toList(texts.keywords),
            senders: toList(texts.senders.replace(/\s+/g, ',')),
            company: edit.company?._id || edit.company || null,
            serviceType: edit.serviceType?._id || edit.serviceType || null,
        };
        try {
            if (edit._id) await axiosInstance.put(`${BASE_URL}/intake/rules/${edit._id}`, body);
            else await axiosInstance.post(`${BASE_URL}/intake/rules`, body);
            setEdit(null); load();
        } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not save') }); }
    };
    // companies that have more than one rule
    const dupGroups = useMemo(() => {
        const n = new Map<string, number>();
        rules.forEach((r) => { const k = r.company?._id || r.company || `n:${(r.name || '').trim().toLowerCase()}`; n.set(String(k), (n.get(String(k)) || 0) + 1); });
        return [...n.values()].filter((x) => x > 1).length;
    }, [rules]);
    const merge = async () => {
        const ok = await Swal.fire({ icon: 'question', title: 'Merge rules of the same company?', text: `${dupGroups} compan${dupGroups === 1 ? 'y has' : 'ies have'} more than one rule. Their prefixes, keywords and numbers are combined into one rule each. Past cases are kept.`, showCancelButton: true, confirmButtonText: 'Merge' });
        if (!ok.isConfirmed) return;
        try {
            const r = await axiosInstance.post(`${BASE_URL}/intake/rules/merge`);
            Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: `Merged — ${r.data?.removed || 0} extra rule(s) combined` });
            load();
        } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not merge') }); }
    };
    const remove = async (r: Rule) => {
        const ok = await Swal.fire({ title: `Delete the rule “${r.name}”?`, text: 'Cases already received keep their company.', showCancelButton: true, confirmButtonText: 'Delete', icon: 'warning' });
        if (!ok.isConfirmed) return;
        try { await axiosInstance.delete(`${BASE_URL}/intake/rules/${r._id}`); load(); } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not delete') }); }
    };
    const test = async () => {
        try { const r = await axiosInstance.post(`${BASE_URL}/intake/test`, { text: testText }); setTestResult(r.data?.data || null); } catch (e) { setTestResult({ error: errMsg(e, 'Could not test') }); }
    };

    return (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <p className="text-sm text-[#6b7280]">The case ID prefix tells the system which company a case is from (e.g. <b>TI0</b>, <b>SI0</b> → Europ Assistance, <b>AMM</b> → TVS). Keywords are used when the prefix does not match.</p>
                    <div className="flex shrink-0 gap-2">
                        {dupGroups > 0 && <button type="button" className="btn btn-outline-primary btn-sm" onClick={merge}>Merge same company ({dupGroups})</button>}
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => openEdit(emptyRule())}>Add company rule</button>
                    </div>
                </div>
                {edit && (
                    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/50 p-4" onClick={() => setEdit(null)}>
                    <div className="panel my-10 w-full max-w-3xl space-y-3" onClick={(e) => e.stopPropagation()}>
                        <div className="text-lg font-semibold">{edit._id ? `Edit rule: ${edit.name}` : 'Add company rule'}</div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="text-sm"><span className="mb-1 block font-medium">Name</span>
                                <input className="form-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Europ Assistance" /></label>
                            <label className="text-sm"><span className="mb-1 block font-medium">Book under company</span>
                                <select className="form-select" value={edit.company?._id || edit.company || ''} onChange={(e) => setEdit({ ...edit, company: e.target.value })}>
                                    <option value="">— choose —</option>{withCurrent(companies, edit.company).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                                </select></label>
                            <label className="text-sm"><span className="mb-1 block font-medium">Case ID prefixes (separate with , or /)</span>
                                <input className="form-input uppercase" value={texts.prefixes} onChange={(e) => setTexts({ ...texts, prefixes: e.target.value })} placeholder="TI0, SI0  or  TI0/SI0" /></label>
                            <label className="text-sm"><span className="mb-1 block font-medium">Keywords in the message (optional)</span>
                                <input className="form-input" value={texts.keywords} onChange={(e) => setTexts({ ...texts, keywords: e.target.value })} placeholder="Europ Assistance" /></label>
                            <label className="text-sm"><span className="mb-1 block font-medium">Company coordinator WhatsApp numbers</span>
                                <input className="form-input" value={texts.senders} onChange={(e) => setTexts({ ...texts, senders: e.target.value })} placeholder="9136152374" />
                                <span className="text-xs text-[#6b7280]">Cases from these numbers are taken in directly.</span></label>
                            <label className="text-sm"><span className="mb-1 block font-medium">Default service type (optional)</span>
                                <select className="form-select" value={edit.serviceType?._id || edit.serviceType || ''} onChange={(e) => setEdit({ ...edit, serviceType: e.target.value })}>
                                    <option value="">— none —</option>{serviceTypes.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                                </select></label>
                            <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium">Notes</span>
                                <input className="form-input" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
                            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="form-checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setEdit(null)}>Cancel</button>
                            <button type="button" className="btn btn-primary btn-sm" onClick={save}>Save</button>
                        </div>
                    </div>
                    </div>
                )}
                {rules.length === 0 && !edit ? (
                    <div className="panel py-8 text-center text-sm text-[#6b7280]">No company rules yet. Add Europ Assistance (TI0, SI0) and TVS (AMM) to start.</div>
                ) : (
                    <div className="panel overflow-x-auto p-0">
                        <table className="w-full text-sm">
                            <thead><tr className="text-left text-[#6b7280]"><th className="p-3">Name</th><th className="p-3">Company</th><th className="p-3">Prefixes</th><th className="p-3">Numbers</th><th className="p-3"></th></tr></thead>
                            <tbody>
                                {rules.map((r) => (
                                    <tr key={r._id} className="border-t border-[#e0e6ed] dark:border-[#1b2e4b]">
                                        <td className="p-3 font-medium">{r.name}{!r.active && <span className="ltr:ml-2 text-xs text-[#9ca3af]">(off)</span>}</td>
                                        <td className="p-3">{r.company?.name || <span className="text-danger">not set</span>}</td>
                                        <td className="p-3 font-mono">{listText(r.casePrefixes) || '—'}{r.keywords?.length ? <div className="font-sans text-xs text-[#6b7280]">{listText(r.keywords)}</div> : null}</td>
                                        <td className="p-3 text-xs">{listText(r.senders) || '—'}</td>
                                        <td className="p-3">
                                            <div className="flex justify-end gap-2">
                                                <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => openEdit({ ...r })}>Edit</button>
                                                <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => remove(r)}>Delete</button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            <div className="panel space-y-2">
                <div className="font-medium">Test a message</div>
                <p className="text-xs text-[#6b7280]">Paste a company message to see what the system reads. Nothing is saved.</p>
                <textarea className="form-textarea min-h-[180px] font-mono text-xs" value={testText} onChange={(e) => setTestText(e.target.value)} />
                <button type="button" className="btn btn-primary btn-sm" disabled={testText.trim().length < 10} onClick={test}>Test</button>
                {testResult && (testResult.error ? <div className="text-sm text-danger">{testResult.error}</div> : (
                    <div className="space-y-1 text-sm">
                        <div>Company: <b>{testResult.ruleName || <span className="text-danger">not matched</span>}</b>{testResult.company?.name ? ` → ${testResult.company.name}` : ''}</div>
                        {testResult.status === 'duplicate' && <div className="text-danger">{testResult.reason}</div>}
                        {testResult.missing?.length > 0 && <div className="text-danger">Missing: {testResult.missing.map((m: string) => MISSING_TEXT[m] || m).join(', ')}</div>}
                        <table className="w-full text-xs"><tbody>
                            {FIELD_LABELS.filter(([k]) => testResult.fields?.[k]).map(([k, l]) => (
                                <tr key={k} className="border-t border-[#eef0f4] dark:border-[#1b2e4b]"><td className="py-1 pr-2 text-[#6b7280]">{l}</td><td className="py-1">{testResult.fields[k]}</td></tr>
                            ))}
                        </tbody></table>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ------------------------------------------------------------------------------------------------
function Settings() {
    const [numbers, setNumbers] = useState('');
    const [ready, setReady] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        axiosInstance.get(`${BASE_URL}/intake/settings`).then((r) => { setNumbers((r.data?.data?.staffNumbers || []).join('\n')); setReady(!!r.data?.data?.connectReady); }).catch(() => undefined);
    }, []);
    const save = async () => {
        setBusy(true);
        try {
            const r = await axiosInstance.put(`${BASE_URL}/intake/settings`, { staffNumbers: toList(numbers) });
            setNumbers((r.data?.data?.staffNumbers || []).join('\n'));
            Swal.fire({ toast: true, position: 'top-end', timer: 1800, showConfirmButton: false, icon: 'success', title: 'Saved' });
        } catch (e) { Swal.fire({ icon: 'error', title: errMsg(e, 'Could not save') }); } finally { setBusy(false); }
    };
    return (
        <div className="grid gap-4 lg:grid-cols-2">
            <div className="panel space-y-2">
                <div className="font-medium">RSA staff numbers</div>
                <p className="text-xs text-[#6b7280]">Staff who forward company cases to the RSA WhatsApp number (any company). One per line. Company coordinator numbers are set in each company rule. Messages from any other number go to the normal customer chat.</p>
                <textarea className="form-textarea min-h-[160px] font-mono" value={numbers} onChange={(e) => setNumbers(e.target.value)} placeholder={'9876543210\n9123456780'} />
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save numbers</button>
            </div>
            <div className="panel space-y-2 text-sm">
                <div className="font-medium">Tecnavis Connect</div>
                <div>Status: {ready === null ? '…' : ready ? <span className="text-success">server key is set — ready</span> : <span className="text-danger">INTAKE_KEY is not set on the server</span>}</div>
                <p className="text-[#6b7280]">Tecnavis Connect sends each incoming message on the RSA number to:</p>
                <code className="block break-all rounded bg-[#f6f7fb] p-2 text-xs dark:bg-[#060818]">POST {BASE_URL}/intake/whatsapp</code>
                <p className="text-[#6b7280]">with the header <code>x-intake-key</code>. If the answer says <code>handled: true</code>, Connect sends the <code>reply</code> text back to the sender; otherwise it carries on with its normal flow.</p>
            </div>
        </div>
    );
}
