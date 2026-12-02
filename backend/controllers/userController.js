const otpService = require('../services/otpService');
const userService = require('../services/userService');

async function me(req, res, next) {
  try {
    const profile = req.user.role === 'owner' ? null : await userService.getUserProfile(req.user.id);
    return res.status(200).json({
      authenticated: true,
      user: profile || {
        id: req.user.id || '',
        name: req.user.name || 'User',
        age: req.user.age ?? null,
        email: req.user.email || '',
        mobile: req.user.mobile || '',
        profilePicture: null,
        createdAt: null,
        role: req.user.role || 'user'
      }
    });
  } catch (error) {
    return next(error);
  }
}

async function getProfile(req, res, next) {
  try {
    if (req.user.role === 'owner') return res.status(404).json({ success: false, message: 'Profile not found.' });
    const profile = await userService.getUserProfile(req.user.id);
    if (!profile) return res.status(404).json({ success: false, message: 'Profile not found.' });
    return res.status(200).json({ success: true, profile });
  } catch (error) {
    return next(error);
  }
}

async function updateProfile(req, res) {
  const { name, age, mobile, profilePicture } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ success: false, message: 'Full name must be between 2 and 80 characters.' });
  }

  const cleanAge = age === '' || age === null || age === undefined ? null : Number(age);
  if (cleanAge !== null && (!Number.isInteger(cleanAge) || cleanAge < 1 || cleanAge > 120)) {
    return res.status(400).json({ success: false, message: 'Age must be a whole number between 1 and 120.' });
  }

  const cleanMobile = typeof mobile === 'string' ? mobile.trim() : '';
  const mobileDigits = cleanMobile.replace(/\D/g, '');
  if (cleanMobile && (mobileDigits.length < 10 || mobileDigits.length > 15 || !/^\+?[\d\s().-]+$/.test(cleanMobile))) {
    return res.status(400).json({ success: false, message: 'Enter a valid mobile number with 10 to 15 digits.' });
  }

  let cleanPicture = profilePicture === undefined ? undefined : null;
  if (profilePicture !== undefined && profilePicture !== null && typeof profilePicture !== 'string') {
    return res.status(400).json({ success: false, message: 'Upload a PNG, JPEG, or WebP profile picture.' });
  }
  if (profilePicture) {
    if (profilePicture.length > 720000) {
      return res.status(400).json({ success: false, message: 'Profile pictures must be 512 KB or smaller.' });
    }
    const match = profilePicture.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) return res.status(400).json({ success: false, message: 'Upload a PNG, JPEG, or WebP profile picture.' });
    const imageBytes = Buffer.from(match[2], 'base64');
    if (!imageBytes.length || imageBytes.length > 512 * 1024) {
      return res.status(400).json({ success: false, message: 'Profile pictures must be 512 KB or smaller.' });
    }
    cleanPicture = profilePicture;
  }

  try {
    const profile = await userService.updateUserProfile(req.user.id, {
      name: cleanName, age: cleanAge, mobile: cleanMobile, profilePicture: cleanPicture
    });
    if (!profile) return res.status(404).json({ success: false, message: 'Profile not found.' });
    return res.status(200).json({ success: true, message: 'Profile updated successfully.', profile });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      code: error.code || 'PROFILE_UPDATE_FAILED',
      message: error.status ? error.message : 'Unable to save your profile right now.'
    });
  }
}

async function requestEmailChange(req, res, next) {
  try {
    const email = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const current = await userService.getUserProfile(req.user.id);
    if (!current) return res.status(404).json({ success: false, message: 'Profile not found.' });
    if (current.email.toLowerCase() === email) {
      return res.status(400).json({ success: false, message: 'That email address is already on your account.' });
    }
    const existing = await userService.findUserByEmail(email);
    if (existing && existing.id !== req.user.id) {
      return res.status(409).json({ success: false, code: 'EMAIL_ALREADY_IN_USE', message: 'This email address is already associated with another account.' });
    }
    const result = await otpService.requestOtp({
      method: 'email', email, name: current.name, type: 'email_change', userId: req.user.id
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
}

async function verifyEmailChange(req, res, next) {
  try {
    const profile = await otpService.verifyEmailChangeOtp({
      email: req.body && req.body.email,
      otp: req.body && req.body.otp,
      userId: req.user.id
    });
    if (!profile) return res.status(404).json({ success: false, message: 'Profile not found.' });
    return res.status(200).json({ success: true, message: 'Email address verified and updated.', profile });
  } catch (error) {
    return next(error);
  }
}

async function ownerStats(req, res) {
  try {
    const stats = await userService.getOwnerStats();
    return res.status(200).json({ success: true, stats });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve owner stats.' });
  }
}

module.exports = { me, getProfile, updateProfile, requestEmailChange, verifyEmailChange, ownerStats };
