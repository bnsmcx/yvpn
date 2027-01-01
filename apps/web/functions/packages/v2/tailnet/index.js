// /api/v2/tailnet/… on the yVPN site. The relay itself is lib/relay.js (see .include).
const { relay } = require("./relay.js");
exports.main = (args) => relay("tailnet", args);
