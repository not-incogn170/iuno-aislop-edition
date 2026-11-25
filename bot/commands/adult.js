// 18+ features: /a switches adult mode, /r34 searches rule34.xxx
const { searchRule34, downloadPost } = require('../../lib/rule34');
const log = require('../../lib/log')('adult');
const { t } = require('../text');
const { ALLOW_ADULT, R34_RESULTS } = require('../config');
const { saveDb, userOf } = require('../db');
const { isGroup, adultGroupsOk, adultRefusal } = require('../access');
const { MessageMedia } = require('../send');

module.exports = {
  // /a [on confirm | off]
  async a(msg, args) {
    const jid = msg.from;
    if (!ALLOW_ADULT && !msg.isOwner) return msg.reply(t('adult_disabled'));
    if (isGroup(jid)) {
      if (!adultGroupsOk()) return msg.reply(t('adult_group'));
      if (!msg.isOwner) return msg.reply(t('adult_group_owner')); // one switch affects everyone in the group
    }

    const user = userOf(jid);
    const [sub, confirm] = args;
    if (sub === 'on') {
      if (confirm !== 'confirm') return msg.reply(t('adult_warning'));
      user.adult = true;
      saveDb();
      return msg.reply(t('adult_on'));
    }
    if (sub === 'off') {
      user.adult = false;
      saveDb();
      return msg.reply(t('adult_off'));
    }
    await msg.reply(t('adult_status', { state: user.adult ? 'ON' : 'OFF' }));
  },

  // /r34 <tags>: same gates as /r adult, plus a hard filter on anything minor-related (see lib/rule34.js)
  async r34(msg, args) {
    if (!args.length) return msg.reply(t('usage_r34'));
    const refusal = adultRefusal(msg.from, msg.isOwner);
    if (refusal) return msg.reply(t(refusal));

    let posts;
    try {
      posts = await searchRule34(args.join(' '), R34_RESULTS);
    } catch (e) {
      if (e.blocked) return msg.reply(t('r34_blocked'));
      if (e.notConfigured) return msg.reply(t('r34_not_configured'));
      throw e;
    }
    if (!posts.length) return msg.reply(t('r34_none'));

    let sent = 0;
    for (const post of posts) {
      try {
        const { buf, mimetype, filename } = await downloadPost(post);
        const caption = t('r34_caption', { id: post.id, score: post.score ?? '?', tags: post.tags.slice(0, 12).join(', ') });
        await msg.reply(new MessageMedia(mimetype, buf.toString('base64'), filename), { caption });
        sent++;
      } catch (e) {
        log.error(`post ${post.id} failed:`, e.message);
      }
    }
    if (!sent) await msg.reply(t('r34_fail'));
  },
};
