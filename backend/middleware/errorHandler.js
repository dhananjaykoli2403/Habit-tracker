function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error && error.message === 'Origin is not allowed by CORS') {
    return res.status(403).json({ success: false, message: 'This origin is not allowed.' });
  }

  let status = Number(error && error.status) || 500;
  let message = error && error.message;
  let code = error && error.code;
  if (code === '23505') {
    status = 409;
    message = 'A record with these details already exists.';
    code = 'DUPLICATE_RECORD';
  } else if (code === '23503' || code === '23514' || code === '22P02') {
    status = 400;
    message = 'The submitted data is invalid.';
    code = 'INVALID_DATA';
  }
  if (status >= 500) {
    console.error('Request failed:', { code: code || (error && error.name) || 'INTERNAL_ERROR' });
    if (error && error.expose === true) {
      message = error.message;
    } else {
      message = 'Internal server error. Please try again.';
      code = 'INTERNAL_ERROR';
    }
  }

  if (error instanceof SyntaxError && error.status === 400 && Object.prototype.hasOwnProperty.call(error, 'body')) {
    status = 400;
    message = 'Request body must contain valid JSON.';
    code = 'INVALID_JSON';
  }
  if (error && error.status === 413) {
    status = 413;
    message = 'Request body is too large.';
    code = 'PAYLOAD_TOO_LARGE';
  }
  return res.status(status).json({ success: false, code: code || 'REQUEST_FAILED', message: message || 'Request failed.' });
}

module.exports = errorHandler;
