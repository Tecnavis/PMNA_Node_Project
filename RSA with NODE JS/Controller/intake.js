/**
 * WhatsApp case intake.
 *
 *  POST /intake/whatsapp       Tecnavis Connect forwards each incoming WhatsApp message here (header x-intake-key).
 *                              Messages from listed numbers become "cases to approve"; anything else is
 *                              answered { handled:false } so Connect carries on with its normal flow.
 *  POST /intake/paste          staff paste a case message by hand
 *  GET  /intake                list (status=review|booked|duplicate|rejected|ignored|all)
 *  GET  /intake/pending-count  number waiting for approval (dashboard alert)
 *  PUT  /intake/:id            save corrections
 *  POST /intake/:id/book       approve -> creates the booking ("Booking Added")
 *  POST /intake/:id/reject     not a case / not ours
 *  rules + settings + test     company prefixes and allowed numbers
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const Booking = require('../Model/booking');
const Company = require('../Model/company');
const ServiceType = require('../Model/serviceType');
const { IntakeRule, IntakeSetting, IntakeMessage, FIELD_KEYS } = require('../Model/intake');
const { parseCaseMessage, matchRule, missingFields, phoneFrom, isChat, isPureChat } = require('../services/intakeParser');

const ten = (p) => {
    const d = String(p || '').replace(/\D/g, '');
    return d.length > 10 ? d.slice(-10) : d;
};
const isId = (v) => v && mongoose.Types.ObjectId.isValid(String(v));
const actor = (req) => {
    const u = req.user || {};
    return { id: String(u.id || u._id || ''), name: u.name || u.user?.name || '' };
};
/** Admin and verifier staff may delete cases; any staff member can be allowed/blocked in Staff Permissions. */
async function canDelete(req) {
    const u = req.user || {};
    const adminRole = String(u.user?.role || '').toLowerCase();
    if (adminRole === 'admin') return true;
    if (u.role !== 'Staff' || !u.id) return false;
    try {
        const p = await require('../services/permissions').forStaff(u.id);
        const v = p?.merged?.['intake.delete'];
        if (typeof v === 'boolean') return v;
        return /verifier/i.test(p?.role?.name || '');
    } catch (e) {
        return false;
    }
}

const fail = (res, e) => {
    console.error('[intake]', e.message);
    return res.status(e.status || 500).json({ success: false, message: e.status ? e.message : 'Something went wrong, please try again' });
};

// ---- small caches (rules change rarely; cleared whenever they are saved) ------------------
let rulesCache = null;
let settingCache = null;
const activeRules = async () => {
    if (!rulesCache) rulesCache = await IntakeRule.find({ active: true }).lean();
    return rulesCache;
};
const getSetting = async () => {
    if (!settingCache) settingCache = (await IntakeSetting.findOne({ key: 'main' }).lean()) || { staffNumbers: [] };
    return settingCache;
};
const clearCaches = () => { rulesCache = null; settingCache = null; };

/** Reads a message, matches the company, checks duplicates. Returns the fields for an IntakeMessage. */
const prefixesOf = (rules) => (rules || []).filter((r) => r.active !== false).flatMap((r) => (r.casePrefixes || []).flatMap((p) => String(p).split(/[,/;\s]+/))).filter(Boolean);

/** Reading never stops a message: if anything goes wrong it is saved with empty fields for the office. */
function safeParse(text, rule, rules) {
    try {
        return parseCaseMessage(text, rule, { prefixes: prefixesOf(rules) });
    } catch (e) {
        console.error('[intake] could not read message', e.message);
        return { fields: Object.fromEntries(FIELD_KEYS.map((k) => [k, ''])), workType: 'RSAWork', secondaryIds: [], extraLines: [], labelled: 0, failed: true };
    }
}

