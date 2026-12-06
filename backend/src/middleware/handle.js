// Envuelve un handler async de Express: si falla, registra el error y responde 500
// con el mensaje indicado (el que ve el usuario). Reemplaza el try/catch en cada ruta.
const handle = (fn, errorMsg = 'Error interno del servidor') => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    console.error(`${req.method} ${req.originalUrl}:`, err);
    if (!res.headersSent) res.status(500).json({ error: errorMsg });
  }
};

module.exports = { handle };
