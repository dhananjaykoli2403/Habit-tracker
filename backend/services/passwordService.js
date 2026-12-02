const bcrypt = require('bcrypt');
const appError = require('../utils/appError');

const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_BYTES = 72;
const configuredRounds = Number.parseInt(process.env.BCRYPT_ROUNDS, 10);
const BCRYPT_ROUNDS = Number.isInteger(configuredRounds) && configuredRounds >= 10 && configuredRounds <= 14
  ? configuredRounds
  : 12;

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw appError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`, 400, 'INVALID_PASSWORD');
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES || password.includes('\0')) {
    throw appError('Password must be no more than 72 UTF-8 bytes.', 400, 'INVALID_PASSWORD');
  }
}

function validatePasswordConfirmation(password, confirmation) {
  if (password !== confirmation) {
    throw appError('Password and confirmation do not match.', 400, 'PASSWORD_MISMATCH');
  }
}

async function hashPassword(password) {
  validatePassword(password);
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string' || !passwordHash) return false;
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES || password.includes('\0')) return false;
  return bcrypt.compare(password, passwordHash);
}

module.exports = {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_BYTES,
  validatePassword,
  validatePasswordConfirmation,
  hashPassword,
  verifyPassword
};
