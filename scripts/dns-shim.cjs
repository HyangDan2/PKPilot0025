// The QA container has no /etc/hosts, so resolving "localhost" fails. Vitest's
// dev server asks for it at startup; this shim answers that one name locally.
const dns = require('node:dns');
const originalLookup = dns.lookup;
const originalPromiseLookup = dns.promises.lookup;

dns.lookup = function lookup(hostname, options, callback) {
  if (hostname === 'localhost') {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? {} : options ?? {};
    if (opts && opts.all) return process.nextTick(() => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    return process.nextTick(() => cb(null, '127.0.0.1', 4));
  }
  return originalLookup.call(dns, hostname, options, callback);
};

dns.promises.lookup = async function lookup(hostname, options) {
  if (hostname === 'localhost') {
    return options && options.all ? [{ address: '127.0.0.1', family: 4 }] : { address: '127.0.0.1', family: 4 };
  }
  return originalPromiseLookup.call(dns.promises, hostname, options);
};
