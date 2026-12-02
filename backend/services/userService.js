// Shared service facade keeps controllers and OTP flows independent of the SQL model layout.
const userModel = require('../models/userModel');
const habitModel = require('../models/habitModel');
const authModel = require('../models/authModel');

module.exports = { ...userModel, ...habitModel, ...authModel };
