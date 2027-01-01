/**
 * Reads a company case message ("Case Id: ...", "BD location: ...") into booking fields.
 * Works line by line:
 *   - "Label: value" lines are matched to a field by the label (any case, any spacing).
 *   - Lines without a label that follow an address (pickup / drop) are added to that address,
 *     e.g. "Pin-676552 (India)" or "MALAPPURAM, KERALA" on the next line.
 *   - Everything else is kept as an extra line, so nothing in the message is lost.
 */

// Label names each field is known by. A company rule can add more (rule.extraLabels).
const DEFAULT_LABELS = {
    caseId: ['case id', 'caseid', 'case no', 'case number', 'case ref', 'job id', 'job no', 'ticket id', 'ticket no', 'reference no', 'ref no', 'claim no', 'sr no', 'service request no'],
    customerName: ['customer name', 'customer', 'name of customer', 'cust name', 'cus name', 'caller name', 'name', 'client contact name'],
    phone: ['customer contact number', 'customer contact no', 'customer mobile number', 'customer phone number', 'cus no', 'cus mob', 'cus mobile', 'cus ph', 'cus phone', 'cus contact', 'cust no', 'cust mob', 'customer no', 'customer number', 'mob', 'mob no', 'contact', 'whatsapp no', 'contact no', 'contact number', 'customer ph no', 'customer phone', 'customer phone no', 'customer mobile', 'customer mobile no', 'customer contact', 'customer contact no', 'mobile', 'mobile no', 'phone', 'phone no', 'ph no', 'cust ph no', 'caller no', 'caller number'],
    vehicleNumber: ['registration number', 'vehicle registration number', 'veh no', 'veh number', 'veh reg no', 'vehicle reg', 'reg number', 'vehicle no', 'vehicle number', 'vehicle reg no', 'vehicle registration no', 'registration no', 'registration number', 'reg no', 'regn no', 'veh no'],
    make: ['make', 'brand', 'vehicle make', 'vehicle make brand', 'make brand', 'brand name', 'vehicle brand'],
    model: ['model', 'vehicle model', 'model name', 'veh mod', 'veh model', 'vehicle mod'],
    variant: ['segment', 'variant'],
    vin: ['vin no', 'vin', 'vin number', 'chassis no', 'chassis number'],
    problem: ['incident reason', 'incident type', 'breakdown type', 'nature of complaint', 'breakdown reason', 'vehicle issue', 'issue', 'issue type', 'bd reason', 'problem', 'complaint', 'fault', 'breakdown issue', 'nature of breakdown', 'reason'],
    pickup: ['incident place', 'incident location', 'incident address', 'breakdown address', 'from', 'pickup from', 'pick up from', 'start', 'starting point', 'bd loc', 'bd place', 'breakdown loc', 'breakdown place', 'incident loc', 'pickup', 'pick up', 'pickup loc', 'customer location', 'breakdown location', 'bd location', 'incident location', 'pickup location', 'pick up location', 'location', 'vehicle location', 'breakdown address', 'bd address'],
    dropName: ['workshop name', 'dealer name', 'workshop', 'dealer', 'drop dealer'],
    drop: ['drop location only towing', 'drop address only towing', 'to', 'drop to', 'drop at', 'destination point', 'drp loc', 'drp location', 'drop loc', 'drop point', 'drp', 'dealer location', 'workshop location', 'workshop drop location address', 'drop location', 'drop address', 'drop location address', 'workshop address', 'dealer address', 'destination', 'drop'],
    service: ['service required', 'service', 'service type', 'service requested'],
    fleetType: ['fleet type', 'vehicle type', 'tow type', 'towing type', 'towing vehicle type', 'crane type'],
    eta: ['eta', 'expected time', 'reach time'],
    amount: ['amount', 'amt', 'rate', 'charge', 'charges', 'price', 'fare', 'total', 'total amount', 'rs', 'payment', 'cash'],
    clientName: ['client name', 'client', 'oem'],
};

const ADDRESS_FIELDS = new Set(['pickup', 'drop']);
const EMPTY = new Set(['', 'na', 'n a', 'nil', 'null', 'none', 'not available', '-', '--', '.', 'xx', 'xxx']);

