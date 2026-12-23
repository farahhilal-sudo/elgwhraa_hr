'use strict';
/* src/lazy-jobs.js — مهام الخلفية بتشتغل مع استخدام النظام بس (مفيش مؤقّتات بتصحّي القاعدة والموقع فاضي) */
const { cleanupPhotos } = require('./helpers');
const { sweepOverdueTasks } = require('./tasks');
const { sweepAttendance } = require('./attendance-jobs');
const { backupIfDue } = require('./backup');

const last = { att: 0, photos: 0 };
const run = (name, fn) => fn().catch((e) => console.error(name + ':', e.message));
function lazyJobs() {
  const now = Date.now();
  if (now - last.att >= 10 * 60 * 1000) {
    last.att = now;
    run('sweepAttendance', sweepAttendance);
    run('sweepOverdueTasks', sweepOverdueTasks);
    run('backup', backupIfDue);
  }
  if (now - last.photos >= 24 * 3600 * 1000) { last.photos = now; run('cleanupPhotos', cleanupPhotos); }
}
module.exports = { lazyJobs };
