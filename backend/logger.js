function write(level, event, details = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...details
  };
  const output = level === 'error' ? console.error : console.log;
  output(JSON.stringify(entry));
}

module.exports = {
  info(event, details) {
    write('info', event, details);
  },
  warn(event, details) {
    write('warn', event, details);
  },
  error(event, details) {
    write('error', event, details);
  }
};
