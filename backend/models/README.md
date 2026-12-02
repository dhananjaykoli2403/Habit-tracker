# Persistence models

The PostgreSQL query layer is split by data domain: `userModel.js` owns accounts and profile records, `habitModel.js` owns habits, completion logs, and progress queries, and `authModel.js` owns OTP challenges, rate limits, and sessions. Controllers and OTP services use the facade in `../services/userService.js`.
