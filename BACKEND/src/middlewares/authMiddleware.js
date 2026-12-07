const jwt = require("jsonwebtoken");

const JWT_SECRET =
  process.env.JWT_SECRET || "clave_secreta_atlas_qa_2026";

function verificarToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token requerido" });
  }

  const token = authHeader.slice(7);

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (err) {
    return res.status(401).json({ error: "Token inválido" });
  }
}

function soloAdministrador(req, res, next) {
  if (!req.user || req.user.rol !== "administrador") {
    return res.status(403).json({
      error: "Acceso denegado: permisos insuficientes",
    });
  }

  return next();
}

module.exports = {
  verificarToken,
  soloAdministrador,
  JWT_SECRET,
};