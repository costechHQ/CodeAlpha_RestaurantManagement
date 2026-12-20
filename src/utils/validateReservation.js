import { isDateTime } from './isDateTime.js';

// digits, spaces and + ( ) -, e.g. +234 801 234 5678
const PHONE = /^[0-9+()\-\s]{6,20}$/;

// Returns an error message, or null when the reservation is valid
export function validateReservation({ table_id, name, phone, party_size, reserved_at }) {
  if (!Number.isInteger(table_id) || table_id < 1) return 'table_id must be a whole number of 1 or more';
  if (typeof name !== 'string' || name.trim() === '') return 'name is required';
  if (name.trim().length > 100) return 'name must be 100 characters or fewer';
  if (typeof phone !== 'string' || !PHONE.test(phone.trim())) return 'phone must be a valid phone number';
  if (!Number.isInteger(party_size) || party_size < 1) return 'party_size must be a whole number of 1 or more';
  if (!isDateTime(reserved_at)) {
    return 'reserved_at must be a real date and time with a timezone, e.g. 2027-01-10T18:00:00Z';
  }
  if (Date.parse(reserved_at) <= Date.now()) return 'reserved_at must be in the future';
  return null;
}
