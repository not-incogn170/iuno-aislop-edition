// The live WhatsApp connection. connection.js fills it in; everything else reads it.
module.exports = {
  sock: null, // Baileys socket
  baileys: null, // Baileys module (for downloadMediaMessage, proto, ...)
};
