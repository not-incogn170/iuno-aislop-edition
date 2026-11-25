// Who may do what: owners, groups, adult mode and content ratings.
const { SAFE_RATINGS, ADULT_RATINGS, isTagsLoaded } = require('../lib/mangadex');
const { OWNER_NUMBERS, ALLOW_ADULT, ALLOW_ADULT_GROUPS } = require('./config');
const { userOf } = require('./db');

// "628123456789:12@s.whatsapp.net" -> "628123456789"
const idDigits = (id) => String(id || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const isOwnerId = (id) => !!id && OWNER_NUMBERS.includes(idDigits(id));
const isGroup = (jid) => jid.endsWith('@g.us');

// Adult mode is opt-in per chat. Private chats need ALLOW_ADULT=true (owners are exempt).
// Group chats need ALLOW_ADULT=true and ALLOW_ADULT_GROUPS=true.
const adultGroupsOk = () => ALLOW_ADULT && ALLOW_ADULT_GROUPS;

const adultEnabledFor = (jid) =>
  isTagsLoaded() &&
  (!isGroup(jid) || adultGroupsOk()) &&
  userOf(jid).adult === true &&
  (ALLOW_ADULT || isOwnerId(jid));

// Reply key explaining why adult content is refused in this chat, or null when it is allowed
function adultRefusal(jid, isOwner) {
  if (isGroup(jid) && !adultGroupsOk()) return 'adult_group';
  if (!ALLOW_ADULT && !isOwner) return 'adult_disabled';
  if (!isTagsLoaded()) return 'adult_not_ready';
  if (!adultEnabledFor(jid)) return 'adult_need_on';
  return null;
}

const ratingsFor = (msg) => (adultEnabledFor(msg.from) ? [...SAFE_RATINGS, ...ADULT_RATINGS] : SAFE_RATINGS);
const ratingOk = (jid, rating) => !rating || SAFE_RATINGS.includes(rating) || adultEnabledFor(jid);

// Ratings checked when looking for new chapters of favorites
const trackingRatings = () =>
  (ALLOW_ADULT || OWNER_NUMBERS.length) && isTagsLoaded() ? [...SAFE_RATINGS, ...ADULT_RATINGS] : SAFE_RATINGS;

module.exports = { idDigits, isOwnerId, isGroup, adultGroupsOk, adultRefusal, ratingsFor, ratingOk, trackingRatings };