const normLabel = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isEmptyValue = (v) => EMPTY.has(normLabel(v));
const clean = (v) => String(v || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();

// "Label: value". The label starts with a letter and is short; the value can contain ':' (times).
const LABEL_LINE = /^\s*[*_~]*([A-Za-z][A-Za-z0-9 /&().'#-]{0,44}?)[*_~]*\s*[:：]\s*(.*)$/;

// label names too general to trust without a colon ("Model SCORPIO" is fine, "to Kottakkal" is not)
const NO_COLON_SKIP = new Set(['to', 'from', 'start', 'total', 'payment', 'cash', 'rs', 'amount', 'amt', 'rate', 'fare', 'price', 'charge', 'charges',
    'contact', 'customer', 'location', 'issue', 'problem', 'name', 'mob', 'mobile', 'phone', 'drp', 'drop', 'pickup', 'pick up', 'reason', 'service',
    'client', 'dealer', 'workshop', 'brand', 'make', 'variant', 'segment', 'eta', 'complaint', 'fault', 'destination', 'vin', 'oem', 'type', 'description']);
// map links: kept with the case (shown to the office and copied to the booking), never mixed into an address
const LINK_LABELS = ['drop location link', 'drop link', 'dropoff location link', 'incident location link', 'location link', 'map link', 'maps link', 'google map link', 'google maps link', 'location url', 'map url', 'pin location'];

/** [regex, field] for "Label value" / "Label<TAB>value" lines, longest label first. */
function buildNoColonMatchers(index) {
    const list = [];
    for (const [label, field] of index.entries()) {
        if (NO_COLON_SKIP.has(label) || label.length < 4) continue;
        list.push([label, field]);
    }
    for (const l of LINK_LABELS) list.push([l, '__link']);
    list.sort((a, b) => b[0].length - a[0].length);
    return list.map(([label, field]) => [
        new RegExp(`^[*_~]*${label.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^A-Za-z0-9]+')}(?:\\s*\\([^)]*\\))?[*_~]*(?=$|[\\s:.\\-–=])[\\s:.\\-–=]*(.*)$`, 'i'),
        field,
    ]);
}

function buildLabelIndex(extraLabels) {
    const index = new Map();
    const add = (field, label) => {
        const k = normLabel(label);
        if (k && !index.has(k)) index.set(k, field);
    };
    // the company's own label names win over the defaults
    for (const [field, labels] of Object.entries(extraLabels || {})) {
        if (!DEFAULT_LABELS[field]) continue;
        for (const l of [].concat(labels || [])) add(field, l);
    }
    for (const [field, labels] of Object.entries(DEFAULT_LABELS)) for (const l of labels) add(field, l);
    return index;
}

/** Splits "TI03765321 / SI04086723" into the main id and the rest. */
function splitIds(v) {
    const ids = String(v || '').toUpperCase().split(/[\s/,;|&]+/).map((x) => x.replace(/[^A-Z0-9-]/g, '')).filter((x) => x.length >= 4);
    return { main: ids[0] || '', rest: ids.slice(1) };
}

function phoneFrom(v) {
    const groups = String(v || '').match(/\+?\d[\d\s-]{8,}\d/g) || [];
    for (const g of groups) {
        const d = g.replace(/\D/g, '');
        const ten = d.length > 10 ? d.slice(-10) : d;
        if (ten.length === 10 && /^[6-9]/.test(ten)) return ten;
    }
    return '';
}

const vehicleNoFrom = (v) => {
    const s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length >= 4 && !isEmptyValue(v) ? s.slice(0, 15) : '';
};

// "Kerala 676507 NA,Mallapuram" -> "Kerala 676507, Mallapuram"
const tidyAddress = (v) => clean(String(v || '')
    .split(',')
    .map((p) => p.trim().replace(/^(na|n\/a)\s+/i, '').replace(/\s+(na|n\/a)$/i, ''))
    .filter((p) => p && !isEmptyValue(p))
    .join(', '));

/**
 * @param {string} text   the message
 * @param {object} [rule] optional company rule (extraLabels used)
 * @returns {{ fields: object, secondaryIds: string[], extraLines: string[], labelled: number }}
 */
function parseCaseMessage(text, rule, opts = {}) {
    const index = buildLabelIndex(rule?.extraLabels);
    const noColon = buildNoColonMatchers(index);
    const raw = {};
    const extraLines = [];
    let lastField = null;   // field the previous labelled line went to
    let labelled = 0;

    const lines = String(text || '').replace(/\r/g, '').split('\n');
    for (const rawLine of lines) {
        const line = clean(rawLine);
        if (!line) continue; // blank lines do not end an address (TVS puts the PIN after a blank line)

        // "Label<TAB>value" (copied from a company portal): the tab separates label and value exactly
        const tab = String(rawLine).replace(/\r/g, '').match(/^\s*([^\t:]{2,60}?)\s*\t+\s*(.*)$/);
        if (tab && /[A-Za-z]/.test(tab[1])) {
            const labelText = tab[1].replace(/\([^)]*\)/g, ' '); // "Drop Location (only Towing Cases)" -> "Drop Location"
            const key = normLabel(labelText);
            const value = clean(tab[2]).replace(/^'+/, '');
            const f = index.get(key) || (LINK_LABELS.includes(key) || / link$/.test(key) ? '__link' : undefined);
            if (f === '__link') {
                if (value) extraLines.push(`${clean(labelText)}: ${value}`);
            } else if (f) {
                labelled++;
                if (!raw[f] || isEmptyValue(raw[f])) raw[f] = value;
            } else if (value) {
                extraLines.push(`${clean(labelText)}: ${value}`); // a label we do not use: kept for the office
            }
            lastField = null; // every portal line is complete on its own; never added to an address
            continue;
        }
        const m = line.match(LABEL_LINE);
        const field = m ? index.get(normLabel(m[1])) : undefined;
        if (m && field) {
            labelled++;
            const value = clean(m[2]);
            // first value wins, except an empty first value
            if (!raw[field] || isEmptyValue(raw[field])) raw[field] = value;
            lastField = field;
            continue;
        }
        // "Label value" or "Label<TAB>value" without a colon (company portals, Acko)
        if (!(m && field)) {
            // "(only Towing Cases)" right after the label is part of the label
            const nc = line.replace(/^([^()]{2,40}?)\s*\([^)]*\)/, '$1');
            const hit = noColon.find(([re]) => re.test(nc));
            if (hit) {
                const value = clean(nc.match(hit[0])[1]).replace(/^'+/, '');
                if (hit[1] === '__link') {
                    if (value) extraLines.push(`Location link: ${value}`);
                    lastField = null;
                    continue;
                }
                labelled++;
                if (!raw[hit[1]] || isEmptyValue(raw[hit[1]])) raw[hit[1]] = value;
                lastField = hit[1];
                continue;
            }
        }
        if (m && !field) {
            // a label we do not use ("ASP: ...", "Europ Assistance sent to: ...")
            extraLines.push(line);
            lastField = null;
            continue;
        }
        // a web link is never part of an address
        if (/^https?:\/\//i.test(line)) {
            extraLines.push(line);
            lastField = null;
            continue;
        }
        const looksLikeLabel = /^(\S+\s+){0,3}\S*\b(number|no|type|name|link|date|time|charges?|details|id|code)\b/i.test(line) && !/^\d/.test(line);
        if (lastField && ADDRESS_FIELDS.has(lastField) && !looksLikeLabel) {
            raw[lastField] = clean(`${raw[lastField] || ''}, ${line}`.replace(/^,\s*/, ''));
            continue;
        }
        extraLines.push(line);
    }

    const ids = splitIds(raw.caseId);
    const fields = {
        caseId: ids.main,
        customerName: isEmptyValue(raw.customerName) ? '' : clean(raw.customerName).slice(0, 80),
        phone: phoneFrom(raw.phone),
        vehicleNumber: vehicleNoFrom(raw.vehicleNumber),
        make: isEmptyValue(raw.make) ? '' : clean(raw.make).slice(0, 40),
        model: isEmptyValue(raw.model) ? '' : clean(raw.model).slice(0, 60),
        variant: isEmptyValue(raw.variant) ? '' : clean(raw.variant).slice(0, 80),
        vin: isEmptyValue(raw.vin) ? '' : clean(raw.vin).toUpperCase().slice(0, 30),
        problem: isEmptyValue(raw.problem) ? '' : clean(raw.problem).slice(0, 200),
        pickup: tidyAddress(raw.pickup).slice(0, 300),
        dropName: isEmptyValue(raw.dropName) ? '' : clean(raw.dropName).slice(0, 120),
        drop: tidyAddress(raw.drop).slice(0, 300),
        service: isEmptyValue(raw.service) ? '' : clean(raw.service).slice(0, 60),
        fleetType: isEmptyValue(raw.fleetType) ? '' : clean(raw.fleetType).slice(0, 60),
        eta: isEmptyValue(raw.eta) ? '' : clean(raw.eta).slice(0, 40),
        clientName: isEmptyValue(raw.clientName) ? '' : clean(raw.clientName).slice(0, 80),
        amount: amountFrom(raw.amount),
    };
    // if the phone was written under another label (or only in the text), find it anyway
    if (!fields.phone && raw.phone) fields.phone = phoneFrom(String(raw.phone).replace(/^0+/, ''));

    let guessed = false;
    let workType = 'RSAWork';
    if (!fields.caseId && (labelled < 2 ? detectPaymentWork(text, fields) : !!(fields.pickup && fields.drop && fields.amount))) workType = 'PaymentWork';
    if (workType === 'RSAWork' && (!fields.caseId || labelled < 2)) guessed = fillUnlabelled(text, fields, opts.prefixes || [], labelled < 2);
    if (workType === 'PaymentWork') { guessed = true; if (labelled < 2) extraLines.length = 0; }
    // a message without labels has been read piece by piece; its lines are not "other details"
    if (guessed && labelled < 2) extraLines.length = 0;

    return { fields, workType, secondaryIds: ids.rest, extraLines: extraLines.slice(0, 30), labelled, guessed, rawCaseId: clean(raw.caseId || '').toUpperCase() };
}

/** "2800", "Rs 2800", "₹2,800", "2800/-" -> "2800" ("" when it is not an amount) */
function amountFrom(v) {
    const t = String(v || '').replace(/[,\s]/g, '').replace(/^(rs\.?|inr|₹)/i, '').replace(/(\/-|rs\.?|rupees?)$/i, '');
    return /^\d{2,6}(\.\d{1,2})?$/.test(t) ? String(Math.round(Number(t))) : '';
}

// ---- payment work: "Edappatta to kvr maruti tirurkkad / 9947398124 / 2800" ----------------------
const ROUTE_RE = /^(.{2,120}?)\s+(?:to|2|->|=>|→|till|upto|up to)\s+(.{2,160})$/i;

/** Fills pickup / drop / phone / amount for a payment-work message. true when it is one (fields untouched otherwise). */
function detectPaymentWork(text, fields) {
    // labelled: "From: Tirur / To: Kottakkal / Amount: 1800"
    if (fields.pickup && fields.drop && (fields.amount || fields.phone) && !fields.caseId) return true;

    const lines = String(text || '').replace(/\r/g, '').split('\n').map((x) => clean(x)).filter(Boolean);
    if (lines.length > 8) return false; // payment work is a short message; long ones are company cases
    let route = null;
    let amount = fields.amount || '';
    let phone = fields.phone || '';
    let reg = '';
    const rest = [];
    const takeNumbers = (txt) => {
        let left = txt;
        const ph = phoneFrom(left);
        if (ph) { if (!phone) phone = ph; left = left.replace(/\+?\d[\d\s-]{8,}\d/, ' '); }
        for (const tok of clean(left).split(/\s+/)) {
            const a = amountFrom(tok.replace(/^(amount|amt|rate|fare|total)[:=-]?/i, ''));
            // 100 and above; not a PIN code like 676552
            if (a && !amount && Number(a) >= 100 && !(a.length === 6 && /^6[7-9]/.test(a))) { amount = a; left = left.replace(tok, ' '); }
        }
        const r = clean(left).split(/\s+/).map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, '')).find((w) => REG_RE.test(w));
        if (r) { if (!reg) reg = r; left = left.replace(new RegExp(r, 'i'), ' '); }
        return clean(left.replace(/₹|\brs\.?(?=\s|$)|\/-/gi, ' '));
    };
    for (const line of lines) {
        if (LABEL_LINE.test(line) && !/\bto\b/i.test(line.split(':')[0])) continue; // labelled lines were read already
        const m = !route && line.match(ROUTE_RE);
        if (m && /[A-Za-z]{3}/.test(m[1]) && /[A-Za-z]{3}/.test(m[2]) && m[1].length <= 60 && m[2].length <= 90) {
            const to = takeNumbers(m[2]);          // "Malappuram 9847012345 ₹2000" on the same line
            route = [clean(m[1]).replace(/^(from|frm)\s+/i, ''), to];
            continue;
        }
        const left = takeNumbers(line);
        if (/[A-Za-z]{3}/.test(left)) rest.push(left);
    }
    if (!route || !route[1] || !(phone || amount)) return false;
    if (!fields.pickup) fields.pickup = route[0].slice(0, 300);
    if (!fields.drop) fields.drop = route[1].slice(0, 300);
    if (!fields.phone) fields.phone = phone;
    if (!fields.amount) fields.amount = amount;
    if (!fields.vehicleNumber && reg) fields.vehicleNumber = reg;
    // a name or note on its own line ("Rahul", "Swift, starting problem")
    if (rest.length) {
        if (!fields.customerName && rest[0].split(/\s+/).length <= 3) fields.customerName = rest.shift().slice(0, 80);
        if (rest.length && !fields.problem) fields.problem = rest.join(' · ').slice(0, 200);
    }
    return true;
}

// ---- messages without labels (values copied from a company portal / spreadsheet) ----------
const VIN_RE = /^(?=.*\d)(?=.*[A-Z])[A-HJ-NPR-Z0-9]{17}$/;
const REG_RE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$|^\d{2}BH\d{4}[A-Z]{1,2}$/;

/**
 * "ATKMF270071069  MBJUYML1STG231534  Urban Cruiser Hyryder  Panangangara VENGALAM  KL53W8176"
 * Case ID = a token that starts with a company prefix (or letters followed by many digits),
 * VIN = 17 letters/digits, vehicle number = Indian registration, mobile = 10 digits.
 * The remaining pieces: first = model, the rest = pickup place. The office checks them before approving.
 */
function fillUnlabelled(text, fields, prefixes, unlabelledMessage = true) {
    const pre = prefixes.map((p) => String(p || '').toUpperCase().trim()).filter(Boolean).sort((a, b) => b.length - a.length);
    // pieces: each line, and each tab / 2+ spaces separated cell
    const pieces = String(text || '').replace(/\r/g, '').split(/\n|\t| {2,}/).map((x) => clean(x)).filter(Boolean);
    const rest = [];
    let found = false;
    for (const piece of pieces) {
        if (!unlabelledMessage && LABEL_LINE.test(piece)) continue;
        const words = piece.split(/\s+/);
        const left = [];
        for (const w0 of words) {
            const w = w0.toUpperCase().replace(/[^A-Z0-9#-]/g, '');
            const bare = w.replace(/-/g, '');
            if (!fields.caseId && w.length >= 6 && /\d{4,}/.test(w) && (pre.some((p) => w.startsWith(p) || upperNoO(w).startsWith(upperNoO(p))) || (!pre.length && /^[A-Z#]{2,8}\d{6,}$/.test(w)))) {
                fields.caseId = w.replace(/^#/, pre.includes('#') ? '#' : '');
                found = true;
                continue;
            }
            if (!fields.vin && VIN_RE.test(bare)) { fields.vin = bare; continue; }
            if (!fields.vehicleNumber && REG_RE.test(bare)) { fields.vehicleNumber = bare; continue; }
            const ph = /^\+?\d[\d-]{9,13}$/.test(w0) ? phoneFrom(w0) : '';
            if (!fields.phone && ph) { fields.phone = ph; continue; }
            left.push(w0);
        }
        const t = clean(left.join(' '));
        if (t && /[A-Za-z]/.test(t)) rest.push(t);
    }
    // something that identifies a case: case ID, vehicle number or chassis number
    const identified = found || !!fields.vehicleNumber || !!fields.vin;
    if (!identified || !unlabelledMessage) return found;
    // one free sentence ("Swift breakdown at Tirur bus stand, call me") is the problem, not a model name
    if (rest.length === 1 && rest[0].split(/\s+/).length > 4) {
        if (!fields.problem) fields.problem = rest[0].replace(/[,\s]+(call|ph|phone|mob)\.?$/i, '').slice(0, 200);
        return true;
    }
    if (!fields.model && rest.length) fields.model = rest.shift().slice(0, 60);
    if (!fields.pickup && rest.length) fields.pickup = tidyAddress(rest.join(', ')).slice(0, 300);
    return true;
}

const upperNoO = (s) => String(s || '').toUpperCase().replace(/O/g, '0'); // "SIO" and "SI0" are the same prefix

/** Picks the company rule for a message: case-ID prefix first, then keywords. */
function matchRule(rules, parsed, text) {
    const ids = [parsed.fields.caseId, ...(parsed.secondaryIds || []), parsed.rawCaseId].filter(Boolean);
    const lowerText = String(text || '').toLowerCase();
    let best = null;
    let bestScore = 0;
    for (const r of rules || []) {
        if (r.active === false) continue;
        let score = 0;
        const prefixes = (r.casePrefixes || []).flatMap((p) => String(p || '').split(/[,/;\s]+/)).map((p) => p.trim()).filter(Boolean);
        // the longest matching prefix wins: "ATKMF…" belongs to ATKMF (TVS), not to AT (GLOBAL)
        const hit = prefixes.filter((p) => ids.some((id) => id.toUpperCase().startsWith(p.toUpperCase()) || upperNoO(id).startsWith(upperNoO(p))));
        if (hit.length) score = 3 + Math.max(...hit.map((p) => p.length)) / 100;
        else if ((r.keywords || []).flatMap((k) => String(k || '').split(/[,/;\n]+/)).some((k) => String(k || '').trim() && lowerText.includes(String(k).trim().toLowerCase()))) score = 2;
        if (score > bestScore) { best = r; bestScore = score; }
    }
    return best;
}

/** Which important fields are missing (shown to the office). */
function missingFields(fields, rule, workType = 'RSAWork') {
    const out = [];
    if (workType === 'PaymentWork') {
        if (!fields.phone) out.push('phone');
        if (!fields.pickup) out.push('pickup');
        if (!fields.amount) out.push('amount');
        return out;
    }
    if (!rule) out.push('company');
    if (!fields.caseId) out.push('caseId');
    if (!fields.phone) out.push('phone');
    if (!fields.pickup) out.push('pickup');
    return out;
}

/** "ok", "hi", "thanks", "👍", "sent", "call me" …: chat, not case details. */
const CHAT_WORDS = new Set(['ok', 'okay', 'k', 'kk', 'hi', 'hii', 'hello', 'hlo', 'hai', 'thanks', 'thank', 'you', 'thankyou', 'tnx', 'thx', 'done', 'yes', 'no', 'ya', 'yeah',
    'sent', 'send', 'received', 'noted', 'good', 'morning', 'evening', 'night', 'sir', 'madam', 'bro', 'please', 'pls', 'plz', 'call', 'me', 'back', 'wait', 'fine', 'sure',
    'seen', 'checked', 'check', 'it', 'this', 'that', 'the', 'will', 'do', 'i', 'am', 'on', 'way', 'reached', 'reach', 'coming', 'come', 'now', 'later', 'sorry', 'welcome',
    'to', 'at', 'by', 'in', 'office', 'base', 'home', 'going', 'go', 'there', 'here', 'leave', 'leaving', 'pm', 'min', 'mins', 'minutes', 'hour', 'hours', 'today', 'tomorrow',
    'we', 'you', 'he', 'she', 'they', 'is', 'are', 'was', 'be', 'and', 'or', 'a', 'an', 'of', 'for', 'with', 'after', 'before', 'soon', 'also', 'ready', 'free', 'busy']);
/** Only greetings / thanks / emoji (never case details, even as a follow-up). */
function isPureChat(text) {
    const t = String(text || '').trim();
    if (!t || !/[A-Za-z0-9\u0D00-\u0D7F]/.test(t)) return true;
    if (/\d{3,}/.test(t.replace(/\b\d{1,2}[:.]\d{2}\b/g, ' '))) return false; // phone, amount, case ID, vehicle
    // small numbers are times ("by 10", "10:30", "2pm"): still chat
    const words = t.toLowerCase().replace(/\b\d{1,2}([:.]\d{2})?\s*(am|pm)?\b/g, ' ').replace(/[^a-z\u0D00-\u0D7F\s]/g, ' ').split(/\s+/).filter(Boolean);
    return words.length <= 10 && words.every((w) => CHAT_WORDS.has(w));
}
function isChat(text) {
    const t = String(text || '').trim();
    if (!t) return true;
    if (!/[A-Za-z0-9\u0D00-\u0D7F]/.test(t)) return true; // only emoji / punctuation
    if (/\d{3,}/.test(t)) return false; // numbers: phone, amount, case ID, vehicle
    const words = t.toLowerCase().replace(/[^a-z\u0D00-\u0D7F\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (words.length <= 6 && words.every((w) => CHAT_WORDS.has(w))) return true;
    return t.length < 12 && !t.includes('\n');
}

/** true when a message carries case details (not just "ok" / "hi"). */
function looksLikeCase(parsed, text) {
    const f = parsed.fields || {};
    if (String(text || '').trim().length < 10) return false;
    if (parsed.workType === 'PaymentWork') return true;
    if (f.caseId || f.vehicleNumber || f.vin) return true;
    if (parsed.labelled >= 2) return true;
    return parsed.labelled >= 1 && !!(f.phone || f.pickup);
}

module.exports = { isPureChat, isChat, amountFrom, looksLikeCase, parseCaseMessage, matchRule, missingFields, DEFAULT_LABELS, normLabel, phoneFrom };
