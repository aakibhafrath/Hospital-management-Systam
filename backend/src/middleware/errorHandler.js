export function errorHandler(err, _req, res, _next) {
  console.error('[HMS Error]', err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded file exceeds 10MB limit' });
  }
  if (err.message && err.message.startsWith('Unsupported file type')) {
    return res.status(400).json({ error: err.message });
  }
  const status = err.status || 500;
  return res.status(status).json({
    error: err.message || 'Internal server error',
  });
}
