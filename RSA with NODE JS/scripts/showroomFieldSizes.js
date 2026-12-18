// Shows which fields make the service-centre (showroom) records so big.
// Read-only: changes nothing. Run in Render > Shell:   node scripts/showroomFieldSizes.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { socketTimeoutMS: 0, serverSelectionTimeoutMS: 30000 });
    const col = mongoose.connection.db.collection('showrooms');
    const stats = await mongoose.connection.db.command({ collStats: 'showrooms' }).catch(() => null);
    if (stats) {
        console.log(`showrooms: ${stats.count} records, ${(stats.size / 1048576).toFixed(1)} MB data, average ${(stats.avgObjSize / 1024).toFixed(1)} KB per record`);
    }
    console.log('Working out sizes per field (can take a few minutes)...');
    const rows = await col.aggregate([
        { $project: { f: { $objectToArray: '$$ROOT' } } },
        { $unwind: '$f' },
        { $group: { _id: '$f.k', totalBytes: { $sum: { $bsonSize: { $arrayToObject: [['$f']] } } }, maxBytes: { $max: { $bsonSize: { $arrayToObject: [['$f']] } } }, records: { $sum: 1 } } },
        { $sort: { totalBytes: -1 } },
        { $limit: 12 },
    ], { allowDiskUse: true }).toArray();
    console.log('\nfield                      total MB    biggest KB   in records');
    for (const r of rows) {
        console.log(`${String(r._id).padEnd(26)} ${(r.totalBytes / 1048576).toFixed(2).padStart(9)} ${(r.maxBytes / 1024).toFixed(1).padStart(12)} ${String(r.records).padStart(12)}`);
    }
    await mongoose.disconnect();
})().catch((e) => { console.error('Failed:', e.message); process.exit(1); });
