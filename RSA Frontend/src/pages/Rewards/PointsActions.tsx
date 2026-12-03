// Points history and "Give points" (admin only, needs the admin login password).
import { useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import { axiosInstance, BASE_URL } from '../../config/axiosConfig';

export type PointsUserType = 'Driver' | 'Showroom' | 'ShowroomStaff' | 'Executive';
export const USER_TYPE_LABEL: Record<PointsUserType, string> = {
    Driver: 'Driver',
    Showroom: 'Showroom',
    ShowroomStaff: 'Service centre',
    Executive: 'Marketing executive',
};

const KIND_LABEL: Record<string, string> = {
    booking: 'Booking verified',
    visit: 'Showroom visit',
    feedback: 'Customer feedback',
    redeem: 'Reward redeemed',
    refund: 'Redemption returned',
    admin: 'Given by admin',
    discount: 'Booking discount',
};

const fmtDate = (d?: string) =>
    d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
    useEffect(() => {
        const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', k);
        return () => window.removeEventListener('keydown', k);
    }, [onClose]);
    return (
        <div className="fixed inset-0 z-[999] flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-[8vh]" onMouseDown={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={`panel w-full ${wide ? 'max-w-3xl' : 'max-w-md'} !p-0`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-white-light px-5 py-3 dark:border-[#1b2e4b]">
                    <h5 className="text-base font-semibold">{title}</h5>
                    <button type="button" aria-label="Close" className="text-xl leading-none text-white-dark hover:text-danger" onClick={onClose}>×</button>
                </div>
                <div className="p-5">{children}</div>
            </div>
        </div>
    );
}

// ---------------------------------------------------------------------------
export function PointsHistoryModal({ userType, userId, name, onClose }: { userType: PointsUserType; userId: string; name: string; onClose: () => void }) {
    const [data, setData] = useState<{ balance: number; earned: number; used: number; data: any[] } | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        axiosInstance
            .get(`${BASE_URL}/reward/history`, { params: { userType, userId, limit: 200 } })
            .then((r) => setData(r.data))
            .catch((e) => setError(e?.response?.data?.message || 'Could not load the points history.'));
    }, [userType, userId]);

    return (
        <Modal title={`Points history — ${name}`} onClose={onClose} wide>
            {error && <p className="text-danger">{error}</p>}
            {!data && !error && <p className="text-white-dark">Loading…</p>}
            {data && (
                <>
                    <div className="mb-4 grid grid-cols-3 gap-3 text-center">
                        <div className="rounded-lg bg-primary-light p-3 dark:bg-primary/15">
                            <div className="text-xs text-white-dark">Balance now</div>
                            <div className="text-xl font-bold text-primary">{data.balance.toLocaleString('en-IN')}</div>
                        </div>
                        <div className="rounded-lg bg-success-light p-3 dark:bg-success/15">
                            <div className="text-xs text-white-dark">Earned (recorded)</div>
                            <div className="text-xl font-bold text-success">+{data.earned.toLocaleString('en-IN')}</div>
                        </div>
                        <div className="rounded-lg bg-danger-light p-3 dark:bg-danger/15">
                            <div className="text-xs text-white-dark">Used (recorded)</div>
                            <div className="text-xl font-bold text-danger">−{data.used.toLocaleString('en-IN')}</div>
                        </div>
                    </div>
                    <p className="mb-3 text-xs text-white-dark">
                        History starts from this update. Points earned before it are part of the balance but have no line here.
                    </p>
                    <div className="table-responsive max-h-[50vh]">
                        <table className="table-hover">
                            <thead>
                                <tr>
                                    <th>When</th>
                                    <th>What</th>
                                    <th>Details</th>
                                    <th className="text-right">Points</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.data.length === 0 ? (
                                    <tr><td colSpan={4} className="py-6 text-center text-white-dark">No changes recorded yet</td></tr>
                                ) : (
                                    data.data.map((x) => (
                                        <tr key={x._id}>
                                            <td className="whitespace-nowrap text-xs">{fmtDate(x.createdAt)}</td>
                                            <td>{KIND_LABEL[x.kind] || x.kind}</td>
                                            <td className="text-xs">
                                                {[x.fileNumber, x.note, x.byName ? `by ${x.byName}` : ''].filter(Boolean).join(' · ')}
                                            </td>
                                            <td className={`text-right font-semibold ${x.points > 0 ? 'text-success' : 'text-danger'}`}>
                                                {x.points > 0 ? '+' : '−'}{Math.abs(x.points).toLocaleString('en-IN')}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </Modal>
    );
}

// ---------------------------------------------------------------------------
export function GrantPointsModal({
    userType,
    userId,
    name,
    currentPoints,
    onClose,
    onDone,
}: {
    userType: PointsUserType;
    userId: string;
    name: string;
    currentPoints: number;
    onClose: () => void;
    onDone: (newBalance: number) => void;
}) {
    const [mode, setMode] = useState<'add' | 'remove'>('add');
    const [points, setPoints] = useState('');
    const [reason, setReason] = useState('');
    const [password, setPassword] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        const n = Math.trunc(Number(points));
        if (!points || !Number.isFinite(n) || n <= 0) return setError('Points is not filled.');
        if (mode === 'remove' && n > currentPoints) return setError(`Cannot take away more than they have (${currentPoints} points).`);
        if (reason.trim().length < 3) return setError('Reason is not filled.');
        if (!password) return setError('Password is not filled.');
        setError('');
        setSaving(true);
        try {
            const r = await axiosInstance.post(`${BASE_URL}/reward/grant`, {
                userType,
                userId,
                points: mode === 'add' ? n : -n,
                reason: reason.trim(),
                password,
            });
            Swal.fire({ icon: 'success', title: 'Points updated', text: r.data?.message, timer: 2500, showConfirmButton: false });
            onDone(Number(r.data?.data?.rewardPoints ?? currentPoints));
        } catch (err: any) {
            setError(err?.response?.data?.message || 'Points were not changed. Please try again.');
            setPassword('');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal title="Give points" onClose={onClose}>
            <form onSubmit={submit} className="space-y-4" autoComplete="off">
                <div className="rounded-lg bg-[#f5f6fa] p-3 text-sm dark:bg-[#1b2e4b]">
                    <div className="font-semibold">{name}</div>
                    <div className="text-white-dark">
                        {USER_TYPE_LABEL[userType]} · now <b className="text-primary">{currentPoints.toLocaleString('en-IN')}</b> points
                    </div>
                </div>
                <div className="flex overflow-hidden rounded-full border border-[#e0e6ed] dark:border-[#253b5c]">
                    {(['add', 'remove'] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => setMode(m)}
                            className={`flex-1 py-2 text-sm font-semibold ${mode === m ? (m === 'add' ? 'bg-success text-white' : 'bg-danger text-white') : ''}`}
                        >
                            {m === 'add' ? 'Add points' : 'Take away points'}
                        </button>
                    ))}
                </div>
                <label className="block">
                    <span className="text-sm font-medium">Points</span>
                    <input type="number" min={1} inputMode="numeric" className="form-input mt-1" value={points} onChange={(e) => setPoints(e.target.value)} autoFocus />
                </label>
                <label className="block">
                    <span className="text-sm font-medium">Reason</span>
                    <input className="form-input mt-1" placeholder="e.g. Booking taken by phone, file 12345" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                    <span className="text-[11px] text-white-dark">Shown in their points history.</span>
                </label>
                <label className="block">
                    <span className="text-sm font-medium">Your admin login password</span>
                    <input type="password" autoComplete="current-password" className="form-input mt-1" value={password} onChange={(e) => setPassword(e.target.value)} />
                    <span className="text-[11px] text-white-dark">Needed for every direct points change. Only for rare cases, like bookings not made through an app.</span>
                </label>
                {error && <p className="text-sm text-danger">{error}</p>}
                <div className="flex justify-end gap-2">
                    <button type="button" className="btn btn-outline-dark" onClick={onClose}>Cancel</button>
                    <button type="submit" className={`btn ${mode === 'add' ? 'btn-success' : 'btn-danger'}`} disabled={saving}>
                        {saving ? 'Saving…' : mode === 'add' ? 'Add points' : 'Take away points'}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
