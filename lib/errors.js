// Known problems are thrown as errors with a boolean flag (err.tooBig, err.unavailable, ...),
// so callers can pick the right reply without parsing messages.
// Flags in use: busy, badImage, tooBig, botCheck, unavailable, notReady, blocked, notConfigured, notFound, badClientId, sourceDown,
// badMedia (a download WhatsApp can't play and ffmpeg can't convert), timeout, rateLimited, noAudio (a video without sound).
// notFound and sourceDown are used by the manga sources: not found = bad id or page gone, sourceDown = site blocked or changed.
const fail = (flag, message = flag) => Object.assign(new Error(message), { [flag]: true });

module.exports = { fail };
