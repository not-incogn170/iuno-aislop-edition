// Reply and menu texts from src/*.txt, with {prefix} always filled in.
const templates = require('../lib/templates');
const { PREFIX } = require('./config');

const t = (key, vars) => templates.t(key, { prefix: PREFIX, ...vars });
const renderMenuParts = (vars, isOwner) => templates.renderMenuParts({ prefix: PREFIX, ...vars }, isOwner);

module.exports = { t, renderMenuParts };
