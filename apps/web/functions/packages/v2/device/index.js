// /api/v2/device/… on the yVPN site. The relay itself is lib/relay.js (see .include).
const { relay } = require("./relay.js");
exports.main = (args) => relay("device", args);
