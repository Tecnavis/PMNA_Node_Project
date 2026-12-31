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
    phone: ['cus no', 'cus mob', 'cus mobile', 'cus ph', 'cus phone', 'cus contact', 'cust no', 'cust mob', 'customer no', 'customer number', 'mob', 'mob no', 'contact', 'whatsapp no', 'contact no', 'contact number', 'customer ph no', 'customer phone', 'customer phone no', 'customer mobile', 'customer mobile no', 'customer contact', 'customer contact no', 'mobile', 'mobile no', 'phone', 'phone no', 'ph no', 'cust ph no', 'caller no', 'caller number'],
    vehicleNumber: ['veh no', 'veh number', 'veh reg no', 'vehicle reg', 'reg number', 'vehicle no', 'vehicle number', 'vehicle reg no', 'vehicle registration no', 'registration no', 'registration number', 'reg no', 'regn no', 'veh no'],
    make: ['make', 'brand', 'vehicle make'],
    model: ['model', 'vehicle model', 'model name', 'veh mod', 'veh model', 'vehicle mod'],
    variant: ['segment', 'variant'],
    vin: ['vin no', 'vin', 'vin number', 'chassis no', 'chassis number'],
    problem: ['breakdown reason', 'vehicle issue', 'issue', 'issue type', 'bd reason', 'problem', 'complaint', 'fault', 'breakdown issue', 'nature of breakdown', 'reason'],
    pickup: ['bd loc', 'bd place', 'breakdown loc', 'breakdown place', 'incident loc', 'pickup', 'pick up', 'pickup loc', 'customer location', 'breakdown location', 'bd location', 'incident location', 'pickup location', 'pick up location', 'location', 'vehicle location', 'breakdown address', 'bd address'],
    dropName: ['workshop name', 'dealer name', 'workshop', 'dealer', 'drop dealer'],
    drop: ['drp loc', 'drp location', 'drop loc', 'drop point', 'drp', 'dealer location', 'workshop location', 'workshop drop location address', 'drop location', 'drop address', 'drop location address', 'workshop address', 'dealer address', 'destination', 'drop'],
    service: ['service required', 'service', 'service type', 'service requested'],
    fleetType: ['fleet type', 'vehicle type', 'tow type'],
    eta: ['eta', 'expected time', 'reach time'],
    clientName: ['client name', 'client', 'oem'],
};

const ADDRESS_FIELDS = new Set(['pickup', 'drop']);
const EMPTY = new Set(['', 'na', 'n a', 'nil', 'null', 'none', 'not available', '-', '--', '.', 'xx', 'xxx']);

const normLabel = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isEmptyValue = (v) => EMPTY.has(normLabel(v));
const clean = (v) => String(v || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();

// "Label: value". The label starts with a letter and is short; the value can contain ':' (times).
const LABEL_LINE = /^\s*[*_~]*([A-Za-z][A-Za-z0-9 /&().'#-]{0,44}?)[*_~]*\s*[:：]\s*(.*)$/;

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
function parseCaseMessage(text, rule) {
    const index = buildLabelIndex(rule?.extraLabels);
    const raw = {};
    const extraLines = [];
    let lastField = null;   // field the previous labelled line went to
    let labelled = 0;

    const lines = String(text || '').replace(/\r/g, '').split('\n');
    for (const rawLine of lines) {
        const line = clean(rawLine);
        if (!line) continue; // blank lines do not end an address (TVS puts the PIN after a blank line)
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
        if (m && !field) {
            // a label we do not use ("ASP: ...", "Europ Assistance sent to: ...")
            extraLines.push(line);
            lastField = null;
            continue;
        }
        if (lastField && ADDRESS_FIELDS.has(lastField)) {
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
    };
    // if the phone was written under another label (or only in the text), find it anyway
    if (!fields.phone && raw.phone) fields.phone = phoneFrom(String(raw.phone).replace(/^0+/, ''));

    return { fields, secondaryIds: ids.rest, extraLines: extraLines.slice(0, 30), labelled, rawCaseId: clean(raw.caseId || '').toUpperCase() };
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
        if (prefixes.some((p) => ids.some((id) => id.toUpperCase().startsWith(p.toUpperCase()) || upperNoO(id).startsWith(upperNoO(p))))) score = 3;
        else if ((r.keywords || []).flatMap((k) => String(k || '').split(/[,/;\n]+/)).some((k) => String(k || '').trim() && lowerText.includes(String(k).trim().toLowerCase()))) score = 2;
        if (score > bestScore) { best = r; bestScore = score; }
    }
    return best;
}

/** Which important fields are missing (shown to the office). */
function missingFields(fields, rule) {
    const out = [];
    if (!rule) out.push('company');
    if (!fields.caseId) out.push('caseId');
    if (!fields.phone) out.push('phone');
    if (!fields.pickup) out.push('pickup');
    return out;
}

module.exports = { parseCaseMessage, matchRule, missingFields, DEFAULT_LABELS, normLabel, phoneFrom };
