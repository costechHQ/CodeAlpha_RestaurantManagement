const isPositiveInteger = (value) => Number.isInteger(value) && value >= 1;

// Returns an error message, or null when the table is valid
export function validateTable({ number, seats }) {
  if (!isPositiveInteger(number)) return 'number must be a whole number of 1 or more';
  if (!isPositiveInteger(seats)) return 'seats must be a whole number of 1 or more';
  return null;
}
