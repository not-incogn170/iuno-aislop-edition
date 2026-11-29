const stub = () => { throw new Error('dependency not installed: run npm install'); };
module.exports = { load: stub, create: () => ({ get: stub }), default: stub };
