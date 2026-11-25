// Inert stand-in for cheerio/axios/pdfkit, used only by sources.test.js when they are not installed.
const stub = () => { throw new Error('dependency not installed: run npm install'); };
module.exports = { load: stub, create: () => ({ get: stub }), default: stub };
