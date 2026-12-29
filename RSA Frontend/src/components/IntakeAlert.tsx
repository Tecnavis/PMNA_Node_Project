// Office alert for WhatsApp company cases waiting for approval. Shown on every admin page.
// New case -> sound + a desktop notification (if allowed) + the floating button counts up.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { axiosInstance, BASE_URL } from '../config/axiosConfig';
import { connectSocket, getSocket } from '../utils/socket';

const SOUND = '/mixkit-signal-alert-771.wav';
export const INTAKE_PATH = '/whatsapp-cases';

export default function IntakeAlert() {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [count, setCount] = useState(0);
    const [allowed, setAllowed] = useState(true); // false: this login cannot see cases
    const [flash, setFlash] = useState('');
    const prev = useRef<number | null>(null);
    const audio = useRef<HTMLAudioElement | null>(null);
    const interacted = useRef(false);
    const owed = useRef(false);

    useEffect(() => {
        audio.current = new Audio(SOUND);
        const on = () => {
            interacted.current = true;
            if (owed.current) { owed.current = false; audio.current?.play().catch(() => undefined); }
        };
        ['click', 'keydown', 'touchstart'].forEach((e) => document.addEventListener(e, on));
        return () => ['click', 'keydown', 'touchstart'].forEach((e) => document.removeEventListener(e, on));
    }, []);

    const ding = () => {
        if (!audio.current) return;
        if (!interacted.current) { owed.current = true; return; } // browsers allow sound only after a click
        audio.current.currentTime = 0;
        audio.current.play().catch(() => undefined);
    };

    const notifyDesktop = (text: string) => {
        try {
            if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
            const n = new Notification('RSA — new WhatsApp case', { body: text, tag: 'rsa-intake' });
            n.onclick = () => { window.focus(); navigate(INTAKE_PATH); n.close(); };
        } catch (e) { /* not supported */ }
    };

    const load = useCallback(async (caseId?: string) => {
        if (!localStorage.getItem('token')) return;
        try {
            const r = await axiosInstance.get(`${BASE_URL}/intake/pending-count`, { timeout: 15000 });
            const n = Number(r.data?.count) || 0;
            if (prev.current !== null && n > prev.current) {
                ding();
                const text = `${caseId ? `${caseId} — ` : ''}${n} case${n > 1 ? 's' : ''} to approve`;
                setFlash(text);
                setTimeout(() => setFlash(''), 8000);
                notifyDesktop(text);
            }
            prev.current = n;
            setCount(n);
            setAllowed(true);
        } catch (e: any) {
            if ([401, 403].includes(e?.response?.status)) setAllowed(false);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        load();
        const t = setInterval(() => load(), 45000); // also works if the live connection drops
        const s = getSocket() || connectSocket(localStorage.getItem('email') || '');
        const join = () => s.emit('join-ops', localStorage.getItem('token') || '');
        if (s.connected) join();
        s.on('connect', join);
        const onIntake = (m: { caseId?: string }) => load(m?.caseId);
        s.on('ops:intake', onIntake);
        return () => { clearInterval(t); s.off('connect', join); s.off('ops:intake', onIntake); };
    }, [load]);

    if (!allowed || count === 0) return null;
    const onPage = pathname === INTAKE_PATH || pathname === '/'; // the dashboard has its own chip

    const open = () => {
        try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* ignore */ }
        navigate(INTAKE_PATH);
    };

    return (
        <div className="fixed bottom-5 z-[60] flex flex-col items-end gap-2 ltr:right-5 rtl:left-5 print:hidden">
            {flash && pathname !== INTAKE_PATH && (
                <div className="rounded-lg bg-[#1f2937] px-4 py-2 text-sm text-white shadow-lg">New WhatsApp case: {flash}</div>
            )}
            {!onPage && (
                <button type="button" onClick={open} title="Open WhatsApp cases"
                    className="relative flex items-center gap-2 rounded-full bg-[#16a34a] px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-[#15803d]">
                    <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                    </span>
                    {count} WhatsApp case{count > 1 ? 's' : ''} to approve
                </button>
            )}
        </div>
    );
}
