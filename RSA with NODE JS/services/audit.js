/**
 * Login history and staff activity log for the admin website.
 * Writes happen in the background and can never fail or slow down the request itself.
 */
const jwt = require('jsonwebtoken');

const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || req.socket?.remoteAddress || '';

function device(ua = '') {
    const s = String(ua);
    const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Other';
    const os = /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iPhone/iPad' : /Windows/.test(s) ? 'Windows' : /Mac OS X/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'Other';
    return `${browser} on ${os}`;
}

function recordLogin(req, fields) {
    try {
        const LoginEvent = require('../Model/loginEvent');
        LoginEvent.create({ ...fields, login: String(fields.login || '').slice(0, 120), ip: clientIp(req), device: device(req.headers['user-agent']) }).catch((e) => console.error('[audit] login', e.message));
    } catch (e) {
        console.error('[audit] login', e.message);
    }
}

const ID = /[0-9a-fA-F]{24}/;
// [methods, regex, readable action, category] — first match wins
const LABELS = [
    // apps and newer screens (specific ones first)
    [['PATCH'], /^\/booking\/(addingpickupimage|pickupimage)\//, 'Uploaded pickup photos', 'booking'],
    [['PATCH'], /^\/booking\/(addingdropoffimage|dropoffimage)\//, 'Uploaded drop-off photos', 'booking'],
    [['PATCH'], /^\/booking\/inventory\//, 'Saved the vehicle inventory', 'booking'],
    [['PUT'], /^\/booking\/pickupbyadmin\//, 'Marked a vehicle as picked up', 'booking'],
    [['POST'], /^\/booking\/(showroom|showroom-staff)\/add-booking/, 'Booked from the service centre app', 'booking'],
    [['POST'], /^\/booking\/new-booking/, 'Created a booking', 'booking'],
    [['PATCH', 'POST'], /^\/booking\/(upload-payment-qr|initiate-upi|verify-upi)\//, 'UPI payment for a booking', 'money'],
    [['POST'], /^\/customer\/bookings\/[^/]+\/cancel/, 'Customer cancelled a booking', 'booking'],
    [['POST'], /^\/customer\/bookings\/?$/, 'Customer made a booking', 'booking'],
    [['POST'], new RegExp(`^/intake/${ID.source}/book`), 'Approved a WhatsApp case (booking made)', 'booking'],
    [['POST'], new RegExp(`^/intake/${ID.source}/reject`), 'Rejected a WhatsApp case', 'booking'],
    [['POST'], new RegExp(`^/intake/${ID.source}/reopen`), 'Moved a WhatsApp case back to approval', 'booking'],
    [['DELETE'], new RegExp(`^/intake/${ID.source}/?$`), 'Deleted a WhatsApp case', 'delete'],
    [['PUT'], new RegExp(`^/intake/${ID.source}/?$`), 'Corrected a WhatsApp case', 'booking'],
    [['POST'], /^\/intake\/paste/, 'Pasted a WhatsApp case', 'booking'],
    [['POST', 'PUT', 'DELETE'], /^\/intake\/(rules|settings)/, 'Changed WhatsApp case settings', 'settings'],
    [['POST', 'PATCH'], /^\/attendance/, 'Attendance check-in / out', 'people'],
    [['POST', 'PUT', 'PATCH', 'DELETE'], /^\/leaves/, 'Leave request', 'people'],
    [['POST'], /^\/exec\/tasks\/[^/]+\/done/, 'Finished an executive task', 'people'],
    [['POST'], /^\/expense\/?$/, 'Added an expense', 'money'],
    [['POST'], /^\/diesel-expenses\/?$/, 'Added a diesel expense', 'money'],
    [['POST', 'PUT', 'PATCH'], /^\/reward/, 'Rewards change', 'money'],
    [['POST'], /^\/booking\/?$/, 'Created a booking', 'booking'],
    [['PATCH'], /^\/booking\/cancel\//, 'Cancelled a booking', 'booking'],
    [['PATCH'], /^\/booking\/verifybooking\//, 'Verified a booking', 'booking'],
    [['PATCH'], /^\/booking\/accountantverify\//, 'Accountant-verified a booking', 'money'],
    [['PATCH'], /^\/booking\/update-approve\//, 'Approved a booking', 'booking'],
    [['PUT'], /^\/booking\/postfeedback\//, 'Saved booking feedback', 'booking'],
    [['PATCH'], /^\/booking\/(sattle-amount|sattle-amount-staff|settle-amount-company|settle-amount-driver|settle-cash-pending)\//, 'Settled cash for a booking', 'money'],
    [['PATCH'], /^\/booking\/(distribute-amount|settle-driver-balance-salary)/, 'Distributed / settled amounts', 'money'],
    [['PATCH'], /^\/booking\/updatefilenumber\//, 'Changed a file number', 'booking'],
    [['PUT', 'PATCH'], /^\/booking\//, 'Edited a booking', 'booking'],
    [['DELETE'], /^\/booking\//, 'Removed booking photos', 'delete'],
    [['POST', 'PUT', 'PATCH', 'DELETE'], /^\/(cash-received-details|cash-received-details-staff|cash-collection-details|advance-payment|showroom-payments)/, 'Recorded a payment', 'money'],
    [['PATCH'], /^\/expense\/update-expense\//, 'Approved / rejected an expense', 'money'],
    [['PATCH'], /^\/expense\/complete-settlement\//, 'Settled driver expenses', 'money'],
    [['PATCH'], /^\/diesel-expenses\/[^/]+\/approve/, 'Approved a diesel expense', 'money'],
    [['POST', 'PUT', 'PATCH', 'DELETE'], /^\/company-expenses/, 'Changed a company expense', 'money'],
    [['POST'], /^\/exec-tasks\/assign/, 'Gave showrooms to an executive', 'people'],
    [['POST'], /^\/exec-tasks\/unassign/, 'Took showrooms back from an executive', 'people'],
    [['POST', 'PATCH', 'DELETE'], /^\/exec-tasks/, 'Changed an executive task', 'people'],
    [['DELETE'], /^\/(driver|provider|staff|company|showroom|vehicle|reward|servicetype|serviceType|baselocation|petrol-pumps|expense|marketing-executives)\b/, 'Deleted a record', 'delete'],
    [['POST', 'PUT'], /^\/(driver|provider)\b/, 'Added / edited a driver or provider', 'people'],
    [['POST', 'PUT'], /^\/staff\b/, 'Added / edited staff', 'people'],
    [['PUT'], /^\/permissions\//, 'Changed staff permissions', 'settings'],
    [['POST', 'PUT', 'PATCH'], /^\/(company|showroom|servicetype|serviceType|baselocation|petrol-pumps|vehicle|reward|point|marketing-executives|role)\b/, 'Changed settings / master data', 'settings'],
    [['POST', 'DELETE'], /^\/booking-tools\/[^/]+\/tracking-links/, 'Shared / switched off a tracking link', 'booking'],
    [['POST'], /^\/booking-tools\/[^/]+\/reassign-approval/, 'Decided a dispatch suggestion', 'booking'],
];
const SKIP = [/^\/(staff|admin)\/login/, /^\/reminders/, /^\/me\//, /^\/tv\//, /^\/whatsapp/, /^\/t\//];

const labelFor = (method, path) => {
    const hit = LABELS.find(([m, re]) => m.includes(method) && re.test(path));
    if (hit) return { action: hit[2], category: hit[3] };
    return { action: `${method === 'DELETE' ? 'Deleted' : method === 'POST' ? 'Added' : 'Changed'} ${path.split('/')[1] || 'item'}`, category: method === 'DELETE' ? 'delete' : 'other' };
};

// ---- who is it (from the login token) ----------------------------------------------------
const APP_OF = {
    Admin: 'Admin website',
    Staff: 'Admin website',
    Driver: 'Driver app',
    Provider: 'Provider app',
    Showroom: 'Service centre app',
    ShowroomStaff: 'Service centre app',
    executive: 'Executive app',
    MarketingExecutive: 'Executive app',
    Customer: 'Customer app',
};
// app calls that happen all the time and say nothing useful
const APP_SKIP = [/^\/(reminders|me|tv|t|ops)\b/, /^\/attendance\/?$/, /fcm|device-token|push-token|heartbeat|location\/live/i];

// ---- short safe summary of a request ---------------------------------------------------------
const SECRET = /pass|otp|token|secret|pin\b|key|cvv|card|account(no|number)|ifsc|aadhaar|pan\b/i;
const BULKY = /image|photo|picture|file|base64|signature|blob|attachment|qr/i;
const AMOUNT_KEYS = ['amount', 'receivedAmount', 'advance', 'totalAmount', 'totalDriverAmount', 'collectedAmount', 'payableAmount', 'cashAmount', 'paidAmount', 'salary', 'expense', 'price'];
const NOTE_KEYS = [
    ['status', 'Status'], ['workType', 'Work'], ['remark', 'Remark'], ['remarks', 'Remark'], ['comments', 'Comment'], ['reason', 'Reason'], ['note', 'Note'],
    ['customerName', 'Customer'], ['customerVehicleNumber', 'Vehicle'], ['mob1', 'Mobile'], ['location', 'Pickup'], ['dropoffLocation', 'Drop'],
    ['name', 'Name'], ['phone', 'Phone'], ['type', 'Type'], ['receivedUser', 'Received by'], ['category', 'Category'], ['description', 'Description'],
];
const short = (v, n = 60) => {
    const t = String(v ?? '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function summarise(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    const keys = Object.keys(body).filter((k) => !SECRET.test(k));
    const fields = keys.filter((k) => !BULKY.test(k)).slice(0, 20);
    let amount;
    for (const k of AMOUNT_KEYS) {
        const n = Number(body[k]);
        if (body[k] !== undefined && body[k] !== '' && Number.isFinite(n)) { amount = n; break; }
    }
    const notes = [];
    for (const [k, label] of NOTE_KEYS) {
        const v = body[k];
        if (v === undefined || v === null || v === '' || typeof v === 'object' || SECRET.test(k)) continue;
        notes.push(`${label}: ${short(v)}`);
        if (notes.length >= 5) break;
    }
    return { fields, amount, details: notes.join(' · ').slice(0, 400) };
}

// file number / _id from what the server answered (e.g. a new booking)
function fromResponse(out) {
    try {
        const cands = [out, out?.data, out?.booking, out?.data?.booking, out?.result].filter((x) => x && typeof x === 'object' && !Array.isArray(x));
        for (const c of cands) {
            if (c.fileNumber || (c._id && (c.customerVehicleNumber || c.workType))) return { fileNumber: c.fileNumber ? String(c.fileNumber) : '', id: c._id ? String(c._id) : '' };
        }
    } catch (e) { /* ignore */ }
    return {};
}

const isId = (v) => typeof v === 'string' ? /^[0-9a-fA-F]{24}$/.test(v) : !!(v && /^[0-9a-fA-F]{24}$/.test(String(v)));

/** Finds the case (file number, vehicle, customer) and the person a change is about. Never throws. */
async function lookUp(path, body, targetId, out) {
    const r = {};
    try {
        const mongoose = require('mongoose');
        const model = (n) => mongoose.models[n];
        const seg = (path.split('/')[1] || '').toLowerCase();

        // the case
        let bookingId = '';
        if (targetId && /^(booking|booking-tools|bookingnote)$/.test(seg)) bookingId = targetId;
        for (const k of ['bookingId', 'booking', 'caseId']) if (!bookingId && isId(body?.[k])) bookingId = String(body[k]);
        if (!bookingId && out.id) bookingId = out.id;
        if (bookingId && model('Booking')) {
            const b = await model('Booking').findById(bookingId).setOptions({ _includeHidden: true }).select('fileNumber customerVehicleNumber customerName').lean();
            if (b) {
                r.bookingId = String(b._id);
                r.caseId = b.fileNumber || '';
                r.subject = [b.customerVehicleNumber, b.customerName].filter((x) => x && x !== 'NA').join(' · ');
            }
        }
        if (!r.caseId && (out.fileNumber || body?.fileNumber)) r.caseId = String(out.fileNumber || body.fileNumber);
        if (!r.subject && (body?.customerVehicleNumber || body?.customerName)) r.subject = [body.customerVehicleNumber, body.customerName].filter(Boolean).join(' · ');

        // the person it is about
        const who = [
            ['Driver', body?.driverId || body?.driver || (seg === 'driver' ? targetId : '')],
            ['Provider', body?.providerId || body?.provider || (seg === 'provider' ? targetId : '')],
            ['Staff', body?.staffId || (seg === 'staff' ? targetId : '')],
            ['Showroom', body?.showroomId || body?.showroom || (seg === 'showroom' || seg === 'showroom-payments' ? targetId : '')],
            ['Company', body?.companyId || (seg === 'company' ? targetId : '')],
        ];
        for (const [m, id] of who) {
            if (!isId(id) || !model(m)) continue;
            const doc = await model(m).findById(String(id)).select('name').lean();
            if (doc?.name) {
                const label = m === 'Showroom' ? 'Service centre' : m;
                r.party = `${label}: ${doc.name}`;
                break;
            }
        }
    } catch (e) { /* best effort */ }
    return r;
}

/** Express middleware: log saving requests from the admin website and the apps. */
function activityLogger(req, res, next) {
    try {
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
        const path = req.path || '';
        if (SKIP.some((re) => re.test(path))) return next();
        const header = req.header('Authorization');
        if (!header) return next();
        let d;
        try {
            d = jwt.verify(header.replace('Bearer ', ''), process.env.JWT_SECRET);
        } catch {
            return next();
        }
        const role = d?.role || d?.user?.role || (/^\/(marketing-executives|exec)\b/.test(path) ? 'executive' : '');
        const app = APP_OF[role];
        if (!app) return next();
        if (role !== 'Admin' && role !== 'Staff' && APP_SKIP.some((re) => re.test(path))) return next();
        const started = Date.now();

        // remember the case number the server answers with (new bookings)
        const origJson = res.json.bind(res);
        res.json = (out) => {
            try { res.locals.__auditOut = fromResponse(out); } catch (e) { /* ignore */ }
            return origJson(out);
        };

        res.on('finish', () => {
            setImmediate(async () => {
                try {
                    const { action, category } = labelFor(req.method, path);
                    const targetId = (path.match(ID) || [])[0] || '';
                    const sum = summarise(req.body);
                    const found = await lookUp(path, req.body || {}, targetId, res.locals.__auditOut || {});
                    const ActivityLog = require('../Model/activityLog');
                    await ActivityLog.create({
                        actor: { role, id: d.id ? String(d.id) : '', name: d.name || d.user?.name || '' },
                        app,
                        method: req.method,
                        path: path.slice(0, 200),
                        action,
                        category,
                        targetId,
                        caseId: found.caseId || '',
                        bookingId: found.bookingId || '',
                        subject: [found.subject, found.party].filter(Boolean).join(' · ').slice(0, 200),
                        amount: sum.amount,
                        details: sum.details,
                        fields: sum.fields,
                        status: res.statusCode,
                        ok: res.statusCode < 400,
                        ip: clientIp(req),
                        device: device(req.headers['user-agent']),
                        at: new Date(started),
                    });
                } catch (e) {
                    console.error('[audit] activity', e.message);
                }
            });
        });
    } catch (e) {
        console.error('[audit]', e.message);
    }
    return next();
}

// ---- app logins (driver, provider, service centre, executive, customer) ---------------------
// [path, kind, login field(s)] — the admin and staff logins record themselves in their controllers
const APP_LOGINS = [
    [/^\/driver\/verify-login\/?$/, 'driver', ['phone']],
    [/^\/driver\/send-otp\/?$/, 'driver', ['phone']],
    [/^\/provider\/verify-login\/?$/, 'provider', ['phone']],
    [/^\/provider\/send-otp\/?$/, 'provider', ['phone']],
    [/^\/showroom\/login\/?$/, 'service-centre', ['username']],
    [/^\/showroom\/staff-signin(\/verify)?\/?$/, 'service-centre-staff', ['phoneNumber', 'phone']],
    [/^\/showroom\/staff-signin\/send-otp\/?$/, 'service-centre-staff', ['phoneNumber', 'phone']],
    [/^\/marketing-executives\/login\/?$/, 'executive', ['email', 'phone', 'username']],
    [/^\/customer\/auth\/(verify-otp|send-otp)\/?$/, 'customer', ['phone']],
];

/** Records app logins from the login routes' answers. Never changes the answer. */
function appLoginWatcher(req, res, next) {
    try {
        if (req.method !== 'POST') return next();
        const hit = APP_LOGINS.find(([re]) => re.test(req.path || ''));
        if (!hit) return next();
        const [, kind, loginKeys] = hit;
        const isSendOtp = /send-otp/.test(req.path);
        const loginTyped = loginKeys.map((k) => req.body?.[k]).find((v) => v !== undefined && v !== '') || '';
        const origJson = res.json.bind(res);
        res.json = (out) => {
            try {
                const okStatus = res.statusCode < 400 && out?.success !== false;
                if (isSendOtp) {
                    // only failed code requests are worth keeping (unknown numbers)
                    if (!okStatus) recordLogin(req, { kind, login: String(loginTyped), success: false, reason: /not registered|invalid|not found/i.test(out?.message || '') ? 'unknown-user' : 'otp-not-sent' });
                } else if (okStatus && out?.token) {
                    const t = jwt.decode(out.token) || {};
                    recordLogin(req, {
                        kind,
                        userId: String(t.id || t.staffId || out.driverId || out.providerId || out.staffId || ''),
                        name: t.name || out.name || out.data?.name || out.executive?.name || out.user?.name || '',
                        login: String(loginTyped),
                        success: true,
                        reason: 'ok',
                    });
                } else if (!okStatus) {
                    const m = String(out?.message || '');
                    recordLogin(req, { kind, login: String(loginTyped), success: false, reason: /otp|code/i.test(m) ? 'otp-wrong' : /password/i.test(m) ? 'wrong-password' : 'unknown-user' });
                }
            } catch (e) { /* never break a login */ }
            return origJson(out);
        };
    } catch (e) {
        console.error('[audit] login watch', e.message);
    }
    return next();
}

/** Writes one activity row directly (for things that do not come from a logged-in request, e.g. WhatsApp). */
function recordActivity(fields) {
    try {
        const ActivityLog = require('../Model/activityLog');
        ActivityLog.create({ ok: true, status: 200, at: new Date(), ...fields }).catch((e) => console.error('[audit] activity', e.message));
    } catch (e) {
        console.error('[audit] activity', e.message);
    }
}

module.exports = { recordLogin, activityLogger, appLoginWatcher, recordActivity, labelFor, device, clientIp, summarise };
