// Date box that always shows and accepts dd/mm/yyyy, whatever the browser language is.
// Drop-in for <input type="date">: value / defaultValue / min / max stay "yyyy-mm-dd",
// and onChange gets an event-like object whose target.value is "yyyy-mm-dd" (or "" when cleared).
import React, { useEffect, useRef, useState } from 'react';

type ChangeEvt = { target: { value: string; name?: string; id?: string }; currentTarget: { value: string; name?: string; id?: string } };

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
    value?: string | null;
    defaultValue?: string | null;
    onChange?: (e: ChangeEvt | any) => void;
};

const ISO = /^(\d{4})-(\d{2})-(\d{2})/;
export const isoToDmy = (iso?: string | null) => {
    const m = String(iso || '').match(ISO);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
export const dmyToIso = (dmy: string) => {
    const m = String(dmy || '').trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (!m) return null;
    const d = +m[1], mo = +m[2], y = +m[3];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

// typing helper: "31122026" -> "31/12/2026"; "5/1/2026" is left as typed
const autoSlash = (raw: string) => {
    const r = raw.replace(/[^\d/.-]/g, '').replace(/[.-]/g, '/');
    const parts = r.split('/');
    // slashes only where we put them (after 2 and 4 digits), or none: rebuild from the digits
    if (parts.every((x, i) => i === parts.length - 1 || x.length === 2)) {
        const d = r.replace(/\D/g, '').slice(0, 8);
        if (d.length <= 2) return d + (raw.endsWith('/') && d.length === 2 ? '/' : '');
        if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
        return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
    }
    return r.slice(0, 10);
};

const DateInput: React.FC<Props> = ({ value, defaultValue, onChange, className = '', min, max, name, id, disabled, required, placeholder, style, ...rest }) => {
    const controlled = value !== undefined;
    const [inner, setInner] = useState<string>(String(defaultValue || ''));
    const iso = controlled ? String(value || '') : inner;
    const [text, setText] = useState(isoToDmy(iso));
    const [bad, setBad] = useState(false);
    const picker = useRef<HTMLInputElement>(null);

    // follow changes from outside (new value, data loaded later)
    useEffect(() => {
        setText(isoToDmy(iso));
        setBad(false);
    }, [iso]);
    useEffect(() => {
        if (!controlled && defaultValue !== undefined) setInner(String(defaultValue || ''));
    }, [defaultValue, controlled]);

    const emit = (v: string) => {
        if (!controlled) setInner(v);
        const t = { value: v, name: name as string | undefined, id: id as string | undefined };
        onChange?.({ target: t, currentTarget: t });
    };

    const onType = (e: React.ChangeEvent<HTMLInputElement>) => {
        const t = autoSlash(e.target.value);
        setText(t);
        if (t === '') {
            setBad(false);
            emit('');
            return;
        }
        const v = dmyToIso(t);
        if (v && (!min || v >= String(min)) && (!max || v <= String(max))) {
            setBad(false);
            if (v !== iso) emit(v);
        }
    };
    const onBlur = () => {
        if (text === '') return;
        const v = dmyToIso(text);
        if (!v) {
            setBad(true);
            return;
        }
        setBad(false);
        setText(isoToDmy(v));
    };
    const openPicker = () => {
        const el = picker.current as any;
        if (!el || disabled) return;
        try {
            if (typeof el.showPicker === 'function') el.showPicker();
            else el.click();
        } catch {
            el.focus();
        }
    };

    // width classes go on the wrapper so the box keeps its size in the layout
    const parts = String(className).split(/\s+/).filter(Boolean);
    const widthCls = parts.filter((c) => /^(\w+:)*(w-|min-w-|max-w-|flex-|shrink|grow|basis-|m[trblxy]?-|-m[trblxy]?-|ml-auto|mr-auto)/.test(c));
    const inputCls = parts.filter((c) => !widthCls.includes(c));
    const block = !widthCls.some((c) => /^(\w+:)*w-(?!full)/.test(c));

    return (
        <span className={`relative ${block ? 'block w-full' : 'inline-block'} ${widthCls.join(' ')}`} style={style}>
            <input
                {...rest}
                id={id}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                className={`${inputCls.join(' ')} w-full pr-9 ${bad ? '!border-danger' : ''}`}
                value={text}
                onChange={onType}
                onBlur={onBlur}
                placeholder={placeholder || 'dd/mm/yyyy'}
                disabled={disabled}
                required={required}
                title={bad ? 'Enter the date as dd/mm/yyyy' : rest.title}
            />
            <button
                type="button"
                tabIndex={-1}
                onClick={openPicker}
                disabled={disabled}
                aria-label="Open calendar"
                className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-[#8a90a2] hover:text-primary disabled:opacity-40"
            >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
            </button>
            {/* the browser's own calendar, opened by the button; also carries the value for plain HTML forms */}
            <input
                ref={picker}
                type="date"
                name={name}
                tabIndex={-1}
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
                value={iso}
                min={min as string | undefined}
                max={max as string | undefined}
                disabled={disabled}
                onChange={(e) => emit(e.target.value)}
            />
        </span>
    );
};

export default DateInput;
