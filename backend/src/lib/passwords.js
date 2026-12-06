// Política de contraseñas (una sola para altas, cargas masivas y cambio de contraseña)
const bcrypt = require('bcryptjs');
const config = require('../config');

const MIN_PWD = 6;
const PLATFORM_MIN_PWD = 10; // el panel de plataforma maneja todos los clientes: más exigente
const shortMsg = min => `La contraseña debe tener al menos ${min} caracteres`;
const SHORT_PWD = shortMsg(MIN_PWD);
const isShortPwd = pwd => String(pwd).length < MIN_PWD;
const hashPwd = pwd => bcrypt.hash(String(pwd), config.bcryptCost);

// Motivo por el que no sirve la contraseña nueva elegida por el usuario, o null si está bien.
// dni: legajo o nombre de usuario, que no puede usarse como contraseña (idLabel: cómo se lo nombra).
const newPasswordProblem = (pwd, { dni, current, min = MIN_PWD, idLabel = 'tu legajo / DNI' }) => {
  if (typeof pwd !== 'string' || pwd.length < min) return shortMsg(min);
  if (pwd === current) return 'La contraseña nueva tiene que ser distinta de la actual';
  if (dni && pwd.trim().toLowerCase() === String(dni).trim().toLowerCase()) {
    return `La contraseña no puede ser ${idLabel}`;
  }
  return null;
};

module.exports = { MIN_PWD, PLATFORM_MIN_PWD, SHORT_PWD, shortMsg, isShortPwd, hashPwd, newPasswordProblem };
