const fail = (flag, message = flag) => Object.assign(new Error(message), { [flag]: true });

module.exports = { fail };