async function readMessage(text, rules) {
    let parsed = safeParse(text, null, rules);
    const payment = parsed.workType === 'PaymentWork';
    let rule = null;
    try { rule = payment ? null : matchRule(rules, parsed, text); } catch (e) { rule = null; }
    if (rule && rule.extraLabels && Object.keys(rule.extraLabels).length) parsed = safeParse(text, rule, rules); // company's own labels
    let status = 'review';
    let reason = parsed.failed ? 'Could not read this message automatically — please fill in the details' : '';
    if (parsed.fields.caseId) {
        const booked = await Booking.findOne({ fileNumber: parsed.fields.caseId }).setOptions({ _includeHidden: true }).select('_id fileNumber').lean();
        if (booked) { status = 'duplicate'; reason = `A booking with file number ${parsed.fields.caseId} already exists`; }
        else if (await IntakeMessage.exists({ 'fields.caseId': parsed.fields.caseId, status: 'review' })) {
            status = 'duplicate'; reason = `Case ${parsed.fields.caseId} is already waiting for approval`;
        }
    } else if (payment && parsed.fields.phone) {
        // the same payment work sent twice within 6 hours
        const same = await IntakeMessage.exists({
            workType: 'PaymentWork', 'fields.phone': parsed.fields.phone, 'fields.pickup': parsed.fields.pickup,
            status: { $in: ['review', 'booked'] }, createdAt: { $gte: new Date(Date.now() - 6 * 3600000) },
        });
        if (same) { status = 'duplicate'; reason = `Payment work for ${parsed.fields.phone} from ${parsed.fields.pickup} was already received`; }
    }
    return {
        rule: rule?._id || null,
        company: rule?.company || null,
        fields: parsed.fields,
        secondaryIds: parsed.secondaryIds,
        extraLines: parsed.extraLines,
        missing: missingFields(parsed.fields, rule, parsed.workType),
        workType: parsed.workType || 'RSAWork',
        status,
        reason,
        labelled: parsed.labelled,
        ruleName: rule?.name || '',
    };
}

function alertOffice(doc) {
    try {
        require('../config/socket').emitOps?.('ops:intake', {
            _id: doc._id, caseId: doc.fields?.caseId || '', status: doc.status, source: doc.source,
        });
    } catch (e) { /* socket optional */ }
}

async function saveMessage({ text, from, senderName, source, externalId }, rules) {
    const r = await readMessage(text, rules);
    const doc = await IntakeMessage.create({
        source, from: ten(from), senderName: String(senderName || '').slice(0, 80), externalId: externalId || '',
        text: String(text).slice(0, 5000),
        rule: r.rule, company: r.company, fields: r.fields, secondaryIds: r.secondaryIds,
        extraLines: r.extraLines, missing: r.missing, status: r.status, reason: r.reason, workType: r.workType,
    });
    alertOffice(doc);
    if (source === 'whatsapp') {
        try {
            require('../services/audit').recordActivity({
                actor: { role: 'WhatsApp', id: '', name: senderName || ten(from) },
                app: 'WhatsApp',
                method: 'POST',
                path: '/intake/whatsapp',
                action: doc.status === 'duplicate' ? 'WhatsApp case received (duplicate)' : 'WhatsApp case received',
                category: 'booking',
                targetId: String(doc._id),
                caseId: doc.fields?.caseId || '',
                subject: [doc.fields?.vehicleNumber, doc.fields?.customerName, r.ruleName].filter(Boolean).join(' · ').slice(0, 200),
                details: [`From ${ten(from)}`, doc.fields?.pickup ? `Pickup: ${String(doc.fields.pickup).slice(0, 60)}` : '', doc.reason || ''].filter(Boolean).join(' · ').slice(0, 400),
            });
        } catch (e) { /* log is optional */ }
    }
    return { doc, ruleName: r.ruleName };
}

