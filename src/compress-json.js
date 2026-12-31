'use strict';
/* src/compress-json.js — ضغط ردود الـ API الكبيرة (قوائم الموظفين والحضور والمرتبات) بـ gzip */
const zlib = require('zlib');

module.exports = function compressJson(req, res, next) {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    const s = JSON.stringify(body);
    if (s === undefined || s.length < 2000) return json(body);
    zlib.gzip(s, { level: 5 }, (err, buf) => {
      if (err) return json(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.end(buf);
    });
    return res;
  };
  next();
};
