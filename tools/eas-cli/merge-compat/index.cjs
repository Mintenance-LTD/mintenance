// eas-cli 25 calls the v6 default export when generating app.json.
// v8 exposes the same operation as a named export.
module.exports = require('ts-deepmerge-v8').merge;