// ---- Tecnavis Connect webhook ----------------------------------------------------------------
function keyOk(req) {
    const want = process.env.INTAKE_KEY || '';
    const got = String(req.get('x-intake-key') || '');
    if (!want || want.length < 16) return false;
    const a = Buffer.from(want), b = Buffer.from(got);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** A later message from the same sender ("mobile 98470…", a location) completes the case they sent a few minutes ago. */
const FOLLOW_UP_MINUTES = 30;
async function addToRecentCase(sender, text, rules) {
    const parsed = safeParse(text, null, rules);
    if (parsed.fields.caseId || parsed.workType === 'PaymentWork') return null; // a new case of its own
    const recent = await IntakeMessage.findOne({
        from: sender, status: 'review', createdAt: { $gte: new Date(Date.now() - FOLLOW_UP_MINUTES * 60000) },
    }).sort({ createdAt: -1 });
    if (!recent) return null;
    const v = parsed.fields.vehicleNumber;
    if (v && recent.fields?.vehicleNumber && v !== recent.fields.vehicleNumber) return null; // another vehicle: new case
    let filled = 0;
    for (const k of FIELD_KEYS) {
        if (parsed.fields[k] && !recent.fields[k]) { recent.fields[k] = parsed.fields[k]; filled++; }
    }
    recent.text = `${recent.text}\n\n— added later —\n${text}`.slice(0, 8000);
    recent.extraLines = [...(recent.extraLines || []), ...(filled ? [] : [text.replace(/\s+/g, ' ').slice(0, 300)])].slice(0, 40);
    if (!recent.rule && recent.workType !== 'PaymentWork') {
        try {
            const again = safeParse(recent.text, null, rules);
            const rule = matchRule(rules, again, recent.text);
            if (rule) { recent.rule = rule._id; recent.company = rule.company || null; }
        } catch (e) { /* keep as is */ }
    }
    recent.missing = missingFields(recent.fields, recent.company ? {} : null, recent.workType);
    await recent.save();
    alertOffice(recent);
    return recent;
}

exports.fromConnect = async (req, res) => {
    if (!keyOk(req)) return res.status(401).json({ handled: false, message: 'Bad key' });
    try {
        const { from, text, id, name } = req.body || {};
        const sender = ten(from);
        const body = String(text || '').trim();
        if (!sender || !body) return res.json({ handled: false });

        const rules = await activeRules();
        const setting = await getSetting();
        const staff = (setting.staffNumbers || []).map(ten);
        const ruleSenders = rules.flatMap((r) => (r.senders || []).map(ten));
        if (!staff.includes(sender) && !ruleSenders.includes(sender)) return res.json({ handled: false }); // normal customer: Connect continues

        // same WhatsApp message delivered twice
        if (id && await IntakeMessage.exists({ externalId: String(id) })) return res.json({ handled: true, duplicate: true });

        // "ok" / "hi" / "thanks" from a listed number: chat, let Connect handle it
        if (isPureChat(body)) return res.json({ handled: false });

        // a few more details for the case they sent a moment ago
        const added = await addToRecentCase(sender, body, rules).catch((e) => { console.error('[intake] follow-up', e.message); return null; });
        if (added) {
            const label = added.fields.caseId || added.fields.vehicleNumber || (added.workType === 'PaymentWork' ? 'payment work' : 'your last case');
            return res.json({ handled: true, id: String(added._id), status: added.status, reply: `RSA Kerala: added to ${label}.` });
        }

        // everything else from a listed number goes to the office as a case; whatever could not be read, staff fill in
        if (isChat(body)) return res.json({ handled: false }); // a word or two with no open case to add it to

        const { doc, ruleName } = await saveMessage({ text: body, from: sender, senderName: name, source: 'whatsapp', externalId: id ? String(id) : '' }, rules);
        const caseId = doc.fields.caseId || 'case';
        const pw = doc.workType === 'PaymentWork';
        const reply = doc.status === 'duplicate'
            ? `RSA Kerala: ${pw ? 'this payment work' : caseId} — already received (${doc.reason}).`
            : pw
            ? `RSA Kerala: payment work ${doc.fields.pickup} → ${doc.fields.drop}${doc.fields.amount ? ` (₹${doc.fields.amount})` : ''} received. The office will confirm the booking shortly.`
            : !doc.fields.caseId
            ? `RSA Kerala: case${doc.fields.vehicleNumber ? ` for ${doc.fields.vehicleNumber}` : ''} received. The office will check it and confirm the booking.`
            : `RSA Kerala: ${caseId}${ruleName ? ` (${ruleName})` : ''} received. The office will confirm the booking shortly.`;
        return res.json({ handled: true, id: String(doc._id), status: doc.status, reply });
    } catch (e) {
        console.error('[intake] connect', e.message);
        return res.status(500).json({ handled: false });
    }
};

// ---- staff -------------------------------------------------------------------------------------
exports.paste = async (req, res) => {
    try {
        const text = String(req.body?.text || '').trim();
        if (text.length < 10) return res.status(400).json({ success: false, message: 'Paste the case message' });
        const { doc } = await saveMessage({ text, from: req.body?.from || '', senderName: actor(req).name, source: 'pasted' }, await activeRules());
        return res.status(201).json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

exports.list = async (req, res) => {
    try {
        const status = String(req.query.status || 'review');
        const q = status === 'all' ? { status: { $ne: 'deleted' } } : { status };
        const limit = Math.min(Number(req.query.limit) || 50, 200);
        const page = Math.max(Number(req.query.page) || 1, 1);
        if (req.query.search) {
            const s = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 40);
            q.$or = [{ 'fields.caseId': new RegExp(s, 'i') }, { 'fields.vehicleNumber': new RegExp(s, 'i') }, { 'fields.phone': new RegExp(s) }, { fileNumber: new RegExp(s, 'i') }];
        }
        const [data, total] = await Promise.all([
            IntakeMessage.find(q).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
                .populate('company', 'name').populate('rule', 'name serviceType').lean(),
            IntakeMessage.countDocuments(q),
        ]);
        return res.json({ success: true, data, total, page, limit, canDelete: await canDelete(req) });
    } catch (e) { return fail(res, e); }
};

exports.pendingCount = async (req, res) => {
    try {
        const count = await IntakeMessage.countDocuments({ status: 'review' });
        return res.json({ success: true, count });
    } catch (e) { return fail(res, e); }
};

exports.getOne = async (req, res) => {
    try {
        const doc = await IntakeMessage.findById(req.params.id).populate('company', 'name').populate('rule', 'name serviceType').lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
        return res.json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

const pickFields = (src) => {
    const out = {};
    for (const k of FIELD_KEYS) if (src && src[k] !== undefined) out[k] = String(src[k] ?? '').slice(0, 300).trim();
    if (out.caseId !== undefined) out.caseId = out.caseId.toUpperCase().replace(/\s+/g, '');
    if (out.phone !== undefined) out.phone = phoneFrom(out.phone) || ten(out.phone);
    if (out.vehicleNumber !== undefined) out.vehicleNumber = out.vehicleNumber.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
    return out;
};

exports.update = async (req, res) => {
    try {
        const doc = await IntakeMessage.findById(req.params.id);
        if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
        if (doc.status === 'booked') return res.status(400).json({ success: false, message: 'Already booked' });
        const f = pickFields(req.body?.fields);
        for (const [k, v] of Object.entries(f)) doc.fields[k] = v;
        if (req.body?.company !== undefined) doc.company = isId(req.body.company) ? req.body.company : null;
        if (['RSAWork', 'PaymentWork'].includes(req.body?.workType)) doc.workType = req.body.workType;
        doc.missing = missingFields(doc.fields, doc.company ? {} : null, doc.workType);
        await doc.save();
        return res.json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

/** Approve: creates the booking exactly like a staff entry, waiting in "Booking Added" for a driver. */
exports.book = async (req, res) => {
    const id = req.params.id;
    // lock: only one person can approve a case
    const doc = await IntakeMessage.findOneAndUpdate({ _id: id, status: { $in: ['review', 'duplicate'] }, handledAt: null }, { $set: { handledAt: new Date() } }, { new: true }).catch(() => null);
    if (!doc) return res.status(409).json({ success: false, message: 'This case was already handled or is not found' });
    const unlock = () => IntakeMessage.updateOne({ _id: id, status: { $ne: 'booked' } }, { $set: { handledAt: null } }).catch(() => {});
    try {
        const b = req.body || {};
        const f = { ...(doc.toObject().fields || {}), ...pickFields(b.fields) };
        const payment = (['RSAWork', 'PaymentWork'].includes(b.workType) ? b.workType : doc.workType) === 'PaymentWork';
        let company = null;
        if (!payment) {
            const companyId = isId(b.company) ? b.company : doc.company;
            if (!companyId) { await unlock(); return res.status(400).json({ success: false, message: 'Choose the company' }); }
            company = await Company.findById(companyId).select('_id name').lean();
            if (!company) { await unlock(); return res.status(400).json({ success: false, message: 'Company not found' }); }
            if (!f.caseId) { await unlock(); return res.status(400).json({ success: false, message: 'Enter the case ID (file number)' }); }
        } else {
            // payment work gets its own file number, the same way the booking form makes one
            if (!f.caseId) f.caseId = `PMNA-${Date.now()}`;
        }
        const amount = Number(String(f.amount || '').replace(/[^\d.]/g, ''));
        if (payment && !(amount > 0)) { await unlock(); return res.status(400).json({ success: false, message: 'Enter the amount agreed with the customer' }); }
        if (!f.phone || f.phone.length !== 10) { await unlock(); return res.status(400).json({ success: false, message: 'Enter a 10-digit customer mobile number' }); }
        if (!f.pickup) { await unlock(); return res.status(400).json({ success: false, message: 'Enter the pickup location' }); }
        if (await Booking.exists({ fileNumber: f.caseId }).setOptions({ _includeHidden: true })) {
            await unlock();
            return res.status(400).json({ success: false, message: `File number ${f.caseId} already exists` });
        }

        let serviceType = null;
        const st = isId(b.serviceType) ? b.serviceType : null;
        if (st) serviceType = (await ServiceType.findById(st).select('_id').lean())?._id || null;
        if (!serviceType && doc.rule) {
            const rule = await IntakeRule.findById(doc.rule).select('serviceType').lean();
            if (rule?.serviceType) serviceType = rule.serviceType;
        }

        // "(11.0510, 75.9911)" from a WhatsApp location pin inside the pickup text
        const pinLatLng = (v) => {
            const m = String(v || '').match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
            return m ? `${Number(m[1])}, ${Number(m[2])}` : undefined;
        };
        const latlng = (v) => {
            const m = String(v || '').match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
            if (!m) return undefined;
            const lat = Number(m[1]), lng = Number(m[2]);
            return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) ? `${lat}, ${lng}` : undefined;
        };
        const who = actor(req);
        const role = req.user?.role || req.user?.user?.role;
        const comments = [
            f.problem ? `Problem: ${f.problem}` : '',
            doc.secondaryIds?.length ? `Other ID: ${doc.secondaryIds.join(', ')}` : '',
            f.service || f.fleetType ? `Service asked: ${[f.service, f.fleetType].filter(Boolean).join(' / ')}` : '',
            f.dropName ? `Drop at: ${f.dropName}` : '',
            f.eta ? `Company ETA: ${f.eta}` : '',
            f.variant ? `Variant: ${f.variant}` : '',
            f.vin ? `VIN: ${f.vin}` : '',
            f.clientName ? `Client: ${f.clientName}` : '',
            b.note ? `Note: ${String(b.note).slice(0, 300)}` : '',
            doc.extraLines?.length ? `Other details: ${doc.extraLines.join(' / ').slice(0, 3000)}` : '',
            payment ? `Agreed amount: ₹${amount}` : '',
            payment ? 'Payment work from WhatsApp' : `Case from ${company.name} on WhatsApp`,
        ].filter(Boolean).join(' | ').slice(0, 4000);

        const booking = new Booking({
            fileNumber: f.caseId,
            workType: payment ? 'PaymentWork' : 'RSAWork',
            company: payment ? undefined : company._id,
            totalAmount: payment ? amount : undefined,
            status: 'Booking Added',
            customerName: f.customerName || 'Customer',
            mob1: f.phone,
            customerVehicleNumber: f.vehicleNumber || 'NA',
            brandName: [f.make, f.model].filter(Boolean).join(' ').slice(0, 60) || undefined,
            serviceType,
            location: f.pickup,
            latitudeAndLongitude: latlng(b.pickupLatLng) || pinLatLng(f.pickup) || pinLatLng((doc.extraLines || []).filter((x) => /^location\b/i.test(x)).join(' ')),
            dropoffLocation: [f.dropName, f.drop].filter(Boolean).join(', ').slice(0, 300) || undefined,
            dropoffLatitudeAndLongitude: latlng(b.dropLatLng),
            comments,
            bookedBy: who.name || 'Office',
            createdBy: isId(who.id) ? who.id : undefined,
            bookedByModel: isId(who.id) ? (role === 'Staff' ? 'Staff' : 'Admin') : undefined,
            showroom: null,
            baselocation: null,
        });
        await booking.save();

        doc.status = 'booked';
        doc.reason = '';
        doc.company = company?._id || null;
        doc.workType = payment ? 'PaymentWork' : 'RSAWork';
        doc.booking = booking._id;
        doc.fileNumber = booking.fileNumber;
        doc.handledBy = who.id;
        doc.handledByName = who.name;
        for (const k of FIELD_KEYS) if (f[k] !== undefined) doc.fields[k] = f[k];
        doc.missing = [];
        await doc.save();

        try { require('../config/socket').emitOps?.('ops:new-booking', { _id: booking._id, fileNumber: booking.fileNumber, source: 'company-whatsapp' }); } catch (e) { /* optional */ }
        alertOffice(doc);
        return res.status(201).json({ success: true, data: { intake: doc, booking: { _id: booking._id, fileNumber: booking.fileNumber } } });
    } catch (e) {
        await unlock();
        if (e.code === 11000) return res.status(400).json({ success: false, message: 'This file number already exists' });
        return fail(res, e);
    }
};

exports.reject = async (req, res) => {
    try {
        const who = actor(req);
        const doc = await IntakeMessage.findOneAndUpdate(
            { _id: req.params.id, status: { $ne: 'booked' } },
            { $set: { status: 'rejected', reason: String(req.body?.reason || 'Rejected by office').slice(0, 200), handledBy: who.id, handledByName: who.name, handledAt: new Date() } },
            { new: true },
        );
        if (!doc) return res.status(404).json({ success: false, message: 'Not found or already booked' });
        alertOffice(doc);
        return res.json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

exports.reopen = async (req, res) => {
    try {
        const cur = await IntakeMessage.findById(req.params.id).select('status').lean();
        if (cur?.status === 'deleted' && !(await canDelete(req))) return res.status(403).json({ success: false, message: 'Your account is not allowed to restore deleted cases' });
        const doc = await IntakeMessage.findOneAndUpdate(
            { _id: req.params.id, status: { $in: ['rejected', 'duplicate', 'ignored', 'deleted'] } },
            { $set: { status: 'review', reason: '', handledAt: null } },
            { new: true },
        );
        if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
        alertOffice(doc);
        return res.json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

/** Delete a case before approval. Kept in the "Deleted" list with who and when (nothing is wiped). */
exports.remove = async (req, res) => {
    try {
        if (!(await canDelete(req))) return res.status(403).json({ success: false, message: 'Your account is not allowed to delete WhatsApp cases' });
        const who = actor(req);
        const doc = await IntakeMessage.findOneAndUpdate(
            { _id: req.params.id, status: { $in: ['review', 'duplicate', 'rejected', 'ignored'] } },
            { $set: { status: 'deleted', reason: `Deleted${who.name ? ` by ${who.name}` : ''}${req.body?.reason ? `: ${String(req.body.reason).slice(0, 200)}` : ''}`, handledBy: who.id, handledByName: who.name, handledAt: new Date() } },
            { new: true },
        );
        if (!doc) return res.status(400).json({ success: false, message: 'Only cases that are not booked can be deleted' });
        alertOffice(doc);
        return res.json({ success: true, data: doc });
    } catch (e) { return fail(res, e); }
};

// ---- company rules -------------------------------------------------------------------------------
// list fields accept commas, slashes, semicolons or new lines between items (TI0, SI0  or  TI0/SI0)
const cleanList = (v, fn = (x) => x, splitSpaces = false) => [...new Set([].concat(v || []).flatMap((x) => String(x).split(splitSpaces ? /[,/;\n\s]+/ : /[,/;\n]+/)).map((x) => fn(String(x).trim())).filter(Boolean))].slice(0, 50);
const ruleBody = (b) => {
    const extraLabels = {};
    for (const [k, v] of Object.entries(b.extraLabels || {})) {
        if (FIELD_KEYS.includes(k)) {
            const l = cleanList(v);
            if (l.length) extraLabels[k] = l;
        }
    }
    return {
        name: String(b.name || '').trim().slice(0, 80),
        company: isId(b.company) ? b.company : null,
        active: b.active !== false,
        casePrefixes: cleanList(b.casePrefixes, (x) => x.toUpperCase(), true),
        keywords: cleanList(b.keywords),
        senders: cleanList(b.senders, ten, true).filter((x) => x.length === 10),
        extraLabels,
        serviceType: isId(b.serviceType) ? b.serviceType : null,
        notes: String(b.notes || '').slice(0, 500),
    };
};

exports.listRules = async (req, res) => {
    try {
        const data = await IntakeRule.find().sort({ name: 1 }).populate('company', 'name').populate('serviceType', 'serviceName').lean();
        return res.json({ success: true, data });
    } catch (e) { return fail(res, e); }
};

exports.createRule = async (req, res) => {
    try {
        const body = ruleBody(req.body || {});
        if (!body.name) return res.status(400).json({ success: false, message: 'Enter a name' });
        if (!body.casePrefixes.length && !body.keywords.length) return res.status(400).json({ success: false, message: 'Add at least one case ID prefix or keyword' });
        const data = await IntakeRule.create(body);
        clearCaches();
        return res.status(201).json({ success: true, data });
    } catch (e) { return fail(res, e); }
};

exports.updateRule = async (req, res) => {
    try {
        const body = ruleBody(req.body || {});
        if (!body.name) return res.status(400).json({ success: false, message: 'Enter a name' });
        if (!body.casePrefixes.length && !body.keywords.length) return res.status(400).json({ success: false, message: 'Add at least one case ID prefix or keyword' });
        const data = await IntakeRule.findByIdAndUpdate(req.params.id, { $set: body }, { new: true });
        if (!data) return res.status(404).json({ success: false, message: 'Not found' });
        clearCaches();
        return res.json({ success: true, data });
    } catch (e) { return fail(res, e); }
};

exports.deleteRule = async (req, res) => {
    try {
        await IntakeRule.deleteOne({ _id: req.params.id }); // past cases keep their company
        clearCaches();
        return res.json({ success: true });
    } catch (e) { return fail(res, e); }
};

/** Merge rules of the same company into one (prefixes, keywords, numbers combined). Past cases point to the kept rule. */
exports.mergeRules = async (req, res) => {
    try {
        const rules = await IntakeRule.find().sort({ createdAt: 1 }).lean();
        const groups = new Map();
        for (const r of rules) {
            const key = r.company ? `c:${r.company}` : `n:${String(r.name || '').trim().toLowerCase()}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        }
        const uniq = (arr) => [...new Set(arr.filter(Boolean))];
        let merged = 0;
        let removed = 0;
        for (const list of groups.values()) {
            if (list.length < 2) continue;
            const [keep, ...rest] = list;
            const extraLabels = {};
            for (const r of list) {
                for (const [k, v] of Object.entries(r.extraLabels || {})) extraLabels[k] = uniq([...(extraLabels[k] || []), ...[].concat(v || [])]);
            }
            const restIds = rest.map((r) => r._id);
            await IntakeRule.updateOne({ _id: keep._id }, {
                $set: {
                    casePrefixes: uniq(list.flatMap((r) => (r.casePrefixes || []).flatMap((p) => String(p).toUpperCase().split(/[,/;\s]+/)))).slice(0, 50),
                    keywords: uniq(list.flatMap((r) => r.keywords || [])).slice(0, 50),
                    senders: uniq(list.flatMap((r) => r.senders || [])).slice(0, 50),
                    extraLabels,
                    serviceType: keep.serviceType || list.find((r) => r.serviceType)?.serviceType || null,
                    active: list.some((r) => r.active !== false),
                    notes: uniq(list.map((r) => r.notes)).join(' | ').slice(0, 500),
                },
            });
            await IntakeMessage.updateMany({ rule: { $in: restIds } }, { $set: { rule: keep._id } });
            await IntakeRule.deleteMany({ _id: { $in: restIds } });
            merged++;
            removed += restIds.length;
        }
        clearCaches();
        return res.json({ success: true, merged, removed });
    } catch (e) { return fail(res, e); }
};

/** Try a message without saving it. */
exports.test = async (req, res) => {
    try {
        const text = String(req.body?.text || '');
        const rules = await IntakeRule.find({ active: true }).populate('company', 'name').lean();
        const r = await readMessage(text, rules);
        const rule = rules.find((x) => String(x._id) === String(r.rule));
        return res.json({ success: true, data: { ...r, company: rule?.company || null } });
    } catch (e) { return fail(res, e); }
};

// ---- settings --------------------------------------------------------------------------------------
exports.getSettings = async (req, res) => {
    try {
        const s = (await IntakeSetting.findOne({ key: 'main' }).lean()) || { staffNumbers: [] };
        return res.json({ success: true, data: { staffNumbers: s.staffNumbers || [], connectReady: (process.env.INTAKE_KEY || '').length >= 16 } });
    } catch (e) { return fail(res, e); }
};

exports.saveSettings = async (req, res) => {
    try {
        const staffNumbers = cleanList(req.body?.staffNumbers, ten, true).filter((x) => x.length === 10);
        const s = await IntakeSetting.findOneAndUpdate({ key: 'main' }, { $set: { staffNumbers } }, { upsert: true, new: true, setDefaultsOnInsert: true });
        clearCaches();
        return res.json({ success: true, data: { staffNumbers: s.staffNumbers } });
    } catch (e) { return fail(res, e); }
};
