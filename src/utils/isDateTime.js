// date, time and timezone, e.g. 2027-01-10T18:00:00Z, 2027-01-10T18:00:00.000Z or 2027-01-10T19:00+01:00
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function isDateTime(value) {
  const match = typeof value === 'string' && value.match(DATE_TIME);
  if (!match || Number.isNaN(Date.parse(value))) return false;

  // Date.parse turns 30 February into 2 March, so check the day really exists
  const [year, month, day] = match.slice(1, 4).map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
}
